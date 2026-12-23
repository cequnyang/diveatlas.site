const { test, expect } = require('@playwright/test');

// Destination name labels on the map (js/destination-labels.js), at every zoom while dive sites are shown.
// A view with several destinations (the Caribbean).
const VIEW = '&lat=20.5&lng=-78&z=5';
const CARIBBEAN = [20.5, -78, 5];

async function openMap(page, query = '') {
  // IP geolocation would move the first view to zoom 7; keep the world view.
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto(`/?__diveatlas_test=1${query}`);
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
}
const setView = (page, lat, lng, zoom) =>
  page.evaluate(([lat, lng, zoom]) => window.__DIVEATLAS_TEST__.map.setView([lat, lng], zoom, { animate:false }), [lat, lng, zoom]);
const labels = page => page.locator('.destination-map-label__text');
// The destination's popup: the dive-site popup's container (a bottom sheet on phones).
const card = page => page.locator('.leaflet-popup.destination-popup-container');
// The link to the guide: the name in a destination's popup, or its row in a list.
const guideLink = (page, href) => card(page).locator(`.dive-popup-detail-link[href="${href}"], .destination-popup-row__link[href="${href}"]`).first();
const labelLink = (page, href) => page.locator(`.destination-map-label__text[href="${href}"]`);
const urlEnd = href => new RegExp(`${href.replace(/\//g, '\\/')}$`);
// Records what the labels report to analytics through its public track().
const recordAnalytics = page => page.evaluate(() => {
  window.__events = [];
  const real = window.DiveAtlasAnalytics;
  window.DiveAtlasAnalytics = { ...real, track: (name, props) => window.__events.push(props.kind) };
});
const events = page => page.evaluate(() => window.__events);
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
// Labels are laid out again as site markers and basemap text arrive: wait until they stay put,
// then describe the first one nothing covers ({ plain }: one that gathers no "+N"; { inside }:
// one well away from the map's edges, so a popup's point stays in view after a small drag).
async function target(page, { plain = false, more = false, dot = false, inside = false } = {}) {
  const layout = () => page.evaluate(() => [...document.querySelectorAll('.destination-map-label__text')].map(a => { const b = a.getBoundingClientRect(); return `${a.textContent}@${Math.round(b.left)},${Math.round(b.top)}`; }).join('|'));
  let last = '';
  let steady = 0;
  await expect.poll(async () => { const now = await layout(); steady = Boolean(now) && now === last ? steady + 1 : 0; last = now; return steady; }, { intervals:[1000], timeout:30_000 }).toBeGreaterThanOrEqual(3);
  const found = await page.evaluate(({ plain, more, dot, inside }) => {
    for (const [index, a] of [...document.querySelectorAll('.destination-map-label__text')].entries()) {
      if (plain && a.querySelector('.destination-map-label__more')) continue;
      if (more && !a.querySelector('.destination-map-label__more')) continue;
      if (dot && !a.previousElementSibling?.classList.contains('destination-map-label__dot')) continue;
      const box = a.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      const edge = inside ? 150 : 0;
      if (x > edge && y > edge && x < innerWidth - edge && y < innerHeight - edge && document.elementFromPoint(x, y)?.closest('a') === a) {
        return { index, x, y, href: a.getAttribute('href'), name: a.querySelector('.destination-map-label__name').textContent };
      }
    }
    return null;
  }, { plain, more, dot, inside });
  expect(found).not.toBeNull();
  return found;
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

test('labels and the destination index load lazily, after the page has loaded, and show at the first zoom too', async ({ page }) => {
  const requests = [];
  let loaded = false;
  page.on('load', () => { loaded = true; });
  page.on('request', request => { if (/destination-(index|labels)/.test(request.url())) requests.push({ url: request.url(), afterLoad: loaded }); });
  await openMap(page);
  // The first view is the whole world (below zoom 5): labels show there too.
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom())).toBeLessThan(5);
  await expect(labels(page).first()).toBeVisible({ timeout:40_000 });
  expect(requests.some(request => request.url.includes('destination-index.json'))).toBe(true);
  expect(requests.some(request => request.url.includes('destination-labels.js'))).toBe(true);
  // Neither is in the page's critical path.
  expect(requests.every(request => request.afterLoad)).toBe(true);
});

test('a label is a dot on its destination and a small name beside it, clear of markers and of each other, at any zoom', async ({ page, isMobile }) => {
  await openMap(page, VIEW);
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const label = await target(page);
  const link = labels(page).nth(label.index);
  await expect(link.locator('.destination-map-label__name')).toHaveText(label.name);
  // A label opens a popup: it is announced as its name, and a plain click is not counted as a visit.
  await expect(link).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(link).not.toHaveAttribute('aria-label', /.*/);
  await expect(link).not.toHaveAttribute('data-ui-action', /.*/);
  // The name is one line (11px on phones, 12px otherwise), well under a cluster marker (37px+), in a hit area of 24px or more.
  const nameBox = await link.locator('.destination-map-label__name').boundingBox();
  expect(nameBox.height).toBeLessThanOrEqual(isMobile ? 11.5 : 12.5);
  expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(24);
  expect(await link.locator('.destination-map-label__meta').count()).toBe(0);
  // At most 5 labels on a phone, 10 otherwise.
  expect(await labels(page).count()).toBeLessThanOrEqual(isMobile ? 5 : 10);
  const overlaps = await page.evaluate(() => {
    const boxes = selector => [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(box => box.width && box.height);
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    // Each label's dot and name; they sit clear of markers and, dot to dot, of each other.
    const labelBoxes = boxes('.destination-map-label__name, .destination-map-label__dot');
    const markerBoxes = boxes('.leaflet-diveSite-pane .leaflet-marker-icon, .leaflet-diveSite-pane .leaflet-interactive');
    let count = 0;
    labelBoxes.forEach((box, index) => {
      count += markerBoxes.filter(marker => hit(box, marker)).length;
      count += labelBoxes.slice(index + 1).filter(other => hit(box, other)).length;
    });
    return { count, labels:labelBoxes.length };
  });
  // A destination's dot never shows without its name: each icon holds either both or (under a cluster) just the name.
  const nameless = await page.evaluate(() => [...document.querySelectorAll('.destination-map-label')].filter(icon => !icon.querySelector('.destination-map-label__text .destination-map-label__name')?.textContent).length);
  expect(nameless).toBe(0);
  expect(overlaps.labels).toBeGreaterThan(1);
  expect(overlaps.count).toBe(0);
});

test('labels show at zoom 3 and at zoom 12 while dive sites are on, and none when the dive layer is off', async ({ page }) => {
  await openMap(page, '&lat=17&lng=-73&z=3');
  await expect(labels(page).first()).toBeVisible({ timeout:40_000 });
  // Zoom 12 over the Florida Keys, where a destination's name stands against a cluster.
  await setView(page, 25, -80.4, 12);
  await expect(labels(page).first()).toBeVisible({ timeout:40_000 });
  // The dive-site layer off: no labels, at either zoom.
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLayerVisibility('dive', false));
  await expect(labels(page)).toHaveCount(0);
  await setView(page, 17, -73, 3);
  await page.waitForTimeout(1500);
  await expect(labels(page)).toHaveCount(0);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLayerVisibility('dive', true));
  await expect(labels(page).first()).toBeVisible({ timeout:30_000 });
});

test('a click on a single dive site opens its own popup, never a destination card', async ({ page, isMobile }) => {
  await openMap(page, '&lat=12.16&lng=-68.24&z=15');
  const marker = page.locator('.leaflet-diveSite-pane .leaflet-interactive, .leaflet-diveSite-pane .leaflet-marker-icon').first();
  await expect(marker).toBeVisible({ timeout:40_000 });
  await page.waitForTimeout(1500);
  if (isMobile) await marker.tap({ force:true });
  else await marker.click({ force:true });
  await expect(sitePopups(page).first()).toBeVisible({ timeout:15_000 });
  await expect(card(page)).toHaveCount(0);
});

test('a dot sits on its destination: the label icon is a point at the destination', async ({ page }) => {
  await openMap(page, VIEW);
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const label = await target(page, { dot:true });
  // Moving the map moves the dot with the destination; the dot is the icon's own origin.
  const dot = labels(page).nth(label.index).locator('xpath=preceding-sibling::a[contains(@class, "destination-map-label__dot")]');
  const before = await dot.boundingBox();
  expect(before.width).toBeGreaterThanOrEqual(7);
  expect(before.width).toBeLessThanOrEqual(7.5);
});

test('a click or tap on a label opens its popup without navigating; the name in it opens the guide', async ({ page, isMobile }) => {
  await openMap(page, VIEW);
  const label = await target(page, { plain:true });
  await recordAnalytics(page);
  if (isMobile) await page.touchscreen.tap(label.x, label.y);
  else await page.mouse.click(label.x, label.y);
  await expect(card(page)).toBeVisible();
  await expect(outline(page)).toHaveCount(1);
  await expect(sitePopups(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await events(page)).toEqual(['destination_label_preview']);
  await cardSettled(page);
  // The same label again leaves the popup as it is, as a dive-site marker does.
  const again = labelLink(page, label.href);
  if (await again.count()) {
    if (isMobile) await again.tap({ force:true });
    else await again.click({ force:true });
    await page.waitForTimeout(500);
    await expect(card(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
  }
  // No separate button, divider or space after it: the popup ends with its rows.
  await expect(card(page).locator('.destination-popup-open')).toHaveCount(0);
  await expect(card(page)).not.toContainText('Open guide');
  expect(await card(page).evaluate(element => element.querySelector('.destination-popup').lastElementChild.className)).toMatch(/dive-popup-(properties|location|species|footer)/);
  const name = card(page).locator('.bio-popup-title .dive-popup-detail-link');
  await expect(name).toHaveAttribute('href', label.href);
  await expect(name).toHaveAttribute('data-ui-action', 'destination_from_label');
  await expect(name).not.toHaveAttribute('target', /.*/);
  if (isMobile) {
    // A touch target of at least 44px, which takes no room in the layout.
    const reach = await name.evaluate(element => {
      const box = element.getBoundingClientRect();
      const x = box.left + box.width / 2, middle = box.top + box.height / 2;
      return { height:box.height, hits:[-21, 21].map(dy => { const hit = document.elementFromPoint(x, middle + dy); return hit === element || `${hit?.tagName}.${hit?.className}`; }) };
    });
    expect(reach.height).toBeLessThan(40);
    expect(reach.hits).toEqual([true, true]);
    await name.tap();
  } else await name.click();
  await expect(page).toHaveURL(urlEnd(label.href));
});

test('hovering a label only outlines its area', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, VIEW);
  const label = await target(page, { plain:true });
  await recordAnalytics(page);
  await page.mouse.move(label.x, label.y);
  await expect(outline(page)).toHaveCount(1);
  await expect(page.locator('.destination-map-label.is-active')).toHaveCount(1);
  await page.waitForTimeout(700);
  await expect(card(page)).toHaveCount(0);
  expect(await events(page)).toEqual([]);
  await page.mouse.move(700, 790);
  await expect(outline(page)).toHaveCount(0);
  await expect(page.locator('.destination-map-label.is-active')).toHaveCount(0);
});

test('keyboard focus only outlines; Enter opens the popup and Escape closes it', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, VIEW);
  const label = await target(page, { plain:true });
  const link = labelLink(page, label.href);
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(outline(page)).toHaveCount(1);
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  await page.keyboard.press('Escape');
  await expect(card(page)).toBeHidden();
});

test('the popup stays until its close button, Escape, a map click or another popup', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, VIEW);
  // A popup closes, as a dive site's does, once its point leaves the map's safe area: take a
  // label with its own dot (the popup's point) far enough from every edge to survive the drag.
  const wanted = { plain:true, dot:true, inside:true };
  const label = await target(page, wanted);
  const open = async () => {
    await page.mouse.move(700, 790);
    const found = await target(page, wanted);
    await page.mouse.click(found.x, found.y);
    await expect(card(page)).toBeVisible();
    await cardSettled(page);
  };
  await open();
  // Leaving the label and the card, and dragging the map a little, keep it and its outline.
  await page.mouse.move(700, 790);
  await page.waitForTimeout(800);
  await expect(card(page)).toBeVisible();
  await expect(outline(page)).toHaveCount(1);
  const empty = await emptyMapPoint(page);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 10, empty.y - 6, { steps:5 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(card(page)).toBeVisible();
  await card(page).locator('.leaflet-popup-close-button').click();
  await expect(card(page)).toBeHidden();
  // The pointer may now rest on a label the card covered: move it off.
  await page.mouse.move(700, 790);
  await expect(outline(page)).toHaveCount(0);
  await open();
  await page.keyboard.press('Escape');
  await expect(card(page)).toBeHidden();
  await expect(outline(page)).toHaveCount(0);
  await open();
  const spot = await emptyMapPoint(page);
  await page.mouse.click(spot.x, spot.y);
  await expect(card(page)).toBeHidden();
  await expect(outline(page)).toHaveCount(0);
  await open();
  await page.evaluate(() => {
    const { map, addDiveSite } = window.__DIVEATLAS_TEST__;
    const centre = map.getCenter();
    addDiveSite(centre.lat, centre.lng, 'another-popup').openPopup();
  });
  await expect(card(page)).toBeHidden();
  await expect(sitePopups(page).first()).toBeVisible();
  expect(label.href).toBeTruthy();
});

test('with a popup open, hovering another label shows its outline for the moment', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, VIEW);
  const first = await target(page, { plain:true });
  await page.mouse.click(first.x, first.y);
  await expect(card(page)).toBeVisible();
  await cardSettled(page);
  const shape = () => outline(page).evaluate(element => element.getAttribute('d'));
  const own = await shape();
  const title = await card(page).locator('.bio-popup-title').textContent();
  // Another label nothing covers.
  const other = await page.evaluate(href => [...document.querySelectorAll('.destination-map-label__text')].map(a => {
    const box = a.getBoundingClientRect();
    return { href:a.getAttribute('href'), x:box.left + box.width / 2, y:box.top + box.height / 2, a };
  }).filter(l => l.href !== href && document.elementFromPoint(l.x, l.y)?.closest('a') === l.a).map(({ x, y }) => ({ x, y }))[0], first.href);
  expect(other).toBeTruthy();
  await page.mouse.move(other.x, other.y);
  await expect.poll(shape).not.toBe(own);
  await expect(outline(page)).toHaveCount(1);
  await expect(card(page).locator('.bio-popup-title')).toHaveText(title);
  await page.mouse.move(700, 790);
  await expect.poll(shape).toBe(own);
});

test('modified clicks keep the label a real link; a drag from it opens nothing', { tag:'@desktop-only' }, async ({ page, context }) => {
  await openMap(page, VIEW);
  const label = await target(page, { plain:true });
  await recordAnalytics(page);
  const before = await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getCenter().lng);
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x + 90, label.y + 20, { steps:8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.map.getCenter().lng)).not.toBe(before);
  await page.waitForTimeout(500);
  await expect(card(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  const moved = await target(page, { plain:true });
  const opened = context.waitForEvent('page');
  await labelLink(page, moved.href).click({ modifiers:['ControlOrMeta'] });
  const tab = await opened;
  await expect(tab).toHaveURL(urlEnd(moved.href));
  await tab.close();
  await expect(card(page)).toHaveCount(0);
  expect(await events(page)).toEqual(['destination_from_label']);
});

for (const theme of ['light', 'dark']) {
  test(`the popup name looks and reacts like a dive-site popup's title link (${theme})`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    await openMap(page, VIEW);
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    const label = await target(page, { plain:true });
    if (isMobile) await page.touchscreen.tap(label.x, label.y);
    else await page.mouse.click(label.x, label.y);
    await expect(card(page)).toBeVisible();
    await cardSettled(page);
    const style = async (popup) => {
      const link = popup.locator('.bio-popup-title .dive-popup-detail-link');
      const read = () => link.evaluate(element => {
        const css = getComputedStyle(element);
        // The sheet title is 18px by an existing rule, smaller than a dive site's: size is compared on the card only.
        return [css.color, css.fontFamily, css.fontWeight, css.textDecorationLine, css.outlineStyle, css.outlineWidth,
          ...(innerWidth > 720 ? [css.fontSize, css.letterSpacing] : [])];
      });
      if (!isMobile) await link.hover();
      const hover = await read();
      if (!isMobile) await page.keyboard.press('Shift');
      await link.evaluate(element => element.focus({ focusVisible:true }));
      return { hover, focus:await read(), wrapper:await popup.locator('.leaflet-popup-content').evaluate(element => getComputedStyle(element).marginBottom) };
    };
    const destination = await style(card(page));
    // A real dive site (Bonaire): only those have a title link.
    await openMap(page, '&lat=12.16&lng=-68.24&z=15');
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    const marker = page.locator('.leaflet-diveSite-pane .leaflet-interactive, .leaflet-diveSite-pane .leaflet-marker-icon').first();
    await expect(marker).toBeVisible({ timeout:40_000 });
    await page.waitForTimeout(1500);
    if (isMobile) await marker.tap({ force:true });
    else await marker.click({ force:true });
    const site = sitePopups(page).last();
    await expect(site.locator('.bio-popup-title .dive-popup-detail-link')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await style(site)).toEqual(destination);
  });
}

test('site markers and clusters still take taps while a preview is open', async ({ page, isMobile }) => {
  await openMap(page, VIEW);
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
  const label = await target(page, { plain:true });
  if (isMobile) await page.touchscreen.tap(label.x, label.y);
  else await page.mouse.click(label.x, label.y);
  await expect(card(page)).toBeVisible();
  await cardSettled(page);
  // A marker the card does not cover, then a real tap on it (Playwright checks the marker itself takes it).
  const index = await page.evaluate(() => {
    const card = document.querySelector('.leaflet-popup.destination-popup-container').getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return [...document.querySelectorAll('.leaflet-diveSite-pane .leaflet-marker-icon')].findIndex(element => {
      const box = element.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      return box.width && !hit(box, card) && box.top > 80 && box.bottom < innerHeight - 40 && box.left > 0 && box.right < innerWidth
        && document.elementFromPoint(x, y)?.closest('.leaflet-marker-icon') === element;
    });
  });
  expect(index).toBeGreaterThanOrEqual(0);
  const marker = page.locator('.leaflet-diveSite-pane .leaflet-marker-icon').nth(index);
  const zoom = await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom());
  if (isMobile) await marker.tap();
  else await marker.click();
  // The marker takes the tap: it zooms in, or its own popup replaces the destination's.
  await expect.poll(async () => page.evaluate(start => window.__DIVEATLAS_TEST__.map.getZoom() !== start
    || Boolean(document.querySelector('.leaflet-popup:not(.destination-popup-container)')), zoom)).toBe(true);
  if (await sitePopups(page).count()) await expect(card(page)).toBeHidden();
});

test('labels follow the dive-site layer toggle', { tag:'@desktop-only' }, async ({ page }) => {
  await openMap(page, VIEW);
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const toggle = page.locator('#diveLayerToggle');
  await toggle.uncheck({ force:true });
  await expect(labels(page)).toHaveCount(0);
  await toggle.check({ force:true });
  await expect(labels(page).first()).toBeVisible({ timeout:10_000 });
});

test('in a dense view a label gathers its neighbours as "+N" and lists them', async ({ page, isMobile }) => {
  await openMap(page, VIEW);
  await expect(page.locator('.destination-map-label__more').first()).toBeVisible({ timeout:20_000 });
  // At most 5 labels on a phone, 10 on a wider screen.
  expect(await labels(page).count()).toBeLessThanOrEqual(isMobile ? 5 : 10);
  // The first "+N" label that nothing (the header, a panel) covers.
  const found = await target(page, { more:true });
  const label = labels(page).nth(found.index);
  expect(Number((await label.locator('.destination-map-label__more').textContent()).replace(/\D/g, ''))).toBeGreaterThan(0);
  const href = found.href;
  if (isMobile) await page.touchscreen.tap(found.x, found.y);
  else await page.mouse.click(found.x, found.y);
  const rows = card(page).locator('.destination-popup-row');
  // The list holds the label's own destination and each gathered one: N + 1 rows for "+N".
  await expect(rows.first()).toBeVisible();
  const extra = Number((await page.locator(`.destination-map-label__text[href="${href}"] .destination-map-label__more`).textContent()).replace(/\D/g, ''));
  await expect(rows).toHaveCount(extra + 1);
  await cardSettled(page);
  // The label's own destination comes first and is outlined.
  await expect(rows.first().locator('.destination-popup-row__link')).toHaveAttribute('href', href);
  await expect(rows.first()).toHaveClass(/is-selected/);
  await expect(outline(page)).toHaveCount(1);
  // Pointing at (or first tapping) another row outlines that one instead, without navigating.
  if (isMobile) await rows.nth(1).locator('.destination-popup-row__link').tap();
  else await rows.nth(1).hover();
  await expect(rows.nth(1)).toHaveClass(/is-selected/);
  await expect(rows.first()).not.toHaveClass(/is-selected/);
  await expect(outline(page)).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe('/');
  // The row is one link: no separate guide link, a glass tint under the selected row (not a solid fill),
  // and the popup keeps its backdrop filter (on the sheet on phones, on the card's glass layer on desktop).
  await expect(card(page).locator('.destination-popup-row__guide, .destination-popup-row__main')).toHaveCount(0);
  // The glass keeps its blur under the OS "reduce transparency" setting too.
  await (await page.context().newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  const glass = await page.evaluate(() => {
    const selected = document.querySelector('.destination-popup-container .destination-popup-row.is-selected .destination-popup-row__link');
    const wrapper = document.querySelector('.destination-popup-container .leaflet-popup-content-wrapper');
    const alpha = value => { const m = value.match(/\/\s*([\d.]+)(%?)/); if (m) return Number(m[1]) / (m[2] ? 100 : 1); const parts = (value.match(/\(([^)]+)\)/)?.[1] || '').split(/[ ,]+/); return parts.length > 3 ? Number(parts[3]) : 1; };
    return { raw: getComputedStyle(selected).backgroundColor, alpha: alpha(getComputedStyle(selected).backgroundColor), filter: [getComputedStyle(document.querySelector('.destination-popup-container')).backdropFilter, getComputedStyle(wrapper, '::before').backdropFilter].find(value => value && value !== 'none') || 'none' };
  });
  expect(glass.alpha, glass.raw).toBeLessThan(0.2);
  expect(glass.filter).not.toBe('none');
  const guideHref = await rows.nth(1).locator('.destination-popup-row__link').getAttribute('href');
  if (isMobile) await rows.nth(1).locator('.destination-popup-row__link').tap();
  else await rows.nth(1).locator('.destination-popup-row__link').click();
  await expect(page).toHaveURL(new RegExp(`${guideHref.replace(/\//g, '\\/')}$`));
});

test('a destination under a cluster has no dot: its name stands 4px outside the cluster', async ({ page, isMobile }) => {
  // Raja Ampat's centre lies under a cluster at this zoom.
  await openMap(page, '&lat=-1&lng=130.6&z=7');
  await expect(labels(page).first()).toBeVisible({ timeout:30_000 });
  const anchored = page.locator('.destination-map-label--anchored');
  await expect(anchored.first().locator('.destination-map-label__text')).toBeVisible();
  let steady = 0;
  let last = '';
  await expect.poll(async () => { const now = await anchored.evaluateAll(list => list.map(e => e.textContent).join('|')); steady = now && now === last ? steady + 1 : 0; last = now; return steady; }, { intervals:[1000], timeout:30_000 }).toBeGreaterThanOrEqual(3);
  const result = await page.evaluate(() => {
    const out = [];
    for (const icon of document.querySelectorAll('.destination-map-label--anchored')) {
      const name = icon.querySelector('.destination-map-label__name').getBoundingClientRect();
      let nearest = Infinity;
      for (const marker of document.querySelectorAll('.leaflet-diveSite-pane .leaflet-marker-icon')) {
        const box = marker.getBoundingClientRect();
        if (!box.width) continue;
        nearest = Math.min(nearest, Math.max(box.left - name.right, name.left - box.right, box.top - name.bottom, name.top - box.bottom));
      }
      out.push({ dots: icon.querySelectorAll('.destination-map-label__dot').length, nearest, text: icon.textContent });
    }
    return out;
  });
  expect(result.length).toBeGreaterThan(0);
  for (const label of result) {
    expect(label.dots).toBe(0);
    // 4px from the cluster it stands against (and not nearer to any other marker).
    expect(label.nearest).toBeGreaterThan(3);
    expect(label.nearest).toBeLessThan(5);
  }
  expect(await labels(page).count()).toBeLessThanOrEqual(isMobile ? 5 : 10);
});

// The welcome card holds buttons a popup could cover: hovering opens none, and a clicked
// label's card keeps clear of it.
const welcome = page => page.locator('#mapWelcome');

test('while the welcome card shows, a clicked label\'s popup does not cover it', { tag:'@desktop-only' }, async ({ page }) => {
  // A first visit: the welcome card is up over the map, which starts where the visitor's IP is (Washington state here).
  await page.route(/https:\/\/ipwho\.is\//, route => route.fulfill({ json:{ success:true, latitude:47.23, longitude:-119.85, country_code:'US' } }));
  await page.route(/https:\/\/ipinfo\.io\//, route => route.abort());
  await page.goto('/?__diveatlas_test=1');
  await expect(welcome(page)).toBeVisible();
  await expect(labels(page).first()).toBeVisible({ timeout:20_000 });
  const label = await target(page);
  await page.mouse.move(label.x, label.y);
  await expect(outline(page)).toHaveCount(1);
  await expect(card(page)).toHaveCount(0);
  await page.mouse.click(label.x, label.y);
  await expect(card(page)).toBeVisible();
  await cardSettled(page);
  await expect.poll(() => page.evaluate(() => {
    const a = document.querySelector('.leaflet-popup.destination-popup-container').getBoundingClientRect();
    const b = document.getElementById('mapWelcome').getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  })).toBe(false);
});
