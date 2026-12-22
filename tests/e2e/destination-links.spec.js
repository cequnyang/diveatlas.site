const { test, expect } = require('@playwright/test');

async function openTopSearch(page) {
  if (await page.locator('#diveSearchToggle').getAttribute('aria-expanded') !== 'true'
    && await page.locator('#diveSearchToggle').isVisible()) await page.locator('#diveSearchToggle').click();
  await page.locator('#diveSearchInput').click();
}
async function openSite(page, query) {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill(query);
  await page.locator('#diveSearchResults [data-result-kind="site"]').first().click({ timeout:30_000 });
  await expect(page.locator('.leaflet-popup.dive-site-popup').first()).toBeVisible({ timeout:15_000 });
}

test('the destination index is not fetched in the page load: the map labels, a popup or a search fetch it later', async ({ page }) => {
  const requests = [];
  let loaded = false;
  page.on('load', () => { loaded = true; });
  page.on('request', request => { if (request.url().includes('destination-index')) requests.push({ url: request.url(), afterLoad: loaded }); });
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await page.waitForLoadState('networkidle');
  // The map labels (any zoom, js/destination-labels.js) ask for it at an idle moment after the first map data.
  expect(requests.every(request => request.afterLoad)).toBe(true);
});

test('search lists a Guide link for a region with a destination page that opens it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('La Paz Sea of Cortez');
  const guide = page.locator('#diveSearchResults .dive-search-result-guide').first();
  await expect(guide).toBeVisible({ timeout:30_000 });
  await expect(guide).toHaveText('Guide');
  await expect(guide).toHaveAttribute('href', '/regions/mexico/la-paz-sea-of-cortez/');
  // The row still moves the map and leaves the page in place.
  await page.locator('#diveSearchResults [data-result-kind="destination"]').first().click();
  await expect(page).toHaveURL(/\/\?/);
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('La Paz Sea of Cortez');
  await page.locator('#diveSearchResults .dive-search-result-guide').first().click();
  await expect(page).toHaveURL(/\/regions\/mexico\/la-paz-sea-of-cortez\/$/);
});

test('a region without a destination page gets no Guide link', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('Emirate of Fujairah');
  await expect(page.locator('#diveSearchResults [data-result-kind="destination"]').first()).toBeVisible({ timeout:30_000 });
  await expect(page.locator('#diveSearchResults .dive-search-result-guide')).toHaveCount(0);
});

test('the welcome card offers the guide after a region search moves the map', async ({ page }) => {
  await page.goto('/?__diveatlas_test=1');
  const search = page.locator('#mapWelcomeSearch');
  await search.fill('La Paz Sea of Cortez');
  await expect(page.locator('#diveSearchResults .dive-search-result-guide').first()).toBeVisible({ timeout:30_000 });
  await page.locator('#diveSearchResults [data-area-key]').first().click();
  const link = page.locator('.map-welcome-guide');
  await expect(link).toBeVisible();
  await expect(link).toContainText('guide');
  await link.click();
  await expect(page).toHaveURL(/\/regions\/mexico\/la-paz-sea-of-cortez\/$/);
});

test('a site popup shows the destination row and the best-months / nearby-species property rows', async ({ page }) => {
  await openSite(page, 'Fang Ming');
  const popup = page.locator('.leaflet-popup.dive-site-popup').first();
  const row = popup.locator('.dive-popup-destination > a.dive-popup-rating');
  await expect(row).toBeVisible();
  await expect(row.locator('.dive-popup-property__label')).toHaveText('Destination');
  await expect(row.locator('.dive-popup-rating__value')).toHaveText('La Paz Sea of Cortez');
  await expect(row).toHaveAttribute('data-ui-action', 'destination_from_popup');
  await expect(row).not.toContainText('→');
  await expect(popup.locator('.dive-popup-destination svg')).toHaveCount(0);
  const rows = popup.locator('.dive-popup-properties .dive-popup-property');
  await expect(rows.filter({ hasText: 'Best months' })).toHaveCount(1);
  const species = rows.filter({ hasText: 'Nearby species' });
  await expect(species).toHaveCount(1);
  const links = species.locator('.dive-popup-property__value a');
  expect(await links.count()).toBeLessThanOrEqual(2);
  await expect(links.first()).toHaveAttribute('href', /^\/species\/[a-z-]+\/$/);
  await expect(links.first()).toHaveAttribute('data-ui-action', 'species_from_popup');
  await links.first().click();
  await expect(page).toHaveURL(/\/species\/[a-z-]+\/$/);
});

test('the popup summary is clamped to four lines', async ({ page }) => {
  await openSite(page, 'Fang Ming');
  const summary = page.locator('.leaflet-popup.dive-site-popup .dive-popup-summary p').first();
  await expect(summary).toBeVisible({ timeout: 15_000 });
  const { height, lineHeight } = await summary.evaluate(el => ({ height: el.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(height).toBeLessThanOrEqual(4 * lineHeight + 1);
});

test('the popup destination row navigates to the destination page', async ({ page }) => {
  await openSite(page, 'Fang Ming');
  await page.locator('.leaflet-popup.dive-site-popup .dive-popup-destination > a').first().click();
  await expect(page).toHaveURL(/\/regions\/mexico\/la-paz-sea-of-cortez\/$/);
});

test('a site with no destination shows nothing extra', async ({ page }) => {
  await openSite(page, 'Ada Ciganlija-Smokvica');
  const popup = page.locator('.leaflet-popup.dive-site-popup').first();
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('destination-index') && entry.responseEnd > 0));
  await page.waitForTimeout(500);
  await expect(popup.locator('.dive-popup-destination')).toBeHidden();
  await expect(popup.locator('.dive-popup-destination > a')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-property').filter({ hasText: /Best months|Nearby species/ })).toHaveCount(0);
});
