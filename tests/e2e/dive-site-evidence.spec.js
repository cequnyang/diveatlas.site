const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { openMap } = require('./support');

// The map catalog is the slim build of datasets/dive-sites.js
// (tools/dive_site_slim_catalog.py): evidence links load per area. Check a
// popup still lists its evidence.
let slimRoot;
let site;

test.beforeAll(() => {
  slimRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'diveatlas-slim-'));
  execFileSync(process.env.PYTHON || 'python', ['tools/dive_site_slim_catalog.py', slimRoot]);
  const pieceDir = path.join(slimRoot, 'data/dive-site-evidence/v1');
  const pieceName = fs.readdirSync(pieceDir).sort()[0];
  const [id, [, reference]] = Object.entries(JSON.parse(fs.readFileSync(path.join(pieceDir, pieceName), 'utf8')))
    .find(([, entry]) => /^https?:\/\//i.test(entry[1].split(';')[0].trim()));
  const catalog = fs.readFileSync(path.join(slimRoot, 'data/dive-sites-v8.js'), 'utf8');
  const rows = JSON.parse(catalog.match(/window\.DIVE_SITES_DATA=(\[.*\]);\nwindow\.DIVE_SITE_EVIDENCE_AREAS=/s)[1]);
  const row = rows.find(entry => entry[12] === id);
  site = { id, lat: row[1], lng: row[2], url: reference.split(';')[0].trim(), flag: row[17] };
});

test.afterAll(() => fs.rmSync(slimRoot, { recursive: true, force: true }));

test('slim map catalog loads a popup\'s evidence links from its area piece', async ({ page }) => {
  expect(site.flag).toEqual({ status: 'reviewed', evidence: 1 });
  const pieces = [];
  await page.route('**/data/dive-site-evidence/v1/*.json', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    pieces.push(name);
    route.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(slimRoot, 'data/dive-site-evidence/v1', name)) });
  });
  await openMap(page, {
    url: `/?__diveatlas_test=1&lat=${site.lat}&lng=${site.lng}&z=14&site=${site.id}`,
    localStorage: { 'global-coral-map-lang': 'en' },
    waitForDiveCatalog: false
  });
  const popup = page.locator('.leaflet-popup.dive-site-popup');
  await expect(popup.locator(`.dive-popup-sources__tooltip a[href="${site.url}"]`)).toHaveCount(1, { timeout: 15000 });
  expect(pieces.length).toBeGreaterThan(0);
  expect(new Set(pieces).size).toBe(pieces.length);
});

// The whole catalog (about 0.9 MB) starts only after the page has loaded, so
// it does not compete with the first screen on a slow link.
test('the sites in view draw from their areas before the whole catalog arrives', async ({ page }) => {
  let releaseCatalog;
  const catalogHeld = new Promise(resolve => { releaseCatalog = resolve; });
  const areas = [];
  let catalogRequestedAt = null;
  await page.route('**/data/dive-site-catalog/v1/*.json', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    areas.push(name);
    if (name === 'all.json') {
      catalogRequestedAt = await route.request().frame().evaluate(() => document.readyState).catch(() => 'unknown');
      await catalogHeld;
    }
    await route.fallback();
  });
  await openMap(page, {
    url: `/?__diveatlas_test=1&lat=${site.lat}&lng=${site.lng}&z=9`,
    localStorage: { 'global-coral-map-lang': 'en' },
    waitForDiveCatalog: false
  });
  const markers = () => page.evaluate(() => window.__DIVEATLAS_TEST__.diveSiteMarkerCount());
  await expect.poll(markers, { timeout: 15000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.DIVE_SITES_DATA)).toBeUndefined();
  const early = areas.filter(name => !['index.json', 'all.json'].includes(name));
  expect(early.length).toBeGreaterThan(0);
  expect(early.length).toBeLessThanOrEqual(12);
  await expect.poll(() => catalogRequestedAt, { timeout: 15000 }).toBe('complete');
  releaseCatalog();
  await expect.poll(() => page.evaluate(() => window.DIVE_SITES_DATA?.length ?? 0), { timeout: 30000 }).toBeGreaterThan(15000);
  await expect.poll(markers).toBeGreaterThan(0);
});

test('a zoomed-out map draws the overview clusters before the whole catalog arrives', async ({ page }) => {
  let releaseCatalog;
  const catalogHeld = new Promise(resolve => { releaseCatalog = resolve; });
  const requested = [];
  await page.route('**/data/dive-site-catalog/v1/*.json', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    requested.push(name);
    if (name === 'all.json') await catalogHeld;
    await route.fallback();
  });
  await openMap(page, {
    url: `/?__diveatlas_test=1&lat=${site.lat}&lng=${site.lng}&z=4`,
    localStorage: { 'global-coral-map-lang': 'en' },
    waitForDiveCatalog: false
  });
  const markers = () => page.evaluate(() => window.__DIVEATLAS_TEST__.diveSiteMarkerCount());
  await expect.poll(markers, { timeout: 15000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.DIVE_SITES_DATA)).toBeUndefined();
  expect(requested).toContain('overview.json');
  // Too wide for the areas in view: only the index and overview load early.
  expect(requested.filter(name => !['index.json', 'all.json', 'overview.json'].includes(name))).toEqual([]);
  const early = await markers();
  releaseCatalog();
  await expect.poll(() => page.evaluate(() => window.DIVE_SITES_DATA?.length ?? 0), { timeout: 30000 }).toBeGreaterThan(15000);
  await expect.poll(markers).toBe(early);
});

