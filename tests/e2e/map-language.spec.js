const { test, expect } = require('@playwright/test');
const { openMap } = require('./support');

// The map keeps English in js/map-app.js and loads other languages from
// js/i18n/map-app/<lang>.js: the starting one before the app runs
// (js/map-language.js), others when chosen.
const MAP = '/?__diveatlas_test=1&lat=-5.7&lng=131&z=7';
const packRequests = page => {
  const requested = [];
  page.on('request', request => {
    const match = new URL(request.url()).pathname.match(/\/js\/i18n\/map-app\/([a-z]+)\.js$/);
    if (match) requested.push(match[1]);
  });
  return requested;
};
const snapshot = (page, lang) => page.evaluate(code => JSON.parse(window.__DIVEATLAS_TEST__.languageSnapshot(code)), lang);

test('English loads no other language, and a language chosen later matches one loaded at startup', async ({ page, browser }) => {
  const requested = packRequests(page);
  await openMap(page, { url: MAP, localStorage: { 'global-coral-map-lang': 'en' } });
  expect(requested).toEqual([]);
  expect(await snapshot(page, 'fr')).toEqual({});

  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('fr'));
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.currentLanguage())).toBe('fr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(requested).toEqual(['fr']);
  const late = await snapshot(page, 'fr');

  const startupPage = await browser.newPage();
  try {
    const startupRequests = packRequests(startupPage);
    await openMap(startupPage, { url: MAP, localStorage: { 'global-coral-map-lang': 'fr' } });
    expect(await startupPage.evaluate(() => window.__DIVEATLAS_TEST__.currentLanguage())).toBe('fr');
    expect(startupRequests).toEqual(['fr']);
    expect(late).toEqual(await snapshot(startupPage, 'fr'));
    expect(Object.keys(late).length).toBeGreaterThan(40);
  } finally {
    await startupPage.close();
  }
});

test('a share preview opens in its language before the map app starts', async ({ page }) => {
  const requested = packRequests(page);
  await openMap(page, { url: `${MAP}&ogPreview=1&hl=ja` });
  expect(requested).toEqual(['ja']);
  // Applied at startup, not by a later switch.
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.currentLanguage())).toBe('ja');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
});
