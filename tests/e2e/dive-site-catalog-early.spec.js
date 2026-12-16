const { test, expect } = require('@playwright/test');
const { openMap } = require('./support');

// index.html (#diveSiteCatalogEarly) starts the map catalog's first files
// before js/map-app.js arrives, and the app uses them instead of fetching again.
// Holding the app back shows which files started without it.
async function catalogRequestsBeforeApp(page, url) {
  const requests = [];
  let appArrived = false;
  page.on('request', request => {
    const match = new URL(request.url()).pathname.match(/\/data\/dive-site-catalog\/v1\/(.+)$/);
    if (match) requests.push({ file: match[1], beforeApp: !appArrived });
  });
  await page.route('**/js/map-app.js*', async route => {
    await new Promise(resolve => setTimeout(resolve, 1500));
    appArrived = true;
    await route.continue();
  });
  await openMap(page, { url, waitForDiveCatalog: false });
  await expect.poll(() => page.evaluate(() => Array.isArray(window.DIVE_SITES_DATA))).toBe(true);
  // The map used every file started early: the loader chose as the map does.
  expect(await page.evaluate(() => window.DiveAtlasCatalogEarly.pending())).toEqual([]);
  // The map fetched only the whole catalog itself.
  expect(requests.filter(request => !request.beforeApp).map(request => request.file)).toEqual(['all.json']);
  return requests.filter(request => request.beforeApp).map(request => request.file).sort();
}

test('a zoomed-in link starts its areas before the map app arrives', async ({ page }) => {
  const early = await catalogRequestsBeforeApp(page, '/?__diveatlas_test=1&lat=-8.4&lng=115.6&z=9');
  // Bali's area, and on a tall phone screen the one south of it.
  expect(early).toContain('-1_11.json');
  expect(early).toContain('index.json');
  expect(early.every(file => /^(index|-?\d+_-?\d+)\.json$/.test(file))).toBe(true);
});

test('a zoomed-out link starts the overview before the map app arrives', async ({ page }) => {
  expect(await catalogRequestsBeforeApp(page, '/?__diveatlas_test=1&lat=0&lng=120&z=4')).toEqual(['index.json', 'overview.json']);
});
