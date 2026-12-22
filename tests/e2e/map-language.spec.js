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
// Dive-site names: datasets/dive-site-names/<lang>.js, or 'whole' for the
// whole datasets/dive-site-name-translations.js the map no longer loads.
const nameRequests = page => {
  const requested = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.endsWith('/datasets/dive-site-name-translations.js')) requested.push('whole');
    const match = pathname.match(/\/datasets\/dive-site-names\/([a-z]+)\.js$/);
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

test('the map loads dive-site names only for the language in use', async ({ page, browser }) => {
  const requested = nameRequests(page);
  await openMap(page, { url: MAP, localStorage: { 'global-coral-map-lang': 'en' } });
  expect(requested).toEqual([]);
  // English search reads the names every language shares, such as verified Japanese names.
  await page.evaluate(() => window.__DIVEATLAS_TEST__.diveSearchReady());
  expect(requested).toEqual(['en']);
  expect(await page.evaluate(() => window.DiveAtlasAreaSearch.verifiedSiteNames('0bf0cafb-6178-4107-bba7-afa72a66eae0')))
    .toContain('バラクーダポイント');

  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('ko'));
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.currentLanguage())).toBe('ko');
  await expect.poll(() => requested).toEqual(['en', 'ko']);
  await expect.poll(() => page.evaluate(() => window.DIVE_SITE_NAME_TRANSLATIONS.languages)).toEqual(['en', 'ko']);
  const names = await page.evaluate(() => {
    const catalog = window.DIVE_SITE_NAME_TRANSLATIONS;
    const entries = Object.values(catalog.searchNamesBySiteId);
    return { languages: catalog.languages, korean: entries.filter(entry => entry.ko).length, japanese: entries.filter(entry => entry.ja).length };
  });
  expect(names).toEqual({ languages: ['en', 'ko'], korean: expect.any(Number), japanese: 0 });
  expect(names.korean).toBeGreaterThan(1000);

  const startupPage = await browser.newPage();
  try {
    const startupRequests = nameRequests(startupPage);
    await openMap(startupPage, { url: MAP, localStorage: { 'global-coral-map-lang': 'zh' } });
    await expect.poll(() => startupRequests).toEqual(['zh']);
    await startupPage.evaluate(() => window.__DIVEATLAS_TEST__.diveSearchReady());
    expect(startupRequests).toEqual(['zh']);
  } finally {
    await startupPage.close();
  }
});

// Panels that start hidden get their text on first show or once the page is
// idle. Holding back the map's idle flush (`flushOne`) keeps them pending; the
// app's other idle work runs as usual.
async function openWithPendingPanelTexts(page, { url = MAP, view = 'default', welcome = false } = {}) {
  await page.addInitScript(() => {
    const requestIdle = window.requestIdleCallback.bind(window);
    window.__heldPanelTexts = [];
    window.requestIdleCallback = (callback, options) => callback.name === 'flushOne'
      ? window.__heldPanelTexts.push(callback)
      : requestIdle(callback, options);
  });
  // Localized site names redraw every text when they arrive, which would hide a
  // panel left unrendered at startup.
  await page.route('**/datasets/dive-site-names/*.js', route => route.abort());
  await openMap(page, { url, localStorage: {
    'global-coral-map-lang': 'fr',
    'global-coral-map-environment-view-v1': view,
    ...(welcome ? {} : { 'global-coral-map-welcome-suppressed-v1': '1' })
  } });
  await expect.poll(() => page.evaluate(() => window.__heldPanelTexts.length)).toBe(1);
}
const flushPanelTexts = page => page.evaluate(() => {
  while (window.__heldPanelTexts.length) window.__heldPanelTexts.shift()({ timeRemaining: () => 50, didTimeout: false });
});
// A real click event, without depending on where each layout puts the control.
const clickInPage = (page, selector) => page.locator(selector).evaluate(element => element.click());
const chooseView = (page, view) => clickInPage(page, `input[name="environmentView"][value="${view}"]`);

const PANEL_TEXTS = {
  temperature: [['#temperatureTitle', 'Température', 'Temperatur'], ['#temperatureMonth option[value="1"]', 'janvier', 'Januar']],
  'water-clarity': [['#waterClarityMonth option[value="1"]', 'janvier', 'Januar']],
  'dive-experience-outlook': [['#diveExperienceOutlookPanel .temperature-legend-title', 'Échelle du score', 'Punkteskala']],
  waves: [['#wavesTitle', 'Vagues', 'Wellen']],
  'reef-survey-condition': [['#reefSurveyConditionControls .temperature-heading-title', 'État du récif', 'Riffzustand']]
};
const GUIDE_INTRO_FR = 'Explorez les récifs coralliens, les observations marines et les sites de plongée du monde entier.';
const GUIDE_INTRO_DE = 'Entdecke Korallenriffe, Meeresbeobachtungen und Tauchplätze weltweit.';

for (const [view, texts] of Object.entries(PANEL_TEXTS)) {
  test(`choosing ${view} before the idle flush shows its text in French`, async ({ page }) => {
    await openWithPendingPanelTexts(page);
    for (const [selector, french] of texts) await expect(page.locator(selector)).not.toHaveText(french);
    await chooseView(page, view);
    for (const [selector, french] of texts) await expect(page.locator(selector)).toHaveText(french);
  });

  test(`a saved ${view} view loads in French before the idle flush`, async ({ page }) => {
    await openWithPendingPanelTexts(page, { view });
    for (const [selector, french] of texts) await expect(page.locator(selector)).toHaveText(french);
  });
}

test('a shared link to a deferred view loads it in French before the idle flush', async ({ page }) => {
  await openWithPendingPanelTexts(page, { url: `${MAP}&view=waves` });
  await expect(page.locator('input[name="environmentView"][value="waves"]')).toBeChecked();
  await expect(page.locator('#wavesTitle')).toHaveText('Vagues');
});

test('the layer guide opens in French before the idle flush', async ({ page }) => {
  await openWithPendingPanelTexts(page);
  await expect(page.locator('#tutorialIntro')).not.toHaveText(GUIDE_INTRO_FR);
  await clickInPage(page, '#bioLegendGuide');
  await expect(page.locator('#tutorialBackdrop')).toBeVisible();
  await expect(page.locator('#tutorialIntro')).toHaveText(GUIDE_INTRO_FR);
  await expect(page.locator('#tutorialStartLabel')).toHaveText('Commencer à explorer');

  // A language chosen with the guide open applies to it at once.
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('de'));
  await expect(page.locator('#tutorialIntro')).toHaveText(GUIDE_INTRO_DE);
});

test('the welcome card follows the language, and its guide opens in French, before the idle flush', async ({ page }) => {
  await openWithPendingPanelTexts(page, { welcome: true });
  await expect(page.locator('#mapWelcomeSearch')).toBeAttached();
  const searchLabel = await page.locator('#mapWelcomeSearch').getAttribute('placeholder');
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('de'));
  await expect(page.locator('#mapWelcomeSearch')).not.toHaveAttribute('placeholder', searchLabel);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('fr'));
  await expect(page.locator('#mapWelcomeSearch')).toHaveAttribute('placeholder', searchLabel);

  await clickInPage(page, '#mapWelcome [data-action="guide"]');
  await expect(page.locator('#tutorialIntro')).toHaveText(GUIDE_INTRO_FR);
});

test('a language switch while panel text is pending leaves no earlier language behind', async ({ page }) => {
  await openWithPendingPanelTexts(page);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('de'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await flushPanelTexts(page);
  for (const texts of Object.values(PANEL_TEXTS)) {
    for (const [selector, , german] of texts) await expect(page.locator(selector)).toHaveText(german);
  }
  await expect(page.locator('#tutorialIntro')).toHaveText(GUIDE_INTRO_DE);

  // Once flushed, every panel updates with the language.
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLanguage('fr'));
  for (const texts of Object.values(PANEL_TEXTS)) {
    for (const [selector, french] of texts) await expect(page.locator(selector)).toHaveText(french);
  }
  await expect(page.locator('#tutorialIntro')).toHaveText(GUIDE_INTRO_FR);
  expect(await page.evaluate(() => window.__heldPanelTexts.length)).toBe(0);
});
