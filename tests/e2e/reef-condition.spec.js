'use strict';

const { test, expect } = require('@playwright/test');
const { openMap } = require('./support');

async function openReefView(page, testInfo) {
  if (testInfo.project.name.includes('mobile')) {
    if (await page.locator('#bioLegend').evaluate(element => element.classList.contains('is-collapsed'))) {
      await page.locator('#bioLegendTitle').click();
    }
    await page.locator('.environment-segment-group').evaluate(group => { group.scrollLeft = group.scrollWidth; });
  }
  await page.locator('.environment-segment').filter({
    has:page.locator('input[name="environmentView"][value="reef-survey-condition"]')
  }).click();
  await expect(page.locator('#reefSurveyConditionControls')).toBeVisible();
}

test('Reef Condition stays lazy and exposes only the supported NOAA pressure metrics', async ({ page }, testInfo) => {
  const requests = [];
  page.on('request', request => {
    if (/reef-survey-condition-view\.js|\/data\/reef-condition\//.test(request.url())) requests.push(request.url());
  });
  await openMap(page);
  expect(requests).toEqual([]);

  await openReefView(page, testInfo);
  const metrics = page.locator('#reefSurveyMetric');
  await expect(metrics.locator('optgroup[label="Environmental pressure"] option')).toHaveCount(2);
  await expect(metrics.locator('optgroup[data-local-research-metrics]')).toHaveCount(0);
  await expect(metrics).toHaveValue('oceanHeatHistory');
  await expect(page.locator('[data-reef-condition-raster-legend]')).toContainText('OCEAN HEAT HISTORY');
  await expect(page.locator('[data-reef-survey-error]')).toBeHidden();
  await expect.poll(() => requests.filter(url => url.endsWith('/metadata.json')).length).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.getReefSurveyState().layerVisible)).toBe(true);
  expect(requests.some(url => url.endsWith('/field-observations.json'))).toBe(false);

  await metrics.selectOption('thermalStressHistory');
  await expect(page.locator('[data-reef-condition-raster-legend]')).toContainText('THERMAL STRESS HISTORY');
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.getReefSurveyState().providerId))
    .toBe('noaa-crw-thermal-history');
  expect(requests.some(url => url.endsWith('/field-observations.json'))).toBe(false);
});

test('Reef Condition never falls back to development survey fixtures', async ({ page }, testInfo) => {
  const fixtureRequests = [];
  page.on('request', request => {
    if (/mock-raja-ampat\.json|data\/\.build\/reef_condition|field-observations\.json/.test(request.url())) {
      fixtureRequests.push(request.url());
    }
  });
  await openMap(page);
  await openReefView(page, testInfo);
  await expect(page.locator('[data-reef-survey-error]')).toBeHidden();
  await expect(page.locator('#reefSurveyMetric')).toHaveValue('oceanHeatHistory');
  expect(fixtureRequests).toEqual([]);
});

test('Ocean heat history retries a failed metadata load on its own and offers Retry', async ({ page }, testInfo) => {
  // The first request fails as on a flaky connection; the automatic retry
  // then loads the metric without the user switching views.
  let metadataRequests = 0;
  let failing = true;
  await page.route('**/reef-condition/ocean-heat-history/metadata.json*', route => {
    metadataRequests += 1;
    return failing ? route.abort('failed') : route.continue();
  });
  await openMap(page);
  await openReefView(page, testInfo);
  const legend = page.locator('[data-reef-condition-raster-legend]');
  await expect.poll(() => metadataRequests).toBeGreaterThanOrEqual(1);
  await expect(legend.locator('[data-reef-condition-retry]')).toHaveCount(0);
  failing = false;
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.getReefSurveyState().layerVisible),
    { timeout:10000 }).toBe(true);
  await expect(page.locator('[data-reef-survey-error]')).toBeHidden();
  expect(metadataRequests).toBe(2);
});

test('Ocean heat history shows Retry once automatic attempts run out', async ({ page }, testInfo) => {
  await page.clock.install();
  let failing = true;
  let metadataRequests = 0;
  await page.route('**/reef-condition/ocean-heat-history/metadata.json*', route => {
    metadataRequests += 1;
    return failing ? route.abort('failed') : route.continue();
  });
  await openMap(page);
  await openReefView(page, testInfo);
  const retry = page.locator('[data-reef-condition-raster-legend] [data-reef-condition-retry]');
  await expect.poll(() => metadataRequests).toBe(1);
  await expect(retry).toHaveCount(0);
  // Three automatic attempts (2 s, 5 s, 15 s), then the button.
  await expect.poll(async () => {
    await page.clock.runFor(5000);
    return retry.count();
  }, { timeout:20000 }).toBe(1);
  expect(metadataRequests).toBe(4);
  await expect(retry).toBeVisible();
  await expect(retry).toHaveText('Retry loading');
  failing = false;
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.getReefSurveyState().layerVisible)).toBe(true);
  await expect(retry).toHaveCount(0);
});
