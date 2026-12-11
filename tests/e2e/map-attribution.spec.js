const { test, expect } = require('@playwright/test');
const { openMap } = require('./support');

// The main map's credits use the same pill as the dive log map and the site's
// photos: a white pill whose (i) button shows or hides them.
test('main map credits sit in the shared attribution pill and toggle with its button', async ({ page }) => {
  await openMap(page);
  const pill = page.locator('.leaflet-bottom.leaflet-right > details.attribution-pill.leaflet-control');
  const toggle = pill.locator(':scope > summary.attribution-pill__toggle');
  const credits = pill.locator(':scope > .attribution-pill__inner');
  await expect(pill).toHaveCount(1);
  await expect(page.locator('.leaflet-control-attribution')).toHaveCount(0);
  await expect(credits).toContainText('Leaflet');
  await expect(toggle).toHaveAttribute('aria-label', 'Toggle attribution');
  // Phones start with only the button, like MapLibre's compact control.
  const narrow = page.viewportSize().width <= 720;
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(!narrow);
  await toggle.click();
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(narrow);
  await expect(credits).toBeVisible({ visible:narrow });
  // The pill stays inside the map at the bottom right.
  const map = await page.locator('#map').boundingBox();
  const button = await toggle.boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual(map.x + map.width);
  expect(button.y + button.height).toBeLessThanOrEqual(map.y + map.height);
});

test('main map credits fold the first time the map is dragged @desktop-only', async ({ page }) => {
  await openMap(page);
  const pill = page.locator('.leaflet-bottom.leaflet-right > details.attribution-pill');
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(true);
  const map = await page.locator('#map').boundingBox();
  const x = map.x + map.width * 0.6;
  const y = map.y + map.height * 0.6;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y - 40, { steps:8 });
  await page.mouse.up();
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(false);
  // Reopening it afterwards keeps it open through later drags.
  await pill.locator(':scope > summary').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps:6 });
  await page.mouse.up();
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(true);
});

test('main map attribution button follows the page language', async ({ page }) => {
  await openMap(page);
  await page.evaluate(() => {
    document.documentElement.lang = 'zh';
    window.dispatchEvent(new Event('diveatlas:language-change'));
  });
  await expect(page.locator('.leaflet-bottom.leaflet-right .attribution-pill__toggle')).toHaveAttribute('aria-label', '显示或隐藏版权信息');
});
