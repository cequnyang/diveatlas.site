const { test, expect } = require('@playwright/test');

const RECENT_KEY = 'diveatlas-recent-sites-v1';

async function openTopSearch(page) {
  if (await page.locator('#diveSearchToggle').getAttribute('aria-expanded') !== 'true'
    && await page.locator('#diveSearchToggle').isVisible()) {
    await page.locator('#diveSearchToggle').click();
  }
  await page.locator('#diveSearchInput').click();
}

test('the empty search lists recently opened dive sites and can clear them', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');

  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('1000 Rocks');
  const result = page.locator('#diveSearchResults [data-result-kind="site"]').first();
  await expect(result).toBeVisible({ timeout:30_000 });
  const name = (await result.locator('.dive-search-result-title').textContent()).trim();
  await result.click();
  await expect(page.locator('.leaflet-popup').first()).toBeVisible({ timeout:15_000 });
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]').length, RECENT_KEY)).toBe(1);

  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('');
  const head = page.locator('#diveSearchResults .dive-search-recent-head');
  await expect(head).toBeVisible();
  await expect(head).toContainText('Recently viewed');
  const recent = page.locator('#diveSearchResults [data-result-kind="site"]');
  await expect(recent).toHaveCount(1);
  await expect(recent.locator('.dive-search-result-title')).toHaveText(name);

  await head.getByRole('button', { name:'Clear recently viewed dive sites' }).click();
  await expect(head).toHaveCount(0);
  await expect(page.locator('#diveSearchResults .dive-search-empty')).toBeVisible();
  await expect(page.locator('#diveSearchInput')).toBeFocused();
  expect(await page.evaluate(key => localStorage.getItem(key), RECENT_KEY)).toBeNull();
});

test('a recently viewed site opens again from the empty search', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto('/?__diveatlas_test=1');
  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('1000 Rocks');
  await page.locator('#diveSearchResults [data-result-kind="site"]').first().click({ timeout:30_000 });
  await expect(page.locator('.leaflet-popup').first()).toBeVisible({ timeout:15_000 });
  await page.evaluate(() => window.__DIVEATLAS_TEST__.map.closePopup());

  await openTopSearch(page);
  await page.locator('#diveSearchInput').fill('');
  // The list for the emptied query renders after the search debounce; a click before that is ignored as stale.
  await expect(page.locator('#diveSearchResults .dive-search-recent-head')).toBeVisible();
  await page.locator('#diveSearchResults [data-result-kind="site"]').first().click();
  await expect(page.locator('.leaflet-popup').first()).toBeVisible({ timeout:15_000 });
  await expect(page.locator('#diveSearchInput')).toHaveValue('1000 Rocks');
});
