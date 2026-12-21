const { test, expect } = require('@playwright/test');

// Destination name labels on the map (js/destination-labels.js) between zoom 5 and 10.
const RED_SEA = '/regions/egypt/red-sea/';

async function openMap(page, query = '') {
  // IP geolocation would move the first view to zoom 7; keep the world view.
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto(`/?__diveatlas_test=1${query}`);
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
}
const setView = (page, lat, lng, zoom) =>
  page.evaluate(([lat, lng, zoom]) => window.__DIVEATLAS_TEST__.map.setView([lat, lng], zoom, { animate:false }), [lat, lng, zoom]);
const labels = page => page.locator('.destination-map-label a');

test('labels and the destination index load only once the map reaches zoom 5', async ({ page }) => {
  const requests = [];
  page.on('request', request => { if (/destination-(index|labels)/.test(request.url())) requests.push(request.url()); });
  await openMap(page);
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom())).toBeLessThan(5);
  expect(requests).toHaveLength(0);
  await expect(labels(page)).toHaveCount(0);
  await setView(page, 26.5, 34.5, 6);
  await expect(labels(page).first()).toBeVisible({ timeout:15_000 });
  expect(requests.some(url => url.includes('destination-index.json'))).toBe(true);
});

test('labels name destinations at zoom 6, stay clear of markers and each other, and hide outside zoom 5-9', async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  await expect(redSea).toHaveText('Red Sea');
  await expect(redSea).toHaveAttribute('data-ui-action', 'destination_from_label');
  // Give the dive markers time to settle, then check the placement.
  await page.waitForTimeout(1500);
  const overlaps = await page.evaluate(() => {
    const boxes = selector => [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(box => box.width && box.height);
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const labelBoxes = boxes('.destination-map-label a');
    const markerBoxes = boxes('.leaflet-diveSite-pane .leaflet-marker-icon, .leaflet-diveSite-pane .leaflet-interactive');
    let count = 0;
    labelBoxes.forEach((label, index) => {
      count += markerBoxes.filter(marker => hit(label, marker)).length;
      count += labelBoxes.slice(index + 1).filter(other => hit(label, other)).length;
    });
    return { count, labels:labelBoxes.length };
  });
  expect(overlaps.labels).toBeGreaterThan(1);
  expect(overlaps.count).toBe(0);
  await setView(page, 26.5, 34.5, 4);
  await expect(labels(page)).toHaveCount(0);
  await setView(page, 26.5, 34.5, 10);
  await page.waitForTimeout(800);
  await expect(labels(page)).toHaveCount(0);
});

test('a label opens its destination guide', async ({ page, isMobile }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  if (isMobile) await redSea.tap();
  else await redSea.click();
  await expect(page).toHaveURL(new RegExp(`${RED_SEA.replace(/\//g, '\\/')}$`));
});

test('labels follow the dive-site layer toggle', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const toggle = page.locator('#diveLayerToggle');
  await toggle.uncheck({ force:true });
  await expect(labels(page)).toHaveCount(0);
  await toggle.check({ force:true });
  await expect(labels(page).first()).toBeVisible({ timeout:5_000 });
});
