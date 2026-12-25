const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { openMap } = require('./support');
const { openFallbackPhotoPopup } = require('./photo-ui-support');

const MIKES = '7acd8a36-75a2-46d8-82ec-74a0144001ec';   // four species, in Raja Ampat
const ONE = 'a1fac657-c231-4a30-852a-cef2d006c573';     // Cenote Dos Ojos: one species
const NONE = '9956a341-da73-4195-8a4f-fd506132e0a1';    // Cirkewwa Reef: no species
const NO_DESTINATION = '2ade55ed-9d39-4e57-87e5-c419c6f0fd53'; // Looe Key
const LAKE = '8380ce89-2fae-4a80-820a-cf391259a054';
const DESCRIBED = '05210ba8-9427-4d44-9b46-e5b1e7c6d0c5'; // Daedalus Reef: has a description
const SAIREE = '3632e756-ab0b-4521-aebe-1ac146c7995e'; // two long German species names
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function prepare(page, { language = 'en', photo = route => route.fulfill({ contentType: 'image/png', body: PIXEL }) } = {}) {
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.route(/https:\/\/thumb\.wikimedia\.org\//, photo);
  await page.addInitScript(language => {
    localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1');
    localStorage.setItem('global-coral-map-lang', language);
  }, language);
  // Mid-December: of Mike's Point's species only the mantis shrimp is then in a busiest month.
  await page.clock.setSystemTime(new Date('2026-12-15T12:00:00Z'));
}
async function openSite(page, id) {
  await page.goto(`/?__diveatlas_test=1&site=${id}`);
  const popup = page.locator('.dive-site-popup').first();
  await expect(popup.locator('.dive-popup-facts')).toBeVisible({ timeout: 45_000 });
  return popup;
}
const top = locator => locator.evaluate(element => element.getBoundingClientRect().top);

test('the popup reads header, rating, species, source', async ({ page }) => {
  const photos = [];
  page.on('request', request => { if (request.url().includes('thumb.wikimedia.org')) photos.push(request.url()); });
  await prepare(page);
  await page.goto('/?__diveatlas_test=1');
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
  expect(photos).toEqual([]);
  const popup = await openSite(page, MIKES);
  const cards = popup.locator('.dive-popup-species__link');
  await expect(popup.locator('.dive-popup-species__heading')).toHaveText('Seen nearby');
  // The species in its busiest month leads; then the recorded order.
  await expect(popup.locator('.dive-popup-species__name')).toHaveText(['Peacock mantis shrimp', 'Humphead wrasse', 'Whitetip reef shark', 'Bluespotted ribbontail ray']);
  await expect(cards.nth(1)).toHaveAttribute('href', '/species/humphead-wrasse/');
  await expect(cards.first()).toHaveAttribute('data-ui-action', 'species_from_popup');
  await expect(popup.locator('.dive-popup-species__peak')).toHaveText(['Most in Dec']);
  await expect(popup.getByRole('link', { name: /Peacock mantis shrimp.*Most in December/ })).toHaveCount(1);
  await expect.poll(() => photos.length).toBeGreaterThan(0);
  expect(photos.every(url => /\/(120|250|330)px-/.test(url))).toBe(true);

  await expect(popup.locator('.dive-popup-location__destination')).toHaveText('Raja Ampat');
  await expect(popup.locator('.dive-popup-location__region')).toHaveText('Indonesia');
  await expect(popup.locator('.dive-popup-facts__words > [aria-hidden]')).toHaveText('24 m · Advanced–Expert · Reef, wall');
  await expect(popup.locator('.dive-popup-facts .dive-popup-spoken')).toHaveText('Recorded depth: 24 m, Difficulty: Advanced · Expert, Features: Reef, Wall');
  await expect(popup.locator('.dive-popup-description')).toBeHidden();
  await expect(popup.locator('.dive-popup-summary')).toHaveCount(0);

  const order = await popup.locator('.dive-popup-head, .dive-popup-rating, .dive-popup-species, .dive-popup-footer')
    .evaluateAll(elements => elements.map(element => element.classList[0]));
  expect(order).toEqual(['dive-popup-head', 'dive-popup-rating', 'dive-popup-species', 'dive-popup-footer']);

  await popup.locator('.dive-popup-sources > summary').click();
  const credits = popup.locator('.dive-popup-species-credits');
  await expect(credits.locator('a[href*="commons.wikimedia.org"]').first()).toBeVisible();
  await expect(credits).toContainText('CC BY');
});

// What a click at this element's centre (or at a point of it) would reach.
const reaches = (locator, x = 0.5, y = 0.5) => locator.evaluate((element, [x, y]) => {
  const box = element.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y);
  const link = hit?.closest('a[href]');
  return link?.classList.contains('dive-popup-title-link') ? 'site' : link?.getAttribute('data-ui-action') || hit?.closest('button, summary')?.className || hit?.className;
}, [x, y]);

test('the photo, name, description, facts and empty space of the header open the dive site page', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, DESCRIBED);
  await expect(popup.locator('.dive-popup-description')).toHaveText(/^An isolated offshore reef/);
  const head = popup.locator('.dive-popup-head');
  await expect(head.locator('a.dive-popup-title-link')).toHaveCount(1);
  await expect(head.locator('.dive-popup-title-link a')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-photo-trigger')).toHaveCount(0);
  for (const selector of ['.dive-popup-photo-frame', '.dive-popup-title-link', '.dive-popup-description', '.dive-popup-facts']) {
    await expect.poll(() => reaches(popup.locator(selector)), selector).toBe('site');
  }
  // Empty space beside the country, at the end of the location line.
  expect(await reaches(popup.locator('.dive-popup-location'), 0.95)).toBe('site');
  expect(await reaches(popup.locator('.dive-popup-location__destination'))).toBe('destination_from_popup');
  for (const selector of ['.dive-popup-log', '.saved-trips-save', '.diveatlas-sheet-share-button']) {
    const control = popup.locator(selector);
    if (await control.isVisible()) expect(await reaches(control), selector).not.toBe('site');
  }
});

test('the share icon has the colour of the control beside it, in the popup and in My trips', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const colour = locator => locator.evaluate(button => getComputedStyle(button.querySelector('svg.icon') || button).color);
  const matches = async (share, neighbour) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.mouse.move(0, 0);
      await expect.poll(async () => await colour(share) === await colour(neighbour), `${theme} at rest`).toBe(true);
      // The phone sheet hides its close buttons: nothing to hover beside.
      if (!await neighbour.isVisible()) continue;
      await neighbour.hover();
      await page.waitForTimeout(300);
      const hovered = await colour(neighbour);
      await share.hover();
      await expect.poll(() => colour(share), `${theme} on hover`).toBe(hovered);
    }
  };
  await matches(popup.locator('.diveatlas-sheet-share-button'), popup.locator('.saved-trips-save'));
  await popup.locator('.saved-trips-save').click();
  const dialog = page.locator('.saved-trips-dialog');
  await dialog.getByRole('textbox').fill('Raja');
  await dialog.locator('[data-save]').click();
  await expect(dialog).toBeHidden();
  await page.locator('#savedTripsButton').click();
  const panel = page.locator('#savedTripsPanel');
  await expect(panel.locator('.saved-trips-share-button')).toBeEnabled();
  await matches(panel.locator('.saved-trips-share-button'), panel.locator('.saved-trips-heading > [data-close]'));
});

test('the upload label on an illustrative photo stays its own control', async ({ page }) => {
  await openMap(page, { localStorage: { 'global-coral-map-lang': 'en' } });
  const popup = await openFallbackPhotoPopup(page);
  const upload = popup.locator('.dive-popup-photo-label--upload');
  await expect(upload).toBeVisible();
  expect(await reaches(upload)).not.toBe('site');
});

test('ctrl-click opens the dive site page in a new tab, and Enter opens it from the keyboard @desktop-only', async ({ page, context }) => {
  await prepare(page);
  const popup = await openSite(page, DESCRIBED);
  const link = popup.locator('.dive-popup-title-link');
  await expect(link).toHaveAttribute('target', '_blank');
  const [tab] = await Promise.all([context.waitForEvent('page'), popup.locator('.dive-popup-description').click({ modifiers: ['ControlOrMeta'], force: true })]);
  await expect.poll(() => tab.url()).toContain('/dive-site.html?id=');
  await tab.close();
  await link.focus();
  await expect(link).toBeFocused();
  const [opened] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')]);
  await expect.poll(() => opened.url()).toContain('/dive-site.html?id=');
});

test('hovering the header tints the block and colours the name @desktop-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const head = popup.locator('.dive-popup-head');
  const background = () => head.evaluate(element => getComputedStyle(element).backgroundColor);
  const resting = await background();
  await popup.locator('.dive-popup-facts').hover({ force: true });
  await expect.poll(background).not.toBe(resting);
  await expect(head).toHaveCSS('box-shadow', 'none');
  const [block, text] = await Promise.all([head.boundingBox(), popup.locator('.dive-popup-facts').boundingBox()]);
  expect(Math.abs(text.x - block.x - 8)).toBeLessThanOrEqual(1);
  const color = await popup.locator('.dive-popup-title-link').evaluate(element => {
    const probe = element.appendChild(document.createElement('i'));
    probe.style.color = 'var(--primary-hover)';
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(element).color, expected];
  });
  expect(color[0]).toBe(color[1]);
});

test('on a phone a tap opens the page in the same tab; dragging the sheet by its header does not @mobile-only', async ({ page, context }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const photo = popup.locator('.dive-popup-photo-frame');
  const box = await photo.boundingBox();
  const session = await context.newCDPSession(page);
  const touch = (type, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width / 2, y }] });
  await touch('touchStart', box.y + 40);
  for (let step = 1; step <= 6; step += 1) await touch('touchMove', box.y + 40 + step * 8);
  await touch('touchEnd');
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(popup.locator('.dive-popup-facts')).toBeVisible();
  await popup.locator('.dive-popup-photo-frame').tap({ force: true });
  await page.waitForURL(/\/dive-site\.html\?id=/);
  expect(context.pages()).toHaveLength(1);
});

test('the rating is one button: the score, what it means and the best months', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const rating = popup.locator('button.dive-popup-rating');
  await expect(popup.locator('.dive-popup-rating__score')).toHaveText(/^\d{1,3}$/, { timeout: 30_000 });
  await expect(popup.locator('.dive-popup-rating__value')).toHaveText(/ in December$/);
  await expect(popup.locator('.dive-popup-rating__conditions')).toHaveText(/^\d+(\.\d)? °C · \d+(\.\d)? m clarity · \d+(\.\d)? m waves$/);
  await expect(popup.locator('.dive-popup-rating__score')).toHaveCSS('font-size', '28px');
  await expect(rating).toHaveAccessibleName(/^DiveAtlas Rating: \d+, \w.* in December, .* clarity.*, Best Dec–Apr, All months$/);
  await rating.click();
  await expect(page.locator('.dive-conditions-popup-content').first()).toBeVisible();
});

test('a loading score holds the block, and an unavailable one shows no number', async ({ page }) => {
  await prepare(page);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/data/dive-experience-outlook/**', async route => { await held; await route.fulfill({ status: 404, body: '' }); });
  const popup = await openSite(page, MIKES);
  const value = popup.locator('.dive-popup-rating__value');
  await expect(popup.locator('.dive-popup-months')).toBeVisible();
  await expect(value).toHaveAttribute('data-status', 'loading');
  await expect(value).not.toContainText('{month}');
  release();
  await expect(value).toHaveAttribute('data-status', 'unavailable', { timeout: 30_000 });
  await expect(value).toHaveText('Rating unavailable');
  await expect(popup.locator('.dive-popup-rating__score')).toBeHidden();
});

test('the destination link is a 24px target on one line, without a chevron', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const link = popup.locator('.dive-popup-location__destination');
  await expect(link).toBeVisible();
  const target = await link.evaluate(element => [parseFloat(getComputedStyle(element, '::before').height),
    element.getBoundingClientRect().width, getComputedStyle(element, '::after').content]);
  expect(target[0]).toBeGreaterThanOrEqual(24);
  expect(target[1]).toBeGreaterThanOrEqual(24);
  expect(target[2]).toBe('none');
  expect(await popup.locator('.dive-popup-location').evaluate(element => element.getBoundingClientRect().height)).toBeLessThan(20);
});

test('pointing at or focusing the destination outlines its area @desktop-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const link = popup.locator('.dive-popup-location__destination');
  const outline = page.locator('.destination-area-outline');
  // The labels module draws the outline; it loads at an idle moment.
  await expect.poll(async () => { await page.mouse.move(2, 400); await link.hover(); return outline.count(); }).toBe(1);
  await page.mouse.move(2, 400);
  await expect(outline).toHaveCount(0);
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(outline).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(outline).toHaveCount(0);
  await link.hover();
  await popup.locator('.leaflet-popup-close-button').click();
  await expect(outline).toHaveCount(0);
});

test('a wrapped name keeps the one-line gap, with the actions on its first line', async ({ page }) => {
  await prepare(page);
  const measure = async id => {
    const popup = await openSite(page, id);
    await expect(popup.locator('.dive-popup-species__link').first()).toBeVisible();
    await page.waitForTimeout(600);
    return popup.evaluate(root => {
      const name = root.querySelector('.dive-popup-title-link');
      const range = document.createRange();
      range.selectNodeContents(name);
      const lines = [...range.getClientRects()];
      const log = root.querySelector('.dive-popup-log')?.getBoundingClientRect();
      return {
        wrapped: Math.max(...lines.map(line => line.bottom)) - lines[0].bottom > 8,
        gap: root.querySelector('.dive-popup-head .dive-popup-location').getBoundingClientRect().top - Math.max(...lines.map(line => line.bottom)),
        offCentre: log?.height ? Math.abs(log.top + log.height / 2 - (lines[0].top + lines[0].height / 2)) : 0
      };
    });
  };
  const short = await measure(MIKES);
  const long = await measure(NO_DESTINATION); // Looe Key National Marine Sanctuary
  expect(long.wrapped).toBe(true);
  expect(Math.abs(long.gap - short.gap)).toBeLessThanOrEqual(1.5);
  expect(long.offCentre).toBeLessThanOrEqual(3);
});

test('the rating logo is as large as the headings around it', async ({ page, isMobile }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  await expect(popup.locator('.dive-popup-rating__label .dive-brand-rating-logo')).toHaveCSS('height', isMobile ? '16px' : '14px');
});

test('on touch nothing is highlighted when the sheet opens or after a tap or swipe @mobile-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, SIX);
  const tints = () => popup.locator('.dive-popup-head, .dive-popup-rating').evaluateAll(elements => elements.map(element => getComputedStyle(element).backgroundColor));
  const clear = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'];
  await page.waitForTimeout(600);
  // The emulator keeps a pointer where it last was: put it on the header and the rating.
  await popup.locator('.dive-popup-facts').hover({ force: true });
  expect(await tints()).toEqual(clear);
  await popup.locator('.dive-popup-rating__label').hover({ force: true });
  expect(await tints()).toEqual(clear);
  await expect(popup.locator('.dive-popup-title-link')).not.toBeFocused();
});

test('one species is a single row; none leaves no block; a lake names its setting', async ({ page }) => {
  await prepare(page);
  let popup = await openSite(page, ONE);
  await expect(popup.locator('.dive-popup-species__list--single .dive-popup-species__name')).toHaveText('Southern stingray');
  const [photo, name] = await Promise.all([popup.locator('.dive-popup-species__photo').boundingBox(), popup.locator('.dive-popup-species__name').boundingBox()]);
  expect(name.x).toBeGreaterThanOrEqual(photo.x + photo.width);
  await expect(popup.locator('.dive-popup-facts__words > [aria-hidden]')).toHaveText('9 m · Beginner–Expert · Cavern · Boat');

  popup = await openSite(page, NONE);
  await expect(popup.locator('.dive-popup-location__destination')).toBeVisible();
  await expect(popup.locator('.dive-popup-species')).toBeHidden();
  await expect(popup.locator('.dive-popup-species__heading')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-description')).toBeHidden();

  popup = await openSite(page, LAKE);
  await expect(popup.locator('.dive-popup-facts__words > [aria-hidden]')).toContainText('· Lake · Wreck');
});

test('a site without a destination keeps the full location line', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, NO_DESTINATION);
  await expect(popup.locator('.dive-popup-location__region')).toHaveText('United States');
  await expect(popup.locator('.dive-popup-location__destination')).toHaveCount(0);
});

test('a failed species load leaves no block; a failed photo leaves the placeholder', async ({ page }) => {
  await prepare(page);
  await page.route('**/datasets/site-species/**', route => route.fulfill({ status: 500, body: '' }));
  const popup = await openSite(page, MIKES);
  await expect(popup.locator('.dive-popup-species')).toBeHidden();
  await expect(popup.locator('.dive-popup-species__heading')).toHaveCount(0);

  await page.unroute('**/datasets/site-species/**');
  await page.route(/https:\/\/thumb\.wikimedia\.org\//, route => route.fulfill({ status: 404, body: '' }));
  const again = await openSite(page, MIKES);
  await expect(again.locator('.dive-popup-species__photo')).toHaveCount(4);
  await expect(again.locator('.dive-popup-species__photo img')).toHaveCount(0);
});

test('species that arrive late are inserted without moving the popup\'s anchor', async ({ page }) => {
  await prepare(page);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/datasets/site-species/**', async route => { await held; await route.continue(); });
  const popup = await openSite(page, MIKES);
  await expect(popup.locator('.dive-popup-species')).toBeHidden();
  const tip = popup.locator('.leaflet-popup-tip-container');
  const before = await tip.count() && await tip.isVisible() ? await top(tip) : null;
  release();
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(4);
  await page.waitForTimeout(400);
  if (before !== null) expect(Math.abs(await top(tip) - before)).toBeLessThanOrEqual(1);
});

// The whole list, in order. A site's written summary is not part of it: the share card has never
// carried one (main removes the linked summary with the popup's other links).
for (const [name, id, lines] of [
  ['a site', MIKES, ['Indonesia · Asia', 'Recorded depth: 24 m', 'Difficulty: Advanced · Expert']],
  ['a site with a written summary', DESCRIBED, ['Egypt · Africa', 'Recorded depth: 31 m', 'Difficulty: Advanced · Beginner · Expert']]
]) {
  test(`share text for ${name} reads as it did with label and value rows`, async ({ page }) => {
    await prepare(page);
    const popup = await openSite(page, id);
    await popup.locator('.diveatlas-sheet-share-button').click();
    await expect(page.locator('#sharePreviewPopupData li')).toHaveText(lines);
  });
}

// Shared links are opened here without the test flag, as a visitor opens them: the link
// moves the map, and the refresh after that move rebuilds the dive-site markers.
async function openSharedLink(page, query) {
  await prepare(page);
  await page.goto(`/?${query}`);
  const popup = page.locator('.dive-site-popup');
  await expect(popup.locator('.dive-popup-facts')).toBeVisible({ timeout: 45_000 });
  return popup;
}
// A later refresh that the user did not ask for: the window changes size.
async function laterRefresh(page) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: size.height - 10 });
  await page.waitForTimeout(1500);
}

for (const [name, query] of [
  ['a site', `site=${MIKES}`],
  ['another site', `site=${DESCRIBED}`],
  ['a site inside a cluster', `site=${MIKES}&z=6`]
]) {
  test(`a shared link to ${name} keeps its popup open`, async ({ page, isMobile }) => {
    const popup = await openSharedLink(page, query);
    const tip = popup.locator('.leaflet-popup-tip-container');
    const where = async () => !isMobile && await tip.boundingBox();
    const before = await where();
    await page.waitForTimeout(4000);
    await expect(popup).toHaveCount(1);
    await expect(popup.locator('.dive-popup-facts')).toBeVisible();
    await expect(popup.locator('.dive-popup-rating__score')).toBeVisible();
    await expect(popup.locator('.dive-popup-species__link').first()).toBeVisible();
    if (before) expect(await where()).toEqual(before);
    if (!isMobile && query.endsWith('z=6')) {
      // The site has no marker of its own here: a cluster stands under the pin.
      const pin = await page.locator('.dive-site-jump-pointer').boundingBox();
      const near = await page.locator('.map-count-cluster.cluster-dive').evaluateAll((clusters, pin) => clusters.some(cluster => {
        const box = cluster.getBoundingClientRect();
        return Math.hypot(box.x + box.width / 2 - pin.x - pin.width / 2, box.y + box.height / 2 - pin.y - pin.height) < 40;
      }), pin);
      expect(near).toBe(true);
    }
    await laterRefresh(page);
    await expect(popup.locator('.dive-popup-facts')).toBeVisible();
  });
}

// Holds some data back until the shared link's popup has been through its own
// refresh, and counts every time a popup leaves the page.
const EVIDENCE = 'https://example.org/evidence-for-test';
async function openWithDataHeld(page, query, pattern, answer = route => route.fallback()) {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(pattern, async route => { await held; await answer(route); });
  await page.route(/https:\/\/assets\.diveatlas\.site\//, route => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.addInitScript(() => {
    window.popupsRemoved = 0;
    new MutationObserver(records => records.forEach(record => record.removedNodes.forEach(node => {
      if (node.classList?.contains('dive-site-popup')) window.popupsRemoved += 1;
    }))).observe(document, { subtree: true, childList: true });
  });
  const popup = await openSharedLink(page, query);
  await expect(popup.locator('.dive-popup-species__link').first()).toBeVisible();
  await expect(popup.locator('.dive-popup-rating__score')).toBeVisible();
  await page.waitForTimeout(1500);
  // A phone sheet may be redrawn while the link opens; count from here.
  await page.evaluate(() => { window.popupsRemoved = 0; });
  return { popup, release };
}
const REVIEWED = /\/assets\/reviewed-photos\/(area|site)\//;
// A stand-in photo is labelled as representative; the site's own is not.
const standIn = popup => popup.locator('.dive-popup-photo-label--illustrative');
const photoSource = popup => popup.locator('.dive-popup-photo').getAttribute('src');

for (const [name, zoom] of [['inside a cluster', '&z=6'], ['with its own marker', '&z=13']]) {
  test(`a late photo reaches the open popup of a site ${name}`, async ({ page }) => {
    const { popup, release } = await openWithDataHeld(page, `site=${MIKES}${zoom}`, REVIEWED);
    await expect(standIn(popup)).toHaveCount(1);
    const representative = await photoSource(popup);
    const pin = () => page.locator('.dive-site-jump-pointer').boundingBox();
    const before = await pin();
    const score = await popup.locator('.dive-popup-rating__score').textContent();
    const link = popup.locator('.dive-popup-species__link').nth(1);
    await link.focus();
    release();
    await expect(standIn(popup)).toHaveCount(0);
    await expect(popup).toHaveCount(1);
    await expect(popup.locator('.dive-popup-photo')).toBeVisible();
    expect(await photoSource(popup)).not.toBe(representative);
    await expect(popup.locator('.dive-popup-photo-credit')).toBeAttached();
    await expect(popup.locator('.dive-popup-rating__score')).toHaveText(score);
    await expect(popup.locator('.dive-popup-species__link')).toHaveCount(4);
    await expect(popup.locator('.dive-popup-species-credits')).toHaveCount(1);
    await expect(popup.locator('.saved-trips-save')).toHaveCount(1);
    await expect(link).toBeFocused();
    expect(await pin()).toEqual(before);
    expect(await page.evaluate(() => window.popupsRemoved)).toBe(0);
    await laterRefresh(page);
    await expect(standIn(popup)).toHaveCount(0);
  });
}

test('a site that leaves its cluster has one popup, with the real photo @desktop-only', async ({ page }) => {
  const { popup, release } = await openWithDataHeld(page, `site=${MIKES}&z=6`, REVIEWED);
  release();
  await expect(standIn(popup)).toHaveCount(0);
  for (let step = 0; step < 6; step += 1) {
    await page.locator('.leaflet-control-zoom-in').click();
    await page.waitForTimeout(700);
  }
  await expect(popup).toHaveCount(1);
  await expect(standIn(popup)).toHaveCount(0);
  await expect(popup.locator('.dive-popup-photo')).toBeVisible();
});

test('late evidence reaches the open popup of a clustered site', async ({ page }) => {
  const site = '822b44a1-0e07-40f3-89d1-fb4dbe50b008'; // Chumphon Pinnacle
  const { popup, release } = await openWithDataHeld(page, `site=${site}&z=6`, /\/data\/dive-site-evidence\//,
    route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ [site]: ['Test evidence', EVIDENCE] }) }));
  const link = popup.locator(`.dive-popup-sources__tooltip a[href="${EVIDENCE}"]`);
  await expect(link).toHaveCount(0);
  release();
  await expect(link).toHaveCount(1);
  await expect(popup).toHaveCount(1);
  await expect(popup.locator('.dive-popup-species-credits')).toHaveCount(1);
  expect(await page.evaluate(() => window.popupsRemoved)).toBe(0);
});

test('a popup closed before its photo arrives stays closed', async ({ page }) => {
  const { popup, release } = await openWithDataHeld(page, `site=${MIKES}&z=6`, REVIEWED);
  await popup.locator('.leaflet-popup-close-button, .diveatlas-mobile-sheet-close').first().evaluate(button => button.click());
  await expect(popup).toHaveCount(0);
  release();
  await page.waitForTimeout(2000);
  await expect(popup).toHaveCount(0);
});

test('the popup keeps its species row through a refresh @desktop-only', async ({ page }) => {
  const popup = await openSharedLink(page, `site=${MIKES}`);
  const list = popup.locator('.dive-popup-species__list');
  await popup.locator('.dive-popup-species__arrow[data-species-step="1"]').click();
  await expect.poll(() => list.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  const position = await list.evaluate(element => element.scrollLeft);
  await laterRefresh(page);
  expect(await list.evaluate(element => element.scrollLeft)).toBe(position);
});

for (const [name, close] of [
  ['its close button', (page, popup) => popup.locator('.leaflet-popup-close-button').click()],
  ['Escape', async page => { await page.locator('#map').focus(); await page.keyboard.press('Escape'); }]
]) {
  test(`a shared link's popup closed with ${name} stays closed @desktop-only`, async ({ page }) => {
    const popup = await openSharedLink(page, `site=${MIKES}`);
    await page.waitForTimeout(2000);
    await close(page, popup);
    await expect(popup).toHaveCount(0);
    await laterRefresh(page);
    await expect(popup).toHaveCount(0);
  });
}

test('a shared link\'s popup still closes when its point is dragged away or its layer goes off @desktop-only', async ({ page }) => {
  const drag = async (x, y) => {
    await page.mouse.move(1000, 600);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1500);
  };
  let popup = await openSharedLink(page, `site=${MIKES}`);
  await page.waitForTimeout(2000);
  await drag(1040, 620);
  await expect(popup).toHaveCount(1);
  await drag(100, 100);
  await expect(popup).toHaveCount(0);

  popup = await openSharedLink(page, `site=${MIKES}`);
  await page.waitForTimeout(2000);
  await page.locator('#diveLayerToggle').evaluate(toggle => toggle.click());
  await expect(popup).toHaveCount(0);
});

test('a filter that hides the site closes its popup @desktop-only', async ({ page }) => {
  const popup = await openSharedLink(page, `site=${MIKES}`);
  await page.waitForTimeout(2000);
  await page.locator('#diveSearchCountryFilter').evaluate(select => {
    select.add(new Option('Egypt', 'Egypt'));
    select.value = 'Egypt';
    select.dispatchEvent(new CustomEvent('change', { detail: { source: 'layer' } }));
  });
  await expect(popup).toHaveCount(0);
});

for (const language of ['en', 'zh', 'de', 'ru']) {
  test(`${language}: one left edge, and nothing leaves a 320px screen`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await prepare(page, { language });
    const popup = await openSite(page, DESCRIBED);
    await expect(popup.locator('.dive-popup-species__link')).toHaveCount(3);
    await expect(popup.locator('.dive-popup-description')).toBeVisible();
    await expect(popup.locator('.dive-popup-rating__score')).toBeVisible({ timeout: 30_000 });
    const lefts = await popup.evaluate(root => ['.bio-popup-title', '.dive-popup-description', '.dive-popup-facts__words > [aria-hidden]',
      '.dive-popup-rating__label .dive-brand-rating-logo', '.dive-popup-rating__score', '.dive-popup-species__heading', '.dive-popup-species__photo']
      .map(selector => root.querySelector(selector).getBoundingClientRect().left));
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
    const overflowing = await popup.locator('.bio-popup').evaluate(root => {
      // The sheet is as wide as the screen; its title buttons may use the side padding.
      const right = window.innerWidth + 1;
      return [...root.querySelectorAll('.dive-popup-head *, .dive-popup-rating *, .dive-popup-species *')]
        .filter(element => !element.closest('.dive-popup-spoken, .dive-popup-species__spoken, .dive-popup-photo-frame, .dive-popup-species__list--scroll')
          && element.getBoundingClientRect().right > right)
        .map(element => element.className);
    });
    expect(overflowing).toEqual([]);
    // The two link labels stay on one line, and no text runs under them or the title's buttons.
    const collisions = await popup.locator('.bio-popup').evaluate(root => {
      const found = [];
      const overlap = (a, b) => a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
      for (const [label, words] of [['.dive-popup-facts .dive-popup-more', '.dive-popup-facts__words'], ['.dive-popup-rating .dive-popup-more', '.dive-popup-rating__value']]) {
        const more = root.querySelector(label);
        if (more.getClientRects().length !== 1 || more.scrollWidth > more.clientWidth + 1 && more.clientWidth) found.push(`${label} wraps`);
        if (overlap(more.getBoundingClientRect(), root.querySelector(words).getBoundingClientRect())) found.push(`${label} overlaps`);
        for (const button of root.querySelectorAll('.bio-popup-title button, .bio-popup-title--share button')) {
          if (overlap(more.getBoundingClientRect(), button.getBoundingClientRect())) found.push(`${label} under ${button.className}`);
        }
      }
      return found;
    });
    expect(collisions).toEqual([]);
  });
}

test('the destination popup shows its species as photos', async ({ page }) => {
  await prepare(page);
  await page.goto('/?__diveatlas_test=1&lat=-0.9&lng=130.6&z=7');
  const label = page.locator('.destination-map-label__text').filter({ hasText: 'Raja Ampat' }).first();
  await expect(label).toBeVisible({ timeout: 45_000 });
  await label.click();
  const popup = page.locator('.destination-popup').first();
  await expect(popup.locator('.dive-popup-species__link').first()).toHaveAttribute('data-ui-action', 'species_from_label');
  await expect(popup.locator('.dive-popup-species__link').nth(2)).toBeVisible();
  await expect(popup.locator('.dive-popup-species__peak')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-location .dive-popup-more')).toHaveText('Details');
  await expect(popup.locator('.dive-popup-best')).toHaveText(/^Best /);
  await expect(popup.locator('.destination-popup-sites + .dive-popup-species')).toHaveCount(1);
  await expect(popup.locator('.dive-popup-property')).toHaveCount(0);
});

for (const [unit, depth] of [['m', /^5 m – 30 m · /], ['ft', /^16(,4)? ft – 98(,4)? ft · /]]) {
  test(`a depth range in ${unit} leads the facts sentence`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await prepare(page, { language: 'de' });
    await page.addInitScript(unit => localStorage.setItem('diveatlas-length-unit', unit), unit);
    const popup = await openSite(page, 'b5fd1427-a364-4964-b3aa-e827d6469c72'); // El Cabron
    await expect(popup.locator('.dive-popup-facts__words > [aria-hidden]')).toHaveText(depth);
  });
}

test('with a 12px minimum font nothing in the popup is cut off', async ({ page }) => {
  await prepare(page, { language: 'de' });
  const popup = await openSite(page, SAIREE);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(4);
  // What the browser setting does: every smaller text is drawn at 12px.
  await popup.locator('.bio-popup').evaluate(root => [...root.querySelectorAll('*')]
    .map(element => [element, parseFloat(getComputedStyle(element).fontSize)])
    .filter(([element, size]) => size < 12 && !element.closest('.dive-popup-rating__label'))
    .forEach(([element]) => { element.style.fontSize = '12px'; }));
  const clipped = await popup.locator('.dive-popup-species__name, .dive-popup-rating__value, .dive-popup-rating__conditions, .dive-popup-facts').evaluateAll(elements =>
    elements.filter(element => element.scrollHeight > element.clientHeight + 1 && element.clientHeight
      || element.scrollWidth > element.clientWidth + 1 && element.clientWidth).map(element => element.textContent));
  expect(clipped).toEqual([]);
});

// Sites with three, four and six recorded species.
const THREE = '000bd772-c75f-4032-9307-0a549104ce56';
const FOUR = '00094575-c514-4101-ada4-7aead462e10e';
const SIX = '001e9f4e-7ff2-4dda-9e02-7ac82be9d158';
const row = popup => popup.locator('.dive-popup-species__list');
// How much of each card is inside the popup, as a share of its width.
const visibility = popup => popup.evaluate(root => {
  const edge = root.querySelector('.leaflet-popup-content-wrapper').getBoundingClientRect();
  const view = root.querySelector('.dive-popup-species__list').getBoundingClientRect();
  return [...root.querySelectorAll('.dive-popup-species__list > li')].map(item => {
    const box = item.getBoundingClientRect();
    return Math.max(0, Math.min(box.right, view.right, edge.right) - Math.max(box.left, view.left, edge.left)) / box.width;
  });
});
const offset = popup => row(popup).evaluate(element => Math.round(element.scrollLeft));
const cardSources = popup => popup.locator('.dive-popup-species__list > li').evaluateAll(items => items.map(item => !!item.querySelector('img')?.getAttribute('src')));

test('three species stand as before, without a row to scroll', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, THREE);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(3);
  await expect(popup.locator('.dive-popup-species__list--scroll, .dive-popup-species__arrow')).toHaveCount(0);
  expect(await row(popup).evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
});

for (const [id, count] of [[FOUR, 4], [SIX, 6]]) {
  test(`${count} species: three in full, a quarter of the fourth, the rest loaded on use`, async ({ page }) => {
    const photos = new Set();
    page.on('request', request => { if (request.url().includes('thumb.wikimedia.org')) photos.add(request.url()); });
    await prepare(page);
    const popup = await openSite(page, id);
    await expect(popup.locator('.dive-popup-species__link')).toHaveCount(count);
    const shown = await visibility(popup);
    shown.slice(0, 3).forEach(share => expect(share).toBeGreaterThan(0.99));
    expect(shown[3]).toBeGreaterThan(0.18);
    expect(shown[3]).toBeLessThan(0.33);
    await page.waitForTimeout(800);
    expect((await cardSources(popup)).slice(4).filter(Boolean)).toEqual([]);
    expect(photos.size).toBeLessThanOrEqual(4);

    await row(popup).evaluate(element => { element.scrollLeft = element.scrollWidth; });
    await expect.poll(async () => (await cardSources(popup)).filter(Boolean).length).toBe(count);
    await expect.poll(async () => (await visibility(popup))[count - 1]).toBeGreaterThan(0.99);
    // The last card keeps the popup's normal right margin: that of the block above.
    const [last, rating] = await Promise.all([popup.locator('.dive-popup-species__list > li').last().boundingBox(), popup.locator('.dive-popup-species').boundingBox()]);
    expect(Math.abs(last.x + last.width - (rating.x + rating.width))).toBeLessThanOrEqual(1.5);
    await popup.locator('.dive-popup-sources > summary').click();
    await expect(popup.locator('.dive-popup-species-credits a[href*="commons.wikimedia.org"]')).toHaveCount(count);
  });
}

test('the buttons over the photos move a page and leave at the ends @desktop-only', async ({ page }) => {
  await prepare(page);
  const gap = popup => row(popup).evaluate(element => element.getBoundingClientRect().top - element.closest('.dive-popup-species').getBoundingClientRect().top);
  let popup = await openSite(page, THREE);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(3);
  const plain = await gap(popup);
  popup = await openSite(page, SIX);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(6);
  expect(Math.abs(await gap(popup) - plain)).toBeLessThanOrEqual(0.5);
  const previous = popup.getByRole('button', { name: 'Previous species' });
  const next = popup.getByRole('button', { name: 'Next species' });
  await expect(previous).toBeHidden();
  await expect(next).toBeVisible();
  // Round, blurred glass, centred on the photo and 8px inside the popup's edge.
  const [button, photo, edge] = await Promise.all([next.boundingBox(), popup.locator('.dive-popup-species__photo').first().boundingBox(),
    popup.locator('.leaflet-popup-content-wrapper').boundingBox()]);
  expect(Math.abs(button.y + button.height / 2 - photo.y - photo.height / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(edge.x + edge.width - button.x - button.width - 8)).toBeLessThanOrEqual(1.5);
  await expect(next).toHaveCSS('border-radius', '50%');
  await expect(next).toHaveCSS('backdrop-filter', /blur/);
  await next.click();
  await expect.poll(async () => (await visibility(popup))[5]).toBeGreaterThan(0.99);
  await expect(next).toBeHidden();
  await expect(previous).toBeVisible();
  await previous.click();
  await expect.poll(() => offset(popup)).toBe(0);
  await expect(previous).toBeHidden();
  expect(page.url()).not.toContain('/species/');
});

test('a scroll button that leaves hands its keyboard focus on @desktop-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, SIX);
  const previous = popup.getByRole('button', { name: 'Previous species' });
  const next = popup.getByRole('button', { name: 'Next species' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(next).toBeHidden();
  await expect(previous).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(previous).toBeHidden();
  await expect(next).toBeFocused();
});

test('species names are link blue, the busiest month is not @desktop-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const color = selector => popup.locator(selector).first().evaluate(element => getComputedStyle(element).color);
  const blue = await color('.dive-popup-location__destination');
  for (const selector of ['.dive-popup-species__name', '.dive-popup-facts .dive-popup-more', '.dive-popup-rating .dive-popup-more']) {
    expect(await color(selector), selector).toBe(blue);
  }
  expect(await color('.dive-popup-species__peak')).not.toBe(blue);
  await expect(popup.locator('.dive-popup-title-link .dive-popup-chevron')).toHaveCount(0);
});

test('"Details" is part of the header link and "All months" of the rating button', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const details = popup.locator('.dive-popup-facts .dive-popup-more');
  await expect(details).toHaveText('Details');
  await expect(details).toHaveAttribute('aria-hidden', 'true');
  await expect(popup.locator('.dive-popup-head a[href*="dive-site"]')).toHaveCount(1);
  expect(await reaches(details)).toBe('site');
  const rating = popup.getByRole('button', { name: /DiveAtlas Rating: \d+.*All months/ });
  await expect(rating).toHaveCount(1);
  expect(await reaches(rating.locator('.dive-popup-more'))).toContain('dive-popup-rating');
  await rating.locator('.dive-popup-more').click();
  const monthly = page.locator('.dive-conditions-popup');
  const link = monthly.getByRole('link', { name: 'Details: Mike’s Point' });
  await expect(link).toHaveText('Details');
  // The popup's link blue, not the map library's.
  expect(await link.evaluate(element => {
    const probe = element.parentElement.appendChild(document.createElement('i'));
    probe.style.color = 'var(--primary-hover)';
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(element).color === expected;
  })).toBe(true);
  await expect(link).toHaveAttribute('href', /dive-site\.html\?id=/);
  // On the heading line, adding no row.
  const heights = await monthly.locator('.dive-conditions-popup-subtitle').evaluate(element => {
    const link = element.querySelector('a');
    const withLink = element.getBoundingClientRect().height;
    link.hidden = true;
    const without = element.getBoundingClientRect().height;
    link.hidden = false;
    return [withLink, without];
  });
  expect(heights[0] - heights[1]).toBeLessThanOrEqual(1);
  const same = await link.evaluate(anchor => anchor.getAttribute('target'));
  expect(same).toBe('_blank');
  const opened = page.context().waitForEvent('page');
  await link.click();
  await expect.poll(async () => (await opened).url()).toContain('/dive-site.html?id=');
});

test('a monthly popup opened from the map has no "Details" @desktop-only', async ({ page }) => {
  await prepare(page);
  await openSite(page, MIKES);
  await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    map.closePopup();
    map.fire('click', { latlng: map.getCenter(), containerPoint: map.getSize().divideBy(2), originalEvent: new MouseEvent('click') });
  });
  const monthly = page.locator('.dive-conditions-popup');
  await expect(monthly.locator('.dive-conditions-popup-subtitle')).toBeVisible({ timeout: 30_000 });
  await expect(monthly.locator('.dive-popup-more')).toHaveCount(0);
});

test('tabbing to a species brings its card into view @desktop-only', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, SIX);
  const links = popup.locator('.dive-popup-species__link');
  await expect(links).toHaveCount(6);
  await links.first().focus();
  for (let index = 1; index < 6; index += 1) {
    await page.keyboard.press('Tab');
    await expect(links.nth(index)).toBeFocused();
    await expect.poll(async () => (await visibility(popup))[index], `card ${index}`).toBeGreaterThan(0.99);
  }
});

test('a finger swipes the row without opening a species or moving the map @mobile-only', async ({ page, context }) => {
  await prepare(page);
  const popup = await openSite(page, SIX);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(6);
  await row(popup).scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await expect(popup.locator('.dive-popup-species__arrow').first()).toBeHidden();
  const box = await row(popup).boundingBox();
  const center = () => page.evaluate(() => window.__DIVEATLAS_TEST__.map.getCenter());
  const before = await center();
  const session = await context.newCDPSession(page);
  const swipe = (type, dx) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width * 0.8 + dx, y: box.y + 30 }] });
  await swipe('touchStart', 0);
  for (let step = 1; step <= 10; step += 1) { await swipe('touchMove', -15 * step); await page.waitForTimeout(16); }
  await swipe('touchEnd');
  await expect.poll(() => offset(popup)).toBeGreaterThan(50);
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await center()).toEqual(before);
  await expect(popup.locator('.dive-popup-facts')).toBeVisible();
});

test('a downward drag that starts on the row drags the sheet and leaves the row alone @mobile-only', async ({ page, context }) => {
  await prepare(page);
  const popup = await openSite(page, SIX);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(6);
  await page.waitForTimeout(800);
  const session = await context.newCDPSession(page);
  const at = await row(popup).boundingBox();
  const touch = (type, dy) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x + 60, y: at.y + 20 + dy }] });
  await touch('touchStart', 0);
  for (let step = 1; step <= 5; step += 1) await touch('touchMove', step * 10);
  const dragged = await page.locator('.dive-site-popup').first().evaluate(element => parseFloat(element.style.getPropertyValue('--mobile-panel-drag-y')) || 0);
  await touch('touchEnd');
  expect(dragged).toBeGreaterThan(0);
  expect(await offset(popup)).toBe(0);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('the row keeps its place through a popup update and starts over for another site', async ({ page }) => {
  await prepare(page);
  let popup = await openSite(page, SIX);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(6);
  await row(popup).evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await page.waitForTimeout(400);
  const kept = await offset(popup);
  expect(kept).toBeGreaterThan(0);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.map._popup.update());
  await page.waitForTimeout(400);
  expect(await offset(popup)).toBe(kept);
  popup = await openSite(page, FOUR);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(4);
  expect(await offset(popup)).toBe(0);
});

test('six species at 320px still show three and a peek', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await prepare(page, { language: 'de' });
  const popup = await openSite(page, SIX);
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(6);
  const shown = await visibility(popup);
  shown.slice(0, 3).forEach(share => expect(share).toBeGreaterThan(0.99));
  expect(shown[3]).toBeGreaterThan(0.15);
  expect(shown[3]).toBeLessThan(0.35);
});

const SOUTHERN = '11ae0090-3776-4d05-8563-5028ad1db2b4'; // Ilha Vitoria, Brazil: its bands change over the year
const ready = popup => expect(popup.locator('.dive-popup-rating__value')).toHaveAttribute('data-status', 'ready', { timeout: 45_000 });
const conditionsOf = popup => popup.locator('.dive-popup-rating__conditions');
const bands = popup => popup.locator('.dive-popup-month').evaluateAll(cells => cells.map(cell => cell.className.match(/season-month--(\w+)/)[1]));

for (const [name, site] of [['northern', DESCRIBED], ['equatorial', MIKES], ['southern', SOUTHERN]]) {
  test(`the conditions are the monthly popup's, ${name}`, async ({ page }) => {
    await prepare(page);
    const popup = await openSite(page, site);
    await ready(popup);
    await expect(conditionsOf(popup)).toHaveText(/ °C · .* m clarity · .* m waves$/);
    const [temperature, clarity, waves] = (await conditionsOf(popup).textContent()).split(' · ')
      .map(part => part.replace(/ (clarity|waves)$/, ''));
    const word = (await popup.locator('.dive-popup-rating__value').textContent()).replace(/ in December$/, '');
    const score = Number(await popup.locator('.dive-popup-rating__score').textContent());
    await popup.locator('button.dive-popup-rating').click();
    const monthly = page.locator('.dive-conditions-popup-content').first();
    await expect(monthly.locator('.dive-experience-main-score')).toHaveText(`${score}/100 · ${word}`, { timeout: 45_000 });
    const value = label => monthly.locator('.dive-experience-dimension-row')
      .filter({ has: page.locator('.dive-experience-dimension-label', { hasText: label }) })
      .locator('.dive-experience-dimension-value').first();
    await expect(value('Water temp')).toContainText(temperature, { timeout: 45_000 });
    await expect(value('Water clarity')).toContainText(clarity);
    await expect(value('Typical wave height')).toContainText(waves);
  });
}

test('the conditions follow the unit switches while the popup is open', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  await ready(popup);
  await expect(conditionsOf(popup)).toHaveText(/ °C · .* m clarity · .* m waves$/);
  await page.evaluate(() => {
    document.querySelector('#temperatureUnitSwitch [data-temperature-unit="F"]').click();
    document.querySelector('#measurementUnitSwitch [data-length-unit="ft"]').click();
  });
  await expect(conditionsOf(popup)).toHaveText(/ °F · .* ft clarity · .* ft waves$/);
  await expect(popup.locator('button.dive-popup-rating')).toHaveAccessibleName(/ °F · /);
});

test('twelve months under the score, with the shown month marked and hidden from readers', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, SOUTHERN);
  await ready(popup);
  const months = popup.locator('.dive-popup-months');
  await expect(months).toHaveAttribute('aria-hidden', 'true');
  await expect(popup.locator('.dive-popup-month')).toHaveText('JFMAMJJASOND'.split(''));
  await expect(popup.locator('.dive-popup-month[data-current]')).toHaveText('D');
  expect(new Set(await bands(popup)).size).toBeGreaterThan(1);
  expect(await popup.locator('.dive-popup-month').first().evaluate(cell => getComputedStyle(cell, '::before').height)).toBe('10px');
});

// Shades say how near each month comes to the site's own best: e strongest, then g, f, c.
const SHADE = { e: 'excellent', g: 'good', f: 'fair', c: 'challenging' };
for (const [name, site, shades, best] of [
  ['Mike\'s Point, good all year and best from December to April', MIKES, 'eeeegfffffge', 'Best Dec–Apr'],
  ['a flat year', '00366be5-dfef-46fc-a86d-093078f508fd', 'eeeeeeeeeeee', ''],
  ['a summer season', '03dc4931-91b3-44a8-893e-8c7e6a0280f2', 'cccccceecccc', 'Best Jul–Aug'],
  ['a southern season', '00964b0c-90d7-4b2c-af0a-087dc17ac7ab', 'eeecccccccc' + 'f', 'Best Jan–Mar']
]) {
  test(`the month bar and the button's name say which months are best: ${name}`, async ({ page }) => {
    await prepare(page);
    const popup = await openSite(page, site);
    await ready(popup);
    await expect.poll(() => bands(popup)).toEqual([...shades].map(letter => SHADE[letter]));
    const rating = popup.locator('button.dive-popup-rating');
    if (best) await expect(rating).toHaveAccessibleName(new RegExp(`, ${best}, All months$`));
    else await expect(rating).not.toHaveAccessibleName(/Best/);
  });
}

test('a site with no score in any month says so, with nothing to open', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, '1e2d789c-7b5e-4791-9e47-d9224872c27c');
  await expect(popup.locator('.dive-popup-rating__value')).toHaveText('No score', { timeout: 45_000 });
  await expect(popup.locator('button.dive-popup-rating')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-rating .dive-popup-more')).toHaveCount(0);
  await expect(popup.locator('.dive-popup-months')).toBeHidden();
});

test('another month moves the mark and the conditions, with one shard request', async ({ page }) => {
  const shards = [];
  page.on('request', request => { if (request.url().includes('/site-months/')) shards.push(request.url()); });
  await prepare(page);
  await page.goto('/?__diveatlas_test=1');
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
  expect(shards).toEqual([]);
  const popup = await openSite(page, SOUTHERN);
  await ready(popup);
  const december = await conditionsOf(popup).textContent();
  await page.evaluate(() => {
    const select = document.querySelector('#diveExperienceMonth');
    select.value = '6';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(popup.locator('.dive-popup-rating__value')).toHaveText(/ in June$/, { timeout: 45_000 });
  await expect(popup.locator('.dive-popup-month[data-current]')).toHaveText('J');
  await expect(conditionsOf(popup)).not.toHaveText(december);
  expect(shards.length).toBe(1);
});

test('the block keeps its height while the months load, and drops them if they never come', async ({ page }) => {
  await prepare(page);
  let release, fail = false;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/datasets/site-months/**', async route => {
    await held;
    await (fail ? route.fulfill({ status: 404, body: '' }) : route.fallback());
  });
  const popup = await openSite(page, MIKES);
  await ready(popup);
  const rating = popup.locator('button.dive-popup-rating');
  const height = () => rating.evaluate(element => element.getBoundingClientRect().height);
  const loading = await height();
  release();
  await expect(conditionsOf(popup)).toHaveText(/ waves$/);
  expect(Math.abs(await height() - loading)).toBeLessThanOrEqual(2);

  fail = true;
  await openSite(page, MIKES);
  await ready(popup);
  await expect(popup.locator('.dive-popup-months')).toBeHidden();
  await expect(conditionsOf(popup)).toBeHidden();
  await expect(popup.locator('.dive-popup-rating__score')).toBeVisible();
  await expect(rating).toHaveAccessibleName(/^DiveAtlas Rating: \d+, .* in December, All months$/);
});

test('a missing value leaves the line with its separator', async ({ page }) => {
  await prepare(page);
  await page.route('**/datasets/site-months/**', async route => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const shard = JSON.parse(fs.readFileSync(path.join(__dirname, '../../datasets/site-months', file), 'utf8'));
    // Waves are the last twelve of each site's values.
    for (const values of Object.values(shard.sites)) values.fill(null, 36);
    await route.fulfill({ json: shard });
  });
  const popup = await openSite(page, MIKES);
  await ready(popup);
  await expect(conditionsOf(popup)).toHaveText(/^[^·]+ °C · [^·]+ m clarity$/);
});

test('a site without a rating shows neither line, bar nor rail', async ({ page }) => {
  await prepare(page);
  await page.route('**/data/dive-experience-outlook/**', route => route.fulfill({ status: 404, body: '' }));
  const popup = await openSite(page, MIKES);
  await expect(popup.locator('.dive-popup-rating__value')).toHaveAttribute('data-status', 'unavailable', { timeout: 45_000 });
  await expect(popup.locator('.dive-popup-months')).toBeHidden();
  await expect(conditionsOf(popup)).toBeHidden();
  expect(await popup.locator('button.dive-popup-rating').evaluate(element => getComputedStyle(element, '::before').content)).toBe('none');
});

test('a blue rail stands at the block\'s start without moving its text', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  await ready(popup);
  const rating = popup.locator('button.dive-popup-rating');
  const rail = await rating.evaluate(element => {
    const style = getComputedStyle(element, '::before');
    return [style.width, style.backgroundColor, style.left, style.borderRadius];
  });
  expect(rail).toEqual(['3px', 'rgb(55, 104, 213)', '0px', '2px']);
  const left = locator => locator.evaluate(element => element.getBoundingClientRect().left);
  const edge = await left(popup.locator('.bio-popup-title'));
  for (const part of ['.dive-popup-rating__label', '.dive-popup-rating__line', '.dive-popup-months']) {
    expect(Math.abs(await left(popup.locator(part)) - edge), part).toBeLessThanOrEqual(1);
  }
  const room = await rating.evaluate(element => element.getBoundingClientRect().left
    - element.closest('.leaflet-popup-content-wrapper').getBoundingClientRect().left);
  expect(room).toBeGreaterThanOrEqual(3);
});

test('the block sits the same with and without species', async ({ page }) => {
  await prepare(page);
  const offset = async site => {
    const popup = await openSite(page, site);
    await ready(popup);
    await expect(conditionsOf(popup)).toHaveText(/\S/);
    return await top(popup.locator('.dive-popup-rating')) - await top(popup.locator('.dive-popup-facts'));
  };
  expect(Math.abs(await offset(MIKES) - await offset(NONE))).toBeLessThanOrEqual(1);
  await expect(page.locator('.dive-site-popup .dive-popup-species')).toBeHidden();
});

test('the "Seen nearby" divider stays put while the photos scroll', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const heading = popup.locator('.dive-popup-species__heading');
  const list = popup.locator('.dive-popup-species__list');
  await expect(list).toBeVisible();
  const at = () => heading.evaluate(element => element.getBoundingClientRect().left);
  const before = await at();
  await list.evaluate(element => { element.style.scrollSnapType = 'none'; element.scrollLeft = 100; });
  await expect.poll(() => list.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await at()).toBe(before);
});

for (const language of ['de', 'ru', 'zh', 'en']) {
  test(`at 320px nothing in the rating block is cut off, ${language} @mobile-only`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await prepare(page, { language });
    const popup = await openSite(page, MIKES);
    await ready(popup);
    await expect(conditionsOf(popup)).toHaveText(/\S/);
    const clipped = await popup.locator('.dive-popup-rating, .dive-popup-rating__value, .dive-popup-rating__conditions, .dive-popup-more, .dive-popup-month')
      .evaluateAll(elements => {
        const sheet = elements[0].closest('.leaflet-popup-content').getBoundingClientRect();
        return elements.filter(element => element.getBoundingClientRect().right > sheet.right + 1
          || element.scrollWidth > element.clientWidth + 1 && element.clientWidth).map(element => element.className);
      });
    expect(clipped).toEqual([]);
  });
}
