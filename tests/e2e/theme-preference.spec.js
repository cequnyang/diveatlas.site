const { test, expect } = require('@playwright/test');

const THEME_KEY = 'global-coral-map-theme';
const savedTheme = page => page.evaluate(key => localStorage.getItem(key), THEME_KEY);

// Under the old rule the map chose light from 8:00 to 20:00 and dark otherwise,
// while other pages defaulted to light, so the times below would have disagreed.
for (const [scheme, time] of [['dark', '2026-07-01T12:00:00'], ['light', '2026-07-01T22:00:00']]) {
  test(`a first visit follows the ${scheme} system setting on the map and other pages`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(time));
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/compare/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await page.goto('/destinations/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    // Leaving the map does not save a choice the visitor never made.
    expect(await savedTheme(page)).toBeNull();
  });
}

test('a toggled theme is saved and wins over the system setting on every page', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/compare/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#seoThemeButton').evaluate(button => button.click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await savedTheme(page)).toBe('light');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/dive-site.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
