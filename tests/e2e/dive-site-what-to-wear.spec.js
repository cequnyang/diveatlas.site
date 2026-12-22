const { test, expect } = require('@playwright/test');

// "What to wear" turns the site's monthly water temperature into suggested
// exposure suits. The environmental datasets are not part of the checkout, so
// these tests stand in a conditions service with fixed temperatures and keep the
// real conditions model that does the grouping.
const SITE = '/dive-sites/phyllisia-shipwreck/';

async function stubConditions(page, temperatures) {
  await page.route('https://**', route => route.abort());
  await page.addInitScript(values => {
    const stub = name => { window[name] = {}; };
    ['DiveAtlasCurrentMath', 'DiveAtlasCurrentTileCache', 'DiveAtlasTemperatureQuery', 'DiveAtlasWaterClarityQuery',
      'DiveAtlasRegionalCurrents', 'DiveAtlasWavesView'].forEach(stub);
    window.DiveAtlasTemperatureQuery.createTemperatureQuery = () => ({});
    window.DiveAtlasWaterClarityQuery.createWaterClarityQuery = () => ({});
    window.DiveAtlasRegionalCurrents.createCurrentView = () => ({});
    window.DiveAtlasWavesView.createWavesView = () => ({});
    window.DiveAtlasConditionsService = {
      createDiveConditionsService: () => ({
        query: async (location, month) => ({
          month,
          suitability:{ score:60 },
          metrics:{
            clarity:{ value:12 }, current:{ value:0.2 }, waves:{ value:1 },
            temperature:{ value:values[month - 1] }
          }
        })
      })
    };
  }, temperatures);
}

test('site pages suggest an exposure suit for each run of months', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Warm Dec–Mar, cooler mid-year, like a southern-hemisphere reef.
  await stubConditions(page, [26, 27, 26, 24, 22, 20, 19, 19, 20, 22, 24, 25]);
  await page.goto(SITE);
  const section = page.locator('.monthly-exposure-suit');
  await section.scrollIntoViewIfNeeded();
  await expect(section).toBeVisible();
  await expect(section.getByRole('heading', { name:'What to wear' })).toBeVisible();
  const items = section.locator('li');
  // Read from January: the run that wraps the new year comes first.
  await expect(items).toHaveText([/Dec.*Mar\s*3 mm wetsuit\s*25–27 °C/, /Apr.*May\s*5 mm wetsuit\s*22–24 °C/,
    /Jun.*Sep\s*7 mm wetsuit\s*19–20 °C/, /Oct.*Nov\s*5 mm wetsuit\s*22–24 °C/]);
  await expect(items.first()).toHaveAttribute('data-suit', '3mm');
  await expect(section).toContainText('typical water temperature at 5 m');
  expect(errors).toEqual([]);
});

test('a year in one band reads All year and follows the page language', async ({ page }) => {
  await stubConditions(page, Array(12).fill(6));
  await page.goto(SITE);
  const section = page.locator('.monthly-exposure-suit');
  await expect(section.locator('li')).toHaveText([/All year\s*Drysuit/]);
  await page.evaluate(() => {
    document.documentElement.lang = 'de';
    window.DiveAtlasSiteDetailI18n?.setLanguage('de');
    window.dispatchEvent(new CustomEvent('diveatlas:language-change', { detail:{ language:'de' } }));
  });
  await expect(section.getByRole('heading')).toHaveText('Was anziehen');
  await expect(section.locator('li')).toHaveText([/Ganzjährig\s*Trockenanzug/]);
});

test('a steady warm year reads as one row with both suits, in the chosen unit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('diveatlas-temperature-unit', 'F'));
  await stubConditions(page, [29.3, 29.2, 29.4, 29.5, 29.4, 28.8, 28.2, 27.9, 28.4, 29.1, 29.6, 29.5]);
  await page.goto(SITE);
  const section = page.locator('.monthly-exposure-suit');
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('li')).toHaveText([/All year\s*Rash guard or dive skin \/ 3 mm wetsuit\s*82–85 °F/]);
  expect(await section.locator('li').evaluate(node => getComputedStyle(node, '::before').content)).toBe('none');
});

test('the suit list stays hidden without temperature data', async ({ page }) => {
  await stubConditions(page, Array(12).fill(null));
  await page.goto(SITE);
  await expect(page.locator('.monthly-conditions-chart')).toBeVisible();
  await expect(page.locator('.monthly-exposure-suit')).toBeHidden();
});
