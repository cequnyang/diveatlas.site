const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { openMap } = require('./support');

// The R2 map catalog (data/dive-sites-v8.js) is the slim build of
// datasets/dive-sites.js: evidence links load per area. Serve that build in
// place of the local catalog and check a popup still lists its evidence.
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
  await page.route('**/datasets/dive-sites.js*', route => route.fulfill({
    contentType: 'application/javascript', body: fs.readFileSync(path.join(slimRoot, 'data/dive-sites-v8.js'))
  }));
  const pieces = [];
  await page.route('**/data/dive-site-evidence/v1/*.json', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    pieces.push(name);
    route.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(slimRoot, 'data/dive-site-evidence/v1', name)) });
  });
  await openMap(page, {
    url: `/?__diveatlas_test=1&lat=${site.lat}&lng=${site.lng}&z=14&site=${site.id}`,
    localStorage: { 'global-coral-map-lang': 'en' }
  });
  const popup = page.locator('.leaflet-popup.dive-site-popup');
  await expect(popup.locator(`.dive-popup-sources__tooltip a[href="${site.url}"]`)).toHaveCount(1, { timeout: 15000 });
  expect(pieces.length).toBeGreaterThan(0);
  expect(new Set(pieces).size).toBe(pieces.length);
});
