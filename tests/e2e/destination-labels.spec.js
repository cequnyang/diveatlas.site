const { test, expect } = require('@playwright/test');

// Destination name labels on the map (js/destination-labels.js) between zoom 5 and 10.
const RED_SEA = '/regions/egypt/red-sea/';

async function openMap(page, query = '') {
  // IP geolocation would move the first view to zoom 7; keep the world view.
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto(`/?__diveatlas_test=1${query}`);
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
}
const setView = (page, lat, lng, zoom) =>
  page.evaluate(([lat, lng, zoom]) => window.__DIVEATLAS_TEST__.map.setView([lat, lng], zoom, { animate:false }), [lat, lng, zoom]);
const labels = page => page.locator('.destination-map-label a');
// The destination's popup: the dive-site popup's container (a bottom sheet on phones).
const card = page => page.locator('.leaflet-popup.destination-popup-container');
// Its guide button (one destination) or its first row's guide link (a list).
const guideButton = (page, href) => card(page).locator(`.destination-popup-open[href="${href}"], .destination-popup-row__guide[href="${href}"]`).first();
const sitePopups = page => page.locator('.leaflet-popup:not(.destination-popup-container)');
const outline = page => page.locator('.destination-area-outline');
// Wait for the popup (on phones, a sheet that slides in) to stop moving.
async function cardSettled(page) {
  let last = '';
  await expect.poll(async () => {
    const box = JSON.stringify(await card(page).boundingBox());
    const same = box === last;
    last = box;
    return same;
  }, { intervals:[250] }).toBe(true);
}
// A point on open map: no marker, label, control or panel under it.
const emptyMapPoint = page => page.evaluate(() => {
  const map = document.getElementById('map') || document.querySelector('.leaflet-container');
  const box = map.getBoundingClientRect();
  for (let y = box.bottom - 120; y > box.top + 160; y -= 23) {
    for (let x = box.left + 40; x < box.right - 60; x += 31) {
      const element = document.elementFromPoint(x, y);
      // The basemap (a MapLibre layer, or tiles) or the bare map container.
      if (element && (element === map || element.closest('.diveatlas-basemap-layer, .leaflet-tile-pane'))) return { x, y };
    }
  }
  return null;
});

test('labels and the destination index load only once the map reaches zoom 5', async ({ page }) => {
  const requests = [];
  page.on('request', request => { if (/destination-(index|labels)/.test(request.url())) requests.push(request.url()); });
  await openMap(page);
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom())).toBeLessThan(5);
  expect(requests).toHaveLength(0);
  await expect(labels(page)).toHaveCount(0);
  await setView(page, 26.5, 34.5, 6);
  await expect(labels(page).first()).toBeVisible({ timeout:15_000 });
  expect(requests.some(url => url.includes('destination-index.json'))).toBe(true);
});

test('labels name destinations at zoom 6, stay clear of markers and each other, and hide outside zoom 5-9', async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  await expect(redSea.locator('.destination-map-label__name')).toHaveText('Red Sea');
  // Name only: no second line, and smaller than a cluster marker.
  await expect(redSea.locator('.destination-map-label__meta')).toHaveCount(0);
  expect((await redSea.boundingBox()).height).toBeLessThanOrEqual(18);
  await expect(redSea).toHaveAttribute('data-ui-action', 'destination_from_label');
  // Give the dive markers time to settle, then check the placement.
  await page.waitForTimeout(1500);
  const overlaps = await page.evaluate(() => {
    const boxes = selector => [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(box => box.width && box.height);
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const labelBoxes = boxes('.destination-map-label a');
    const markerBoxes = boxes('.leaflet-diveSite-pane .leaflet-marker-icon, .leaflet-diveSite-pane .leaflet-interactive');
    let count = 0;
    labelBoxes.forEach((label, index) => {
      count += markerBoxes.filter(marker => hit(label, marker)).length;
      count += labelBoxes.slice(index + 1).filter(other => hit(label, other)).length;
    });
    return { count, labels:labelBoxes.length };
  });
  expect(overlaps.labels).toBeGreaterThan(1);
  expect(overlaps.count).toBe(0);
  await setView(page, 26.5, 34.5, 4);
  await expect(labels(page)).toHaveCount(0);
  await setView(page, 26.5, 34.5, 10);
  await page.waitForTimeout(800);
  await expect(labels(page)).toHaveCount(0);
});

test('a label opens its destination guide (on touch, with a second tap)', async ({ page, isMobile }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  if (isMobile) {
    await redSea.tap();
    await expect(card(page)).toBeVisible();
    await redSea.tap();
  } else {
    await redSea.click();
  }
  await expect(page).toHaveURL(new RegExp(`${RED_SEA.replace(/\//g, '\\/')}$`));
});

test('hovering or focusing a label outlines its area and shows a preview card', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  await redSea.hover();
  await expect(outline(page)).toHaveCount(1);
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText('Red Sea');
  await expect(card(page)).toContainText('Egypt');
  await expect(card(page)).toHaveClass(/dive-site-popup/);
  await expect(guideButton(page, RED_SEA)).toBeVisible();
  // The card is hoverable: moving onto it keeps it open.
  await card(page).hover();
  await page.waitForTimeout(500);
  await expect(card(page)).toBeVisible();
  // Leaving both hides them after a short delay.
  await page.mouse.move(700, 790);
  await expect(card(page)).toBeHidden();
  await expect(outline(page)).toHaveCount(0);
  // Keyboard focus shows the same preview, and Esc closes it.
  await redSea.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(card(page)).toBeVisible();
  await expect(outline(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(card(page)).toBeHidden();
  await expect(outline(page)).toHaveCount(0);
});

test('a first tap previews without navigating; a map tap dismisses; the card button opens the guide', { tag:'@mobile-only' }, async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  await redSea.tap();
  await expect(card(page)).toBeVisible();
  await expect(outline(page)).toHaveCount(1);
  await expect(sitePopups(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  // A tap on open map dismisses it.
  await cardSettled(page);
  const empty = await emptyMapPoint(page);
  await page.touchscreen.tap(empty.x, empty.y);
  await expect(card(page)).toBeHidden();
  await expect(outline(page)).toHaveCount(0);
  await redSea.tap();
  await expect(card(page)).toBeVisible();
  await guideButton(page, RED_SEA).tap();
  await expect(page).toHaveURL(new RegExp(`${RED_SEA.replace(/\//g, '\\/')}$`));
});

test('site markers and clusters still take taps while a preview is open', async ({ page, isMobile }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  const redSea = page.locator(`.destination-map-label a[href="${RED_SEA}"]`);
  await expect(redSea).toBeVisible({ timeout:20_000 });
  // Markers are redrawn as site data arrives: wait until they stay put for a second.
  const markerLayout = () => page.evaluate(() => [...document.querySelectorAll('.leaflet-diveSite-pane .leaflet-marker-icon')]
    .map(element => { const box = element.getBoundingClientRect(); return `${element.textContent}@${Math.round(box.left)},${Math.round(box.top)}`; }).join('|'));
  let layout = '';
  await expect.poll(async () => {
    const now = await markerLayout();
    const same = now && now === layout;
    layout = now;
    return same;
  }, { intervals:[1000], timeout:20_000 }).toBe(true);
  if (isMobile) await redSea.tap();
  else await redSea.focus().then(() => page.keyboard.press('Shift+Tab')).then(() => page.keyboard.press('Tab'));
  await expect(card(page)).toBeVisible();
  // A marker the card does not cover, then a real tap on it (Playwright checks the marker itself takes it).
  const index = await page.evaluate(() => {
    const card = document.querySelector('.leaflet-popup.destination-popup-container').getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return [...document.querySelectorAll('.leaflet-diveSite-pane .leaflet-marker-icon')].findIndex(element => {
      const box = element.getBoundingClientRect();
      return box.width && !hit(box, card) && box.top > 80 && box.bottom < innerHeight - 40 && box.left > 0 && box.right < innerWidth;
    });
  });
  expect(index).toBeGreaterThanOrEqual(0);
  const marker = page.locator('.leaflet-diveSite-pane .leaflet-marker-icon').nth(index);
  const zoom = await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom());
  if (isMobile) await marker.tap();
  else await marker.click();
  await expect(card(page)).toBeHidden();
  await expect.poll(async () => page.evaluate(start => window.__DIVEATLAS_TEST__.map.getZoom() !== start
    || Boolean(document.querySelector('.leaflet-popup:not(.destination-popup-container)')), zoom)).toBe(true);
});

test('labels follow the dive-site layer toggle', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, '&lat=26.5&lng=34.5&z=6');
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const toggle = page.locator('#diveLayerToggle');
  await toggle.uncheck({ force:true });
  await expect(labels(page)).toHaveCount(0);
  await toggle.check({ force:true });
  await expect(labels(page).first()).toBeVisible({ timeout:5_000 });
});

test('in a dense view a label gathers its neighbours as "+N" and lists them', async ({ page, isMobile }) => {
  await openMap(page, '&lat=20.5&lng=-78&z=5');
  const more = page.locator('.destination-map-label__more');
  await expect(more.first()).toBeVisible({ timeout:20_000 });
  // At most 6 labels on a phone, 12 on a wider screen.
  expect(await labels(page).count()).toBeLessThanOrEqual(isMobile ? 6 : 12);
  // Labels are laid out again as site markers arrive: wait until they stay put.
  const layout = () => page.evaluate(() => [...document.querySelectorAll('.destination-map-label a')].map(a => { const b = a.getBoundingClientRect(); return `${a.textContent}@${Math.round(b.left)},${Math.round(b.top)}`; }).join('|'));
  let last = '';
  await expect.poll(async () => { const now = await layout(); const same = now === last; last = now; return same; }, { intervals:[1000], timeout:30_000 }).toBe(true);
  // The first "+N" label that nothing (the header, a panel) covers.
  const target = await page.evaluate(() => {
    for (const [index, a] of [...document.querySelectorAll('.destination-map-label a')].entries()) {
      if (!a.querySelector('.destination-map-label__more')) continue;
      const box = a.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y)?.closest('a') === a) return { index, x, y };
    }
    return null;
  });
  expect(target).not.toBeNull();
  const label = labels(page).nth(target.index);
  const extra = Number((await label.locator('.destination-map-label__more').textContent()).replace(/\D/g, ''));
  expect(extra).toBeGreaterThan(0);
  const href = await label.getAttribute('href');
  if (isMobile) await page.touchscreen.tap(target.x, target.y);
  else await page.mouse.move(target.x, target.y);
  const rows = card(page).locator('.destination-popup-row');
  await expect(rows).toHaveCount(extra + 1);
  await cardSettled(page);
  // The label's own destination comes first and is outlined.
  await expect(rows.first().locator('.destination-popup-row__main')).toHaveAttribute('href', href);
  await expect(rows.first()).toHaveClass(/is-selected/);
  await expect(outline(page)).toHaveCount(1);
  // Pointing at (or first tapping) another row outlines that one instead, without navigating.
  if (isMobile) await rows.nth(1).locator('.destination-popup-row__main').tap();
  else await rows.nth(1).hover();
  await expect(rows.nth(1)).toHaveClass(/is-selected/);
  await expect(rows.first()).not.toHaveClass(/is-selected/);
  await expect(outline(page)).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe('/');
  // The row's guide link opens that destination's guide.
  const guideHref = await rows.nth(1).locator('.destination-popup-row__guide').getAttribute('href');
  if (isMobile) await rows.nth(1).locator('.destination-popup-row__guide').tap();
  else await rows.nth(1).locator('.destination-popup-row__guide').click();
  await expect(page).toHaveURL(new RegExp(`${guideHref.replace(/\//g, '\\/')}$`));
});
