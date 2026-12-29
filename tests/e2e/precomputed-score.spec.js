const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { mockR2Images } = require('./photo-assets.cjs');
const months = require('../../js/site-months.js');
const build = require('../../tools/build_site_monthly_ratings.js');

// A dive site's score comes from the scores computed when the site was built, once their data version,
// scoring version, score bands and coordinates agree with the manifest and the page. Otherwise the card
// samples the outlook grid as before. The grid itself is a stand-in here that counts how often it is used.
const shard = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'datasets', 'site-months', name), 'utf8'));
const catalog = build.catalogSites();
const idOf = (list, wanted) => {
  for (const [id, place] of catalog) {
    const key = build.siteKey(id);
    const file = shard(`${key.slice(0, 2)}.json`);
    if (wanted(file, key)) return { id, key, file, lat: place[0], lng: place[1] };
  }
  throw new Error('No such site in the shards');
};
// Rated in the current month (July in these tests) and in January, with different scores.
const rated = idOf(catalog, (file, key) => {
  const entry = file.sites[key];
  const scores = entry && months.decode(file, `${key}-0000-0000-0000-000000000000`).scores;
  return scores && scores[6] != null && scores[0] != null && scores[6] !== scores[0] && file.coordinates[key];
});
const unscored = idOf(catalog, (file, key) => file.none.includes(key) && file.coordinates[key]);
const yearOf = site => months.decode(site.file, `${site.key}-0000-0000-0000-000000000000`).scores;

const GRID_SCORE = 33;
const gridModule = `window.DiveAtlasDiveExperienceMap={createDataStore(){window.__grid.stores++;
  window.__grid.scoreWhenCreated=document.querySelector('.site-photo-gallery-rating__score')?.dataset.status;
  return {sample:async()=>{window.__grid.samples++;return {score:${GRID_SCORE},label:'Challenging'};}};}};`;

async function open(page, site, { manifest = {}, lat = site.lat, lng = site.lng, month = 7 } = {}) {
  const current = site.file;
  await page.addInitScript(state => { window.__grid = state; }, { stores: 0, samples: 0, scoreWhenCreated: null });
  await page.clock.install({ time: new Date(2026, month - 1, 15, 12) });
  await page.route('https://**', route => route.abort());
  await mockR2Images(page);
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json: {
    schema: 'dive-site-detail-v1', site_id: site.id, name: 'Example reef', lat, lon: lng, country: 'Indonesia', region: 'Raja Ampat',
    difficulty: 'Beginner', categories: { setting: 'marine', access: 'boat', features: 'reef' }, sources: [], related: [], photo: null } }));
  await page.route('**/data/dive-site-details/v2/*.json', route => route.fulfill({ status: 404, body: 'none' }));
  await page.route('**/data/dive-experience-outlook/**/manifest.json', route => route.fulfill({ json: {
    dataVersion: current.outlookDataVersion, scoringVersion: current.scoringVersion,
    scoring: { overallThresholds: current.thresholds }, ...manifest } }));
  await page.route('**/js/dive-experience-outlook-map.js*', route => route.fulfill({ contentType: 'text/javascript', body: gridModule }));
  await page.route('**/datasets/dive-experience-land-mask-v1.bin.gz', route => route.fulfill({ body: 'mask' }));
  await page.goto(`/dive-site.html?id=${site.id}`, { waitUntil: 'domcontentloaded' });
}
const score = page => page.locator('.site-photo-gallery-rating__score');
const source = page => page.locator('.site-photo-gallery-rating').getAttribute('data-rating-source');
const grid = page => page.evaluate(() => window.__grid);

test('the score comes from the precomputed months, and the grid is fetched only afterwards', async ({ page }) => {
  await open(page, rated);
  const expected = yearOf(rated)[6];
  await expect(score(page)).toContainText(`${expected}/100`);
  expect(await source(page)).toBe('precomputed');
  // The grid is fetched in a quiet moment after the score, for the comparison with other sites.
  await page.clock.fastForward(4000);
  await expect.poll(async () => (await grid(page)).stores).toBe(1);
  const loaded = await grid(page);
  expect(loaded.scoreWhenCreated).toBe('ready');
  expect(loaded.samples).toBe(0);
  await expect(score(page)).toContainText(`${expected}/100`);
});

test('another month shows that month\'s precomputed score', async ({ page }) => {
  await open(page, rated, { month: 1 });
  await expect(score(page)).toContainText(`${yearOf(rated)[0]}/100`);
  expect(await source(page)).toBe('precomputed');
});

test('a site with no score in any month says so without asking the grid', async ({ page }) => {
  await open(page, unscored);
  await expect(score(page)).toHaveText('No score available');
  expect(await source(page)).toBe('precomputed');
  expect((await grid(page)).samples).toBe(0);
});

test('a different data version in the manifest makes the card use the grid', async ({ page }) => {
  await open(page, rated, { manifest: { dataVersion: 'sha256-newer' } });
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('a different scoring version makes the card use the grid', async ({ page }) => {
  await open(page, rated, { manifest: { scoringVersion: 'dive-experience-v6' } });
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('different score bands make the card use the grid', async ({ page }) => {
  await open(page, rated, { manifest: { scoring: { overallThresholds: { excellent: 90, good: 75, fair: 60 } } } });
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('a site whose record has moved since the build uses the grid', async ({ page }) => {
  await open(page, rated, { lat: rated.lat + 0.0001 });
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('a site that is not in the shards uses the grid', async ({ page }) => {
  const stranger = { ...rated, id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', key: 'ffffffff-ffff', file: shard('ff.json') };
  stranger.file = { ...stranger.file, outlookDataVersion: rated.file.outlookDataVersion };
  await open(page, stranger);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('the monthly chart reads the precomputed months and the grid is not needed for it', { tag: '@desktop-only' }, async ({ page }) => {
  await open(page, rated);
  await expect(score(page)).toContainText(`${yearOf(rated)[6]}/100`);
  await page.locator('.site-photo-gallery-rating').focus();
  await expect(page.locator('.site-photo-gallery-rating__trend-chart svg, .site-photo-gallery-rating__trend-chart canvas').first()).toBeVisible();
  expect((await grid(page)).samples).toBe(0);
});

test('with the precomputed scores switched off the grid gives the score', async ({ page }) => {
  await page.addInitScript(() => { window.DIVEATLAS_PRECOMPUTED_RATING = false; });
  await open(page, rated);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

// Scores computed by other sampling code or land mask than the page's script was written for are never shown.
test('shards stamped by other scoring code than the card script (an old shard with a new script) use the grid', async ({ page }) => {
  await page.route('**/datasets/site-months/*.json*', async route => {
    const shardFile = await (await route.fetch()).json();
    await route.fulfill({ json: { ...shardFile, inputsVersion: 'aaaaaaaaaaaaaaaa' } });
  });
  await open(page, rated);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('a card script stamped for other scoring code than the shards (a new shard with an old script) uses the grid', async ({ page }) => {
  await page.route('**/js/dive-site-rating-card.js*', async route => {
    const script = await (await route.fetch()).text();
    expect(script).toMatch(/const INPUTS_VERSION = '[0-9a-f]{16}';/);
    await route.fulfill({ contentType: 'text/javascript', body: script.replace(/const INPUTS_VERSION = '[0-9a-f]{16}';/, "const INPUTS_VERSION = 'bbbbbbbbbbbbbbbb';") });
  });
  await open(page, rated);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('shards without a stamp use the grid', async ({ page }) => {
  await page.route('**/datasets/site-months/*.json*', async route => {
    const { inputsVersion, ...unstamped } = await (await route.fetch()).json();
    await route.fulfill({ json: unstamped });
  });
  await open(page, rated);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

// A shard that never arrives is given up on after the grid path's own limit (45 s for a first answer).
test('a shard that never answers falls back to the grid after the answer limit', async ({ page }) => {
  await page.route('**/datasets/site-months/*.json*', () => new Promise(() => {}));
  const asked = page.waitForRequest('**/datasets/site-months/*.json*');
  await open(page, rated);
  await asked;
  await page.clock.fastForward(30000);
  await expect(score(page)).toHaveText('Loading rating…');
  await page.clock.fastForward(16000);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

test('a shard that starts and then stalls falls back to the grid after the stall limit', async ({ page }) => {
  await page.route('**/datasets/site-months/*.json*', async route => {
    // Headers now, the body never.
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-length': '100000' }, body: '{"sch' });
  });
  const asked = page.waitForRequest('**/datasets/site-months/*.json*');
  await open(page, rated);
  await asked;
  await page.clock.fastForward(20000);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`, { timeout: 15000 });
  expect(await source(page)).toBe('grid');
});

// A committed page, as the build rewrites it (the same step the rating-load tests use).
const builtPage = slug => require('node:child_process').execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c',
  'import sys; from tools.site_header_assets import install_shared_header_assets as build; '
  + 'sys.stdout.buffer.write(build(open(sys.argv[1], encoding="utf-8").read(), "0.0.1").encode("utf-8"))',
  `dive-sites/${slug}/index.html`], { maxBuffer: 8 * 1024 * 1024 }).toString('utf8');

test('a months script that never loads falls back to the grid after the answer limit', async ({ page }) => {
  // The shared page's season section asks for the same script and holds the page's load event while it
  // hangs, so this is checked on a built page, whose card is the only one asking.
  const slug = 'ss-thistlegorm-wreck';
  await page.clock.install({ time: new Date(2026, 6, 15, 12) });
  await page.addInitScript(state => { window.__grid = state; }, { stores: 0, samples: 0, scoreWhenCreated: null });
  await page.route('https://**', route => route.abort());
  await mockR2Images(page);
  await page.route(`**/dive-sites/${slug}/`, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: builtPage(slug) }));
  await page.route('**/data/dive-experience-outlook/**/manifest.json', route => route.fulfill({ json: {
    dataVersion: rated.file.outlookDataVersion, scoringVersion: rated.file.scoringVersion, scoring: { overallThresholds: rated.file.thresholds } } }));
  await page.route('**/js/dive-experience-outlook-map.js*', route => route.fulfill({ contentType: 'text/javascript', body: gridModule }));
  await page.route('**/datasets/dive-experience-land-mask-v1.bin.gz', route => route.fulfill({ body: 'mask' }));
  await page.route('**/js/site-months.js*', () => new Promise(() => {}));
  let asked = false;
  page.on('request', request => { if (request.url().includes('/js/site-months.js')) asked = true; });
  await page.goto(`/dive-sites/${slug}/`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => asked).toBe(true);
  await page.clock.fastForward(30000);
  await expect(score(page)).toHaveText('Loading rating…');
  await page.clock.fastForward(16000);
  await expect(score(page)).toContainText(`${GRID_SCORE}/100`);
  expect(await source(page)).toBe('grid');
});

// js/site-season.js used to add a script tag each time the page changed while the months script was
// still on its way, which changed the page again, and so on without end: the page stopped responding.
test('a slow months script does not freeze the shared page', async ({ page }) => {
  let requests = 0;
  await page.route('**/js/site-months.js*', async route => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 3000));
    await route.continue();
  });
  await open(page, rated);
  await expect(score(page)).toContainText('/100', { timeout: 20000 });
  // The season section asks once and the rating card once.
  expect(requests).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.querySelectorAll('script[src*="site-months.js"]').length)).toBeLessThanOrEqual(2);
});
