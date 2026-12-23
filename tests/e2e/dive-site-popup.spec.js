const { test, expect } = require('@playwright/test');

const MIKES = '7acd8a36-75a2-46d8-82ec-74a0144001ec';   // four species, in Raja Ampat
const ONE = 'a1fac657-c231-4a30-852a-cef2d006c573';     // Cenote Dos Ojos: one species
const NONE = '9956a341-da73-4195-8a4f-fd506132e0a1';    // Cirkewwa Reef: no species
const NO_DESTINATION = '2ade55ed-9d39-4e57-87e5-c419c6f0fd53'; // Looe Key
const LAKE = '8380ce89-2fae-4a80-820a-cf391259a054';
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

test('the popup shows the site\'s own species, facts and merged location in order', async ({ page }) => {
  const photos = [];
  page.on('request', request => { if (request.url().includes('thumb.wikimedia.org')) photos.push(request.url()); });
  await prepare(page);
  await page.goto('/?__diveatlas_test=1');
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
  expect(photos).toEqual([]);
  const popup = await openSite(page, MIKES);
  const cards = popup.locator('.dive-popup-species__link');
  await expect(popup.locator('.dive-popup-species__heading')).toHaveText('Recorded nearby');
  await expect(popup.locator('.dive-popup-species__name')).toHaveText(
    ['Humphead wrasse', 'Peacock mantis shrimp', 'Whitetip reef shark', 'Bluespotted ribbontail ray']);
  await expect(cards.first()).toHaveAttribute('href', '/species/humphead-wrasse/');
  await expect(cards.first()).toHaveAttribute('data-ui-action', 'species_from_popup');
  await expect(popup.locator('.dive-popup-species__peak')).toHaveText(['Most in Dec']);
  await expect(popup.getByRole('link', { name: /Peacock mantis shrimp.*Most in December/ })).toHaveCount(1);
  expect(await popup.locator('.dive-popup-species__peak').evaluate(element =>
    element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight))).toBeLessThan(1.5);
  await expect.poll(() => photos.length).toBeGreaterThan(0);
  expect(photos.every(url => /\/(120|250|330)px-/.test(url))).toBe(true);

  await expect(popup.locator('.dive-popup-location__destination')).toHaveText('Raja Ampat');
  await expect(popup.locator('.dive-popup-location__region')).toHaveText('Indonesia');
  await expect(popup).not.toContainText('Nearby species');

  const facts = popup.locator('a.dive-popup-facts');
  await expect(facts).toHaveAttribute('href', /^\/dive-site\.html\?id=/);
  await expect(facts.locator('a')).toHaveCount(0);
  await expect(facts.locator('.dive-popup-facts__label:not([aria-hidden])')).toHaveText(['Difficulty', 'Best months']);
  await expect(facts.locator('[data-fact="depth"] .dive-popup-facts__spoken')).toHaveText('Recorded depth');
  await expect(facts.locator('[data-fact="depth"] .dive-popup-facts__value')).toHaveText('24 m');
  await expect(facts.locator('.dive-popup-facts__features')).toHaveText('Reef · Wall');

  const order = await popup.locator('.dive-popup-location, .dive-popup-rating, .dive-popup-species, .dive-popup-summary, .dive-popup-facts, .dive-popup-footer')
    .evaluateAll(elements => elements.map(element => element.classList[0]));
  expect(order).toEqual(['dive-popup-location', 'dive-popup-rating', 'dive-popup-species', 'dive-popup-summary', 'dive-popup-facts', 'dive-popup-footer']);
  const summary = popup.locator('.dive-popup-summary p');
  const clamp = await summary.evaluate(element => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight));
  expect(clamp).toBeLessThanOrEqual(2.1);

  await popup.locator('.dive-popup-sources > summary').click();
  const credits = popup.locator('.dive-popup-species-credits');
  await expect(credits.locator('a[href*="commons.wikimedia.org"]').first()).toBeVisible();
  await expect(credits).toContainText('CC BY');
});

test('the destination link has a 44px touch target and keeps the line one line tall', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  const link = popup.locator('.dive-popup-location__destination');
  await expect(link).toBeVisible();
  const target = await link.evaluate(element => parseFloat(getComputedStyle(element, '::before').height));
  expect(target).toBeGreaterThanOrEqual(44);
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

test('one species is a single row; none leaves no block; a lake names its setting', async ({ page }) => {
  await prepare(page);
  let popup = await openSite(page, ONE);
  await expect(popup.locator('.dive-popup-species__list--single .dive-popup-species__name')).toHaveText('Southern stingray');
  const [photo, name] = await Promise.all([popup.locator('.dive-popup-species__photo').boundingBox(), popup.locator('.dive-popup-species__name').boundingBox()]);
  expect(name.x).toBeGreaterThanOrEqual(photo.x + photo.width);

  popup = await openSite(page, NONE);
  await expect(popup.locator('.dive-popup-location__destination')).toBeVisible();
  await expect(popup.locator('.dive-popup-species')).toBeHidden();
  await expect(popup.locator('.dive-popup-species__heading')).toHaveCount(0);

  popup = await openSite(page, LAKE);
  await expect(popup.locator('.dive-popup-facts__features')).toHaveText(/^Lake · Wreck/);
});

test('a site without a destination keeps the full location line', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, NO_DESTINATION);
  await expect(popup.locator('.dive-popup-location__region')).toHaveText(/United States.*Americas/);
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

test('share text reads as it did with label and value rows', async ({ page }) => {
  await prepare(page);
  const popup = await openSite(page, MIKES);
  await popup.locator('.diveatlas-sheet-share-button').click();
  const items = page.locator('#sharePreviewPopupData li');
  await expect(items.filter({ hasText: /^Indonesia · Asia$/ })).toHaveCount(1);
  await expect(items.filter({ hasText: /^Recorded depth: 24 m$/ })).toHaveCount(1);
  await expect(items.filter({ hasText: /^Difficulty: Advanced · Expert$/ })).toHaveCount(1);
});

for (const language of ['de', 'ru']) {
  test(`${language}: long values and names wrap inside a 320px screen`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await prepare(page, { language });
    const popup = await openSite(page, ONE);
    await expect(popup.locator('.dive-popup-species__link')).toHaveCount(1);
    const overflowing = await popup.locator('.bio-popup').evaluate(root => {
      const right = root.getBoundingClientRect().right + 1;
      return [...root.querySelectorAll('.dive-popup-facts *, .dive-popup-species *, .dive-popup-location *')]
        .filter(element => !element.closest('.dive-popup-facts__spoken') && element.getBoundingClientRect().right > right)
        .map(element => element.className);
    });
    expect(overflowing).toEqual([]);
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
  await expect(popup.locator('.dive-popup-species__peak')).toHaveCount(0);
  await expect(popup).not.toContainText('Nearby species');
});

for (const [unit, range] of [['m', /^5 m – 30 m$/], ['ft', /^16(,4)? ft – 98(,4)? ft$/]]) {
  test(`a depth range in ${unit} stays whole or wraps inside its column`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await prepare(page, { language: 'de' });
    await page.addInitScript(unit => localStorage.setItem('diveatlas-length-unit', unit), unit);
    const popup = await openSite(page, 'b5fd1427-a364-4964-b3aa-e827d6469c72'); // El Cabron
    const value = popup.locator('[data-fact="depth"] .dive-popup-facts__value');
    await expect(value).toHaveText(range);
    const [column, facts] = await Promise.all([popup.locator('[data-fact="depth"]').boundingBox(), popup.locator('.dive-popup-facts').boundingBox()]);
    expect(column.width).toBeLessThanOrEqual(facts.width * 0.5);
    expect(await popup.locator('.dive-popup-facts').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('long species names are not cut off, and the popup\'s small text is readable', async ({ page }) => {
  await prepare(page, { language: 'de' });
  const popup = await openSite(page, '3632e756-ab0b-4521-aebe-1ac146c7995e'); // Sairee Reef: two long German names
  await expect(popup.locator('.dive-popup-species__link')).toHaveCount(4);
  const clipped = await popup.locator('.dive-popup-species__name').evaluateAll(names =>
    names.filter(name => name.scrollHeight > name.clientHeight + 1).map(name => name.textContent));
  expect(clipped).toEqual([]);
  for (const selector of ['.dive-popup-location__destination', '.dive-popup-location__region', '.dive-popup-species__heading',
    '.dive-popup-species__name', '.dive-popup-facts__label', '.dive-popup-facts__features']) {
    await expect(popup.locator(selector).first(), selector).toHaveCSS('font-size', '11px');
  }
  const link = popup.locator('.dive-popup-location__destination');
  const primary = await link.evaluate(element => {
    const probe = element.appendChild(document.createElement('i'));
    probe.style.color = 'var(--primary-hover)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(link).toHaveCSS('color', primary);
});
