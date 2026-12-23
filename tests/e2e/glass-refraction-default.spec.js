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

// OS "reduce transparency" never removes the blur: every glass surface blurs
// what is behind it, with the preference on or off.
// The backdrop-filters of an element and of its ::before/::after layers (a
// popup paints its glass on one of them).
const blurLayers = (page, selector) => page.evaluate(selector => {
  const element = document.querySelector(selector);
  if (!element) return null;
  return [null, '::before', '::after'].map(pseudo => getComputedStyle(element, pseudo).backdropFilter);
}, selector);
const hasBlur = layers => (layers || []).some(filter => /blur\(/.test(filter));

for (const theme of ['light', 'dark']) {
  test(`with reduced transparency the site popup, sheet, Layers panel and list popup still blur in ${theme} theme`, async ({ page, isMobile }) => {
    const { openMap, emulateTransparency } = require('./support');
    await openMap(page, { theme });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await emulateTransparency(page, 'reduce');
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)).toBe(true);

    // Layers panel: its glass is the panel's ::before layer.
    await expect.poll(async () => hasBlur(await blurLayers(page, '#bioLegend'))).toBe(true);

    // Site popup (a bottom sheet on a phone) over the map.
    await page.evaluate(() => {
      window.__DIVEATLAS_TEST__.addDiveSite(-5.7, 131, 'glass-popup').openPopup();
    });
    const popup = page.locator('.leaflet-popup.dive-site-popup').last();
    await expect(popup).toBeVisible();
    await expect.poll(async () => {
      const layers = [
        ...(await blurLayers(page, '.leaflet-popup.dive-site-popup') || []),
        ...(await blurLayers(page, '.leaflet-popup.dive-site-popup > .leaflet-popup-content-wrapper') || [])
      ];
      return hasBlur(layers);
    }, { message: 'site popup glass layer blurs' }).toBe(true);
    if (isMobile) {
      await expect(page.locator('.leaflet-popup.diveatlas-mobile-sheet.dive-site-popup')).toHaveCount(1);
    }

    // Destination list popup: the "+N" label of a dense view lists its neighbours.
    await page.evaluate(() => window.__DIVEATLAS_TEST__.map.closePopup());
    await page.evaluate(() => window.__DIVEATLAS_TEST__.map.setView([20.5, -78], 5, { animate: false }));
    const more = page.locator('.destination-map-label__more').first();
    await expect(more).toBeVisible({ timeout: 20_000 });
    const box = await more.boundingBox();
    if (isMobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.destination-popup-container .destination-popup-row').first()).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => {
      const layers = [
        ...(await blurLayers(page, '.destination-popup-container') || []),
        ...(await blurLayers(page, '.destination-popup-container > .leaflet-popup-content-wrapper') || [])
      ];
      return hasBlur(layers);
    }, { message: 'destination list popup glass layer blurs' }).toBe(true);
  });
}

// Pixel proof: a computed backdrop-filter is not enough, the map markers behind
// the glass must actually be smeared away. A real dive-site marker is placed
// under each surface; the strongest pixel change the marker makes there
// (screenshot with the marker, minus one without it) must be at least 80%
// lower than the change the same marker makes on bare map.
// Chromium's headless shell ignores backdrop blur when the device scale
// factor is not 1 (also true of a plain div with backdrop-filter), so these
// tests pin it to 1; Edge/Chrome at 2x blur correctly.
test.describe('markers are blurred away behind the glass', () => {
  test.use({ deviceScaleFactor: 1 });

  async function markerContrast(page, point, id) {
    const clip = { x: Math.round(point.x - 30), y: Math.round(point.y - 30), width: 60, height: 60 };
    await page.evaluate(([x, y, id]) => {
      const api = window.__DIVEATLAS_TEST__;
      const box = document.getElementById('map').getBoundingClientRect();
      const latlng = api.map.containerPointToLatLng([x - box.left, y - box.top]);
      window.__glassPixelMarker = api.addDiveSite(latlng.lat, latlng.lng, id);
    }, [point.x, point.y, id]);
    await page.waitForTimeout(600);
    const withMarker = await page.screenshot({ clip });
    await page.evaluate(() => window.__glassPixelMarker.remove());
    await page.waitForTimeout(600);
    const without = await page.screenshot({ clip });
    return page.evaluate(async ([a, b]) => {
      const load = async data => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [first, second] = [await load(a), await load(b)];
      let max = 0;
      for (let i = 0; i < first.length; i += 4) {
        max = Math.max(max, Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]));
      }
      return max;
    }, [withMarker.toString('base64'), without.toString('base64')]);
  }

  const centre = async (page, selector, fy = 0.6) => {
    const box = await page.locator(selector).first().boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height * fy };
  };

  for (const theme of ['light', 'dark']) {
    for (const reduce of ['reduce', 'no-preference']) {
      test(`${theme} theme, reduce transparency ${reduce}`, async ({ page, isMobile }) => {
        test.setTimeout(120_000);
        const { openMap, emulateTransparency } = require('./support');
        await openMap(page, { theme });
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
        await emulateTransparency(page, reduce);
        await page.waitForTimeout(500);

        // Bare map: how strongly the marker shows with nothing over it.
        const bare = await markerContrast(page, { x: page.viewportSize().width / 2, y: page.viewportSize().height * 0.4 }, 'pixel-bare');
        expect(bare).toBeGreaterThan(100);
        const expectGone = async (name, point) => {
          const under = await markerContrast(page, point, `pixel-${name}`);
          expect(under, `${name}: marker under glass (${under}) vs bare map (${bare})`).toBeLessThanOrEqual(bare * 0.2);
        };

        await expectGone('layers-panel', await centre(page, '#bioLegend'));

        await page.evaluate(() => window.__DIVEATLAS_TEST__.addDiveSite(-5.7, 131, 'glass-pixel-popup').openPopup());
        const popup = isMobile ? '.leaflet-popup.diveatlas-mobile-sheet.dive-site-popup' : '.leaflet-popup.dive-site-popup .leaflet-popup-content-wrapper';
        await expect(page.locator(popup).last()).toBeVisible();
        await page.waitForTimeout(1500);
        await expectGone('site-popup', await centre(page, popup));

        // The destination list popup (the "+N" label card).
        await page.evaluate(() => window.__DIVEATLAS_TEST__.map.closePopup());
        await page.evaluate(() => window.__DIVEATLAS_TEST__.map.setView([20.5, -78], 5, { animate: false }));
        const more = page.locator('.destination-map-label__more').first();
        await expect(more).toBeVisible({ timeout: 20_000 });
        const box = await more.boundingBox();
        if (isMobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        const list = isMobile ? '.leaflet-popup.destination-popup-container' : '.destination-popup-container .leaflet-popup-content-wrapper';
        await expect(page.locator(`${list} .destination-popup-row, .destination-popup-container .destination-popup-row`).first()).toBeVisible({ timeout: 10_000 });
        await page.waitForTimeout(1500);
        await expectGone('destination-list-popup', await centre(page, list));
      });
    }
  }
});
