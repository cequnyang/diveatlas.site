const { test, expect } = require('@playwright/test');

// The plain frosted glass is the default. js/liquid-glass-refraction.js is a
// developer comparison and is requested only with ?refract=on.
async function refractionRequests(page, url) {
  const requests = [];
  page.on('request', request => {
    if (request.url().includes('liquid-glass-refraction.js')) requests.push(request.url());
  });
  await page.goto(url);
  await page.waitForLoadState('load');
  // The script starts when the page is idle, within 4 s of load.
  await page.waitForTimeout(5000);
  return requests;
}

test('the glass refraction script is not requested by default', async ({ page }) => {
  expect(await refractionRequests(page, '/?__diveatlas_test=1')).toEqual([]);
  expect(await page.evaluate(() => document.querySelectorAll('[data-lg-refract]').length)).toBe(0);
});

test('?refract=off stays a no-op', async ({ page }) => {
  expect(await refractionRequests(page, '/?__diveatlas_test=1&refract=off')).toEqual([]);
});

test('?refract=on loads the glass refraction script', async ({ page }) => {
  const requests = await refractionRequests(page, '/?__diveatlas_test=1&refract=on&refract=noprism');
  expect(requests).toHaveLength(1);
});

// OS "reduce transparency": glass surfaces turn nearly opaque and lose the blur.
for (const theme of ['light', 'dark']) {
  test(`reduced transparency makes the Layers glass nearly opaque in ${theme} theme`, async ({ page }) => {
    const { openMap, emulateTransparency } = require('./support');
    await openMap(page, { theme });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    const material = () => page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('#bioLegend'), '::before');
      const alpha = /\/\s*([\d.]+)\s*\)/.exec(style.backgroundColor);
      return { filter: style.backdropFilter, alpha: alpha ? Number(alpha[1]) : 1 };
    });
    await emulateTransparency(page, 'no-preference');
    const normal = await material();
    expect(normal.filter).toContain('blur');
    expect(normal.alpha).toBeLessThan(0.8);
    await emulateTransparency(page, 'reduce');
    await expect.poll(async () => (await material()).filter).toBe('none');
    expect((await material()).alpha).toBeGreaterThanOrEqual(0.95);
  });
}
