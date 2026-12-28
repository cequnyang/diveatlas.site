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
