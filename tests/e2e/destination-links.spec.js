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

test('the destination index is not fetched until a popup or search needs it', async ({ page }) => {
  const requests = [];
  page.on('request', request => { if (request.url().includes('destination-index')) requests.push(request.url()); });
  // Stay at the world view: from zoom 5 the map labels fetch the index (destination-labels.spec.js).
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await page.waitForLoadState('networkidle');
  expect(requests).toHaveLength(0);
});

test('search lists a Guide link for a region with a destination page that opens it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('La Paz Sea of Cortez');
  const guide = page.locator('#diveSearchResults .dive-search-result-guide').first();
  await expect(guide).toBeVisible({ timeout:30_000 });
  await expect(guide).toHaveText('Guide →');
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
  await expect(link).toContainText('guide →');
  await link.click();
  await expect(page).toHaveURL(/\/regions\/mexico\/la-paz-sea-of-cortez\/$/);
});

test('a site popup links to its destination and nearby marine life', async ({ page }) => {
  await openSite(page, 'Fang Ming');
  const popup = page.locator('.leaflet-popup.dive-site-popup').first();
  const line = popup.locator('.dive-popup-destination__link');
  await expect(line).toContainText('La Paz Sea of Cortez, Mexico · guide →');
  await expect(line.locator('svg')).toHaveCount(1);
  await expect(popup.locator('.dive-popup-destination__label')).toHaveText('Marine life recorded nearby');
  const chips = popup.locator('.dive-popup-destination__chip');
  await expect(chips).toHaveCount(await page.evaluate(() => window.innerWidth <= 720) ? 1 : 2);
  await expect(chips.first()).toHaveAttribute('href', /^\/species\/[a-z-]+\/$/);
  await chips.first().click();
  await expect(page).toHaveURL(/\/species\/[a-z-]+\/$/);
});

test('the popup destination line navigates to the destination page', async ({ page }) => {
  await openSite(page, 'Fang Ming');
  await page.locator('.leaflet-popup.dive-site-popup .dive-popup-destination__link').first().click();
  await expect(page).toHaveURL(/\/regions\/mexico\/la-paz-sea-of-cortez\/$/);
});

test('a site with no destination shows nothing extra', async ({ page }) => {
  await openSite(page, 'Ada Ciganlija-Smokvica');
  const popup = page.locator('.leaflet-popup.dive-site-popup').first();
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('destination-index') && entry.responseEnd > 0));
  await page.waitForTimeout(500);
  await expect(popup.locator('.dive-popup-destination')).toBeHidden();
  await expect(popup.locator('.dive-popup-destination__link')).toHaveCount(0);
});
