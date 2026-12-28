const { test, expect } = require('@playwright/test');
const { waitForMapNavigation } = require('./support');
const {displayURL,mockR2Images}=require('./photo-assets.cjs');

const FIRST = '1a532e42-9890-4ea9-b239-0f5fbb836317';
const SECOND = '2a532e42-9890-4ea9-b239-0f5fbb836317';
const MALPELO_PILOT = '02e2420d-02b2-4506-9725-f8be34da4c99';
function photoMetadata(siteIds) {
  const {execFileSync} = require('node:child_process');
  // The full catalog can exceed Node's stdout buffer as photo intake grows.
  // Export only these test records instead of raising a size-dependent limit.
  return JSON.parse(execFileSync('python', ['-c',
    'import json,sys; from pathlib import Path; from tools.detail_photo_data import load_detail_photos; photos=load_detail_photos(Path.cwd()); print(json.dumps({key:photos[key] for key in sys.argv[1:] if key in photos}))',
    ...siteIds], {encoding:'utf8'}));
}
const record = (id = FIRST, name = 'Example reef') => ({
  schema:'dive-site-detail-v1', site_id:id, name, lat:-0.55, lon:130.7,
  country:'Indonesia', region:'Raja Ampat', depth_min:'12', depth_max:'25',
  location_hierarchy:['Asia', 'South-Eastern Asia', 'Indonesia', 'Raja Ampat'],
  region_url:'/regions/indonesia/raja-ampat/',
  difficulty:'Beginner | Advanced', categories:{ setting:'marine', access:'boat', features:'reef' },
  summary:'A published description.', sources:[['Example', 'https://example.com/source']],
  photo:null, related:[{ site_id:SECOND, name:'Second reef', region:'Raja Ampat', photo:null }]
});

test.beforeEach(async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await mockR2Images(page);
  // These tests exercise record loading and page startup, independently of the
  // environmental datasets tested by the existing chart/rating suites.
  await page.route('**/data/**', route => route.fulfill({ status:404, body:'Unavailable in test' }));
});

test('legacy personal hero paths resolve to R2 without requesting removed Git images', async ({ page }) => {
  const manifest = require('../../datasets/dive-site-photo-r2.json');
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  for (const id of ['f7d2465f-0fe3-421d-9b35-2337c9d457f1', 'a7ced4d1-f0e1-486c-b524-d08036c9673a']) {
    const legacy = `assets/dive-sites/${id}/hero.webp`;
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:{...record(id), photo:{src:legacy, source:'personal', credit:'User-provided', alt:'Owner photo'}}}));
    await page.goto(`/dive-site.html?id=${id}`);
    const image = page.locator('.site-photo-gallery-main img');
    await expect(image).toHaveAttribute('src', manifest.assets['/' + legacy].url);
    await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
    expect(requests).not.toContain('/' + legacy);
    await page.waitForFunction(()=>Boolean(window.DiveAtlasRecommendationCards));
    await page.evaluate(src=>{
      const card=window.DiveAtlasRecommendationCards.create({photo:src,slug:'legacy-photo',name:'Legacy photo',lat:0,lon:0},null);
      card.id='legacy-recommendation';document.body.append(card);
    },legacy);
    await expect(page.locator('#legacy-recommendation img')).toHaveAttribute('src',manifest.assets['/' + legacy].url);
    expect(requests).not.toContain('/' + legacy);
  }
});

test('Dolphins Reef shared pilot renders its exported photo without an assignment lookup', async ({ page }) => {
  const id = '95b478be-2487-49dc-81dd-46e553f54935';
  const photos = photoMetadata([id]);
  const exported = {...record(id, 'Dolphins Reef'), photo:photos[id]};
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:exported}));
  // Disable the old post-render enhancement: initial photo and linked credit
  // must come entirely from the record, even when assignments are unavailable.
  await page.route('**/assets/reviewed-photos/entry/*.json*', route => route.abort());
  await page.goto(`/dive-site.html?id=dolphins-reef-${id}`);
  const image = page.locator('.site-photo-gallery-main img');
  await expect(image).toHaveAttribute('src', exported.photo.src);
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.site-photo-gallery-main figcaption a', {hasText:'Source'})).toHaveAttribute('href', exported.photo.source_page);
  await expect(page.locator('.site-photo-gallery-main figcaption a', {hasText:'CC BY-SA'})).toHaveAttribute('href', exported.photo.licence_url);
  await expect(page.locator('.site-photo-gallery-main')).not.toContainText('Representative image');
});

test('the hero photo credit uses the shared attribution pill and keeps its licence links', async ({ page }) => {
  const id = '95b478be-2487-49dc-81dd-46e553f54935';
  const photos = photoMetadata([id]);
  const exported = {...record(id, 'Dolphins Reef'), photo:photos[id]};
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:exported}));
  await page.route('**/assets/reviewed-photos/entry/*.json*', route => route.abort());
  await page.goto(`/dive-site.html?id=dolphins-reef-${id}`);
  const caption = page.locator('.site-photo-gallery-main figcaption.attribution-pill-host');
  const pill = caption.locator(':scope > details.attribution-pill');
  const toggle = pill.locator(':scope > summary.attribution-pill__toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Toggle attribution');
  await expect(pill.locator('.attribution-pill__inner')).toContainText(exported.photo.credit);
  await expect(pill.locator('.attribution-pill__inner a', {hasText:'Source'})).toHaveAttribute('href', exported.photo.source_page);
  await expect(pill.locator('.attribution-pill__inner a', {hasText:'CC BY-SA'})).toHaveAttribute('href', exported.photo.licence_url);
  // The pill sits on the photo, inside its frame, with its button at the bottom right.
  const frame = await page.locator('.site-photo-gallery-main').boundingBox();
  const button = await toggle.boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
  expect(button.y + button.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
  // The credits start folded to the (i) button, which shows and hides them.
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(false);
  await expect(pill.locator('.attribution-pill__inner')).toBeHidden();
  await toggle.click();
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(true);
  await expect(pill.locator('.attribution-pill__inner')).toBeVisible();
  await toggle.click();
  await expect.poll(() => pill.evaluate(node => node.open)).toBe(false);
});

test('catalog photos render initially on shared and static detail pages', async ({ page, browser }) => {
  const assignments = require('../../assets/dive-sites/assignments.json');
  const samples = [assignments[0], assignments.find(entry => entry.hide_context_label),
    assignments.find(entry => !entry.alt), assignments.find(entry => (entry.creator_links || []).length)];
  const photos = photoMetadata(samples.map(entry => entry.site_id));
  await page.route('**/assets/reviewed-photos/entry/*.json*', route => route.abort());
  const noScripts = await browser.newContext({javaScriptEnabled:false, viewport:page.viewportSize()});
  const staticPage = await noScripts.newPage();
  // Like the scripted page (see beforeEach): no remote requests except the
  // mocked R2 photos, so the page's load does not wait on the CDN.
  await staticPage.route('https://**', route => route.abort());
  await mockR2Images(staticPage);
  try {
    for (const entry of samples) {
      await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:{...record(entry.site_id, entry.name), photo:photos[entry.site_id]}}));
      // Each sample loads two pages; the checks below wait for the photo
      // itself, so the navigations need not wait for every other resource.
      await page.goto(`/dive-site.html?id=${entry.site_id}`, { waitUntil: 'domcontentloaded' });
      await staticPage.goto(new URL(`/dive-sites/${entry.slug}/`, page.url()).href, { waitUntil: 'domcontentloaded' });
      for (const target of [page, staticPage]) {
        const hero = target.locator('.site-photo-gallery-main');
        await expect.poll(() => hero.locator('img').evaluate(image => image.src))
          .toBe(new URL(displayURL(entry.hero), target.url()).href);
        await expect.poll(() => hero.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
        await expect(hero.locator('figcaption')).toContainText(entry.creator);
        await expect(hero.locator('figcaption a', {hasText:'Source'})).toHaveAttribute('href', entry.source_page);
        for (const link of entry.creator_links || []) {
          await expect.poll(() => hero.locator('figcaption a').filter({hasText:link.label}).first().evaluate(node => node.href)).toBe(new URL(link.url).href);
        }
        await expect(hero.locator('.site-photo-upload-label')).toHaveCount(0);
      }
    }
  } finally { await noScripts.close(); }
});

test('explorer card expansion aligns with the real permalink preview on arrival', async ({ page }) => {
  // Keep the generated page and production styles; only replace remote image
  // bytes so geometry checks do not depend on a third-party asset connection.
  await page.route('https://assets.diveatlas.site/**', route => route.fulfill({
    contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="teal"/></svg>'
  }));
  await page.goto('/dive-sites/twins-koh-tao/');
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  const card = page.locator('#cinematicRecommendations .site-recommendations__card:visible').first();
  await expect.poll(() => card.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  const href = await card.getAttribute('href');
  const flight = page.locator('.cinematic-pilot__page-flight');
  // Freeze immediately before navigation to compare the expanded rectangle
  // with the destination. This catches the former hard-coded 42px offset.
  await card.evaluate(node => {
    node.click();
    for (const animation of document.querySelector('.cinematic-pilot__page-flight').getAnimations({ subtree:true })) {
      animation.pause();
      animation.currentTime = 559;
    }
  });
  await expect(flight).toBeVisible();
  const expanded = await flight.boundingBox();
  await flight.evaluate(node => node.getAnimations({ subtree:true }).forEach(animation => animation.finish()));
  await page.waitForURL(url => url.pathname === href);
  await expect(page.locator('body')).toHaveClass(/cinematic-pilot/);
  await expect(page.locator('.cinematic-pilot__arrival')).toHaveCount(0);
  const arrived = await page.locator('.site-photo-gallery-main').boundingBox();
  for (const dimension of ['x', 'y', 'width', 'height']) {
    expect(Math.abs(expanded[dimension] - arrived[dimension])).toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('detail scrollbar starts below the header without reserving a header gutter', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('.shared-site-header')).toBeVisible();
  await expect(page.locator('.detail-scroll-rail')).toBeAttached();
  // Recommendations follow the rating; the page is measured once they are in.
  await page.waitForFunction(() => window.DiveAtlasRecommendationsReady);
  // Ensure both a narrow and a wide viewport have real overflow to exercise.
  await page.locator('#detailPage').evaluate(node => { node.style.minHeight = '2400px'; });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height:800 });
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((node, theme) => { node.dataset.theme = theme; }, theme);
      const rail = page.locator('.detail-scroll-rail');
      await expect(rail).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const header = document.querySelector('.shared-site-header').getBoundingClientRect();
        const rail = document.querySelector('.detail-scroll-rail').getBoundingClientRect();
        const edge = document.elementFromPoint(innerWidth - 1, header.height / 2);
        return { gutter:innerWidth - document.documentElement.clientWidth,
          headerRight:header.right, viewport:innerWidth,
          railTop:rail.top, headerBottom:header.bottom,
          edgeOwnedByHeader:Boolean(edge?.closest('.shared-site-header')) };
      })).toEqual({ gutter:0, headerRight:width, viewport:width, railTop:42, headerBottom:42, edgeOwnedByHeader:true });
      await page.evaluate(() => window.scrollTo({ top:200, behavior:'instant' }));
      await expect.poll(() => rail.evaluate(node => node.scrollTop)).toBe(200);
      await rail.evaluate(node => { node.scrollTop = 400; });
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(400);
      await page.evaluate(() => window.scrollTo({ top:600, behavior:'smooth' }));
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(600);
      await rail.focus();
      await page.keyboard.press('End');
      await expect.poll(() => page.evaluate(() =>
        Math.abs(scrollY - (document.documentElement.scrollHeight - innerHeight)))).toBeLessThanOrEqual(1);
      await page.keyboard.press('Home');
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      await page.evaluate(() => window.scrollTo({ top:0, behavior:'instant' }));
      await expect.poll(() => page.locator('.site-hero').evaluate(node => node.getBoundingClientRect().top)).toBe(0);
    }
  }
  await page.setViewportSize({ width:1280, height:5000 });
  await expect(page.locator('.detail-scroll-rail')).toBeHidden();
  await page.setViewportSize({ width:390, height:800 });
  await expect(page.locator('.detail-scroll-rail')).toBeVisible();
});

test('detail menu uses real session state and supports sign out', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user:null } }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('#authMenuStatus')).toHaveText('Not signed in');
  await page.locator('#seoMenuButton').click();
  await expect(page.locator('#googleSignInLink')).toBeVisible();
  await expect(page.locator('#googleSignInLink')).toHaveAttribute('href', '/api/auth/google');
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user:{ name:'Test Diver', email:'diver@example.com' } } }));
  await page.route('**/api/auth/logout', route => route.fulfill({ json:{ success:true } }));
  await page.reload();
  await expect(page.locator('#authMenuStatus')).toContainText('Test Diver');
  await page.locator('#seoMenuButton').click();
  await expect(page.locator('#googleSignInLink')).toBeHidden();
  await page.locator('#authSignOutButton').click();
  await expect(page.locator('#authMenuStatus')).toHaveText('Not signed in');
  await expect(page.locator('#googleSignInLink')).toBeVisible();
});

test('photo immersion pilot is visible by default and retains card links and credits', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const panel = page.locator('#cinematicRecommendations');
  await expect(panel).toHaveClass(/recommendations--immersion/);
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  const card = panel.locator('a.site-recommendations__card').first();
  await expect(card).toBeVisible();
  const href = await card.getAttribute('href');
  expect(href).toContain(SECOND);
  await expect(card).toHaveCSS('border-top-width', '0px');
  await expect(card).toHaveCSS('height', '198px');
  await expect(card).toHaveCSS('border-radius', '13px');
  await card.evaluate(el => {
    const image = document.createElement('img');
    image.className = 'site-recommendations__image';
    image.title = 'Example photographer · CC BY 3.0';
    el.prepend(image);
  });
  await expect(card.locator('img.site-recommendations__image')).toHaveAttribute('title', 'Example photographer · CC BY 3.0');
  await expect(card.locator('.cinematic-pilot__card-credit')).toHaveCount(0);
  await page.goto(`/dive-site.html?id=${FIRST}&relatedStyle=classic`);
  await expect(page.locator('#cinematicRecommendations')).not.toHaveClass(/recommendations--immersion/);
});

test('detail menu hides sign-in when session lookup fails', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.route('**/api/auth/me', route => route.fulfill({ status:503 }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('#authMenuStatus')).toHaveText('Account sign-in is unavailable');
  await page.locator('#seoMenuButton').click();
  await expect(page.locator('#googleSignInLink')).toBeHidden();
  await expect(page.locator('#authSignOutButton')).toBeHidden();
});

for (const [kind, bodyClass] of [['document', ''], ['directory', 'site-directory-page']]) {
  test(`shared results component mounts on generated ${kind} pages`, async ({ page }) => {
    let releaseComponent;
    if (kind === 'directory') {
      const held = new Promise(resolve => { releaseComponent = resolve; });
      await page.route('**/js/search-results-menu.js*', async route => { await held; await route.continue(); });
    }
    const {execFileSync} = require('node:child_process');
    const html = execFileSync('python', ['-c',
      'import sys; from tools.generate_seo_pages import page_shell; print(page_shell("Menu test", "Test", "https://diveatlas.site/", "<main>Content</main>", sys.argv[1]))', bodyClass
    ], {encoding:'utf8'});
    await page.route(`**/__search-menu-${kind}/`, route => route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
      json:{schema:'dive-site-recommendations-v1',sites:Array.from({length:45}, (_, index) => ({...record(),name:`Reef ${index}`}))}
    }));
    await page.goto(`/__search-menu-${kind}/`, {waitUntil:'domcontentloaded'});
    const input = page.locator('#seoSiteSearchInput');
    if (!await input.isVisible()) await page.locator('#seoSiteSearchToggle').click();
    await input.fill('Reef');
    // Typing remains valid even when the menu module finishes loading later.
    releaseComponent?.();
    const menu = page.locator('#seoSiteSearchResults');
    await expect(menu).toHaveClass(/search-results-menu/);
    await expect(menu.locator('.dive-search-result')).toHaveCount(20);
    await input.press('ArrowDown');
    await expect(menu.locator('[aria-selected="true"]')).toHaveCount(1);
    await page.locator('#seoSiteSearchFilterToggle').click();
    await expect(menu.locator('.dive-search-modes')).toBeHidden();
    const picker = page.locator('#seoSiteSearchCountryPicker');
    await picker.click();
    await page.locator('#seoSiteSearchCountryPickerOptions').getByRole('option',{name:'Indonesia',exact:true}).click();
    await expect(picker).toHaveValue('Indonesia');
    await input.fill('Raja Ampat');
    await expect(menu.locator('.dive-search-result').first()).toContainText('Raja Ampat');
    await expect(menu.locator('[data-result-kind="destination"]').first()).toBeVisible();
    await expect(menu.locator('[data-result-kind="site"]').first()).toBeVisible();
    await input.press('Escape');
    await expect(menu).toBeHidden();
  });
}

test('shared document search groups destinations above filtered dive sites', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:record()}));
  await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
    json:{schema:'dive-site-recommendations-v1', sites:[record(SECOND, 'Second reef')]}
  }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const input = page.locator('#seoSiteSearchInput');
  await input.fill('Second reef');
  await expect(page.locator('#seoSiteSearchResults .dive-search-result').first()).toContainText('Second reef');
  await expect(page.locator('#seoSiteSearchResults [data-result-kind="destination"]')).toHaveCount(0);
  await input.fill(record().country);
  await expect(page.locator('#seoSiteSearchResults .dive-search-result').first()).toContainText(record().country);
  await page.locator('#seoSiteSearchFilterToggle').click();
  await expect(page.locator('#seoSiteSearchResults .dive-search-modes')).toBeHidden();
  await expect(page.locator('#seoSiteSearchFilterControls')).toBeVisible();
  await expect(page.locator('#seoSiteSearchResults [data-result-kind="site"]').first()).toBeVisible();
  await expect(page.locator('#seoSiteSearchResults [data-result-kind="destination"]').first()).toContainText('1 dive site');
  await input.press('ArrowDown');
  const destinationNavigation = waitForMapNavigation(page, /\/?\?lat=.*&lng=.*&z=/);
  await input.press('Enter');
  await destinationNavigation;
});

test('shared document search offers close spellings when nothing matches as typed', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:record()}));
  await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
    json:{schema:'dive-site-recommendations-v1', sites:[record(SECOND, 'Barracuda Point'), record(FIRST, 'Coral Garden')]}
  }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const input = page.locator('#seoSiteSearchInput');
  const results = page.locator('#seoSiteSearchResults [data-result-kind="site"]');
  // A swapped pair and a dropped letter still find the site.
  await input.fill('Barracdua Pont');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText('Barracuda Point');
  // Correct spellings keep their exact results only.
  await input.fill('Coral');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText('Coral Garden');
  // Unrelated text still reaches the empty state and the suggestion.
  await input.fill('Xqzvw');
  await expect(results).toHaveCount(0);
  await expect(page.locator('#seoSiteSearchResults .dive-search-suggestion-button')).toBeVisible();
});

test('catalog refresh keeps a keyboard-selected record visible after reordering', async ({ page }) => {
  const target = record(SECOND, 'Reef Z target');
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:record()}));
  await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
    json:{schema:'dive-site-recommendations-v1',sites:[target]}
  }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const input = page.locator('#seoSiteSearchInput');
  await input.fill('Reef');
  await expect(page.locator('#seoSiteSearchResults .dive-search-result').first()).toContainText(target.name);
  await input.press('ArrowDown');
  await page.evaluate(target => window.dispatchEvent(new CustomEvent('diveatlas:seo-search-catalog-ready', {
    detail:{sites:[...Array.from({length:40},(_, index) => ({...target,name:`Reef A ${index}`})),target]}
  })),target);
  const selected = page.locator('#seoSiteSearchResults .dive-search-result[aria-selected="true"]');
  await expect(selected).toContainText(target.name);
  await expect(input).toHaveAttribute('aria-activedescendant',await selected.getAttribute('id'));
});

test('filtered search stays inside a short mobile viewport', async ({ page }) => {
  await page.setViewportSize({width:568,height:280});
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({json:record()}));
  await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
    json:{schema:'dive-site-recommendations-v1',sites:[record()]}
  }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.locator('#seoSiteSearchInput').fill('Reef');
  await page.locator('#seoSiteSearchFilterToggle').click();
  await expect(page.locator('#seoSiteSearchFilterControls')).toBeVisible();
  const menu = await page.locator('#seoSiteSearchResults').boundingBox();
  expect(menu.y + menu.height).toBeLessThanOrEqual(280);
});

for (const selection of ['click', 'Enter']) {
  test(`detail search opens the selected record with ${selection}`, async ({ page }) => {
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({
      json:route.request().url().includes(SECOND) ? record(SECOND, 'Second reef') : record()
    }));
    await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({
      json:{ schema:'dive-site-recommendations-v1', sites:[record(SECOND, 'Second reef')] }
    }));
    await page.goto(`/dive-site.html?id=${FIRST}`);
    const input = page.locator('#seoSiteSearchInput');
    await input.fill('Second reef');
    const result = page.locator('#seoSiteSearchResults .dive-search-result').first();
    await expect(result).toContainText('Second reef');
    if (selection === 'click') await result.click();
    else {
      await input.press('ArrowDown');
      // A late catalog notification must not discard the user's keyboard choice.
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('diveatlas:seo-search-catalog-ready', {
        detail:{sites:window.DIVE_ATLAS_SEO_SEARCH_CATALOG}
      })));
      await expect(input).toHaveAttribute('aria-activedescendant','seoSiteSearchResults-option-0');
      await input.press('Enter');
    }
    await expect(page).toHaveURL(new RegExp(`/dive-site\\.html\\?id=${SECOND}$`));
    await expect(page.locator('#site-title')).toHaveText('Second reef');
  });
}

test('related card inspection loads and caches the linked site summary', async ({ page, hasTouch }) => {
  let inspectedRequests = 0;
  await page.route('**/data/dive-site-details/v1/*.json', route => {
    const inspected = route.request().url().includes(SECOND);
    if (inspected) inspectedRequests++;
    return route.fulfill({ json:record(inspected ? SECOND : FIRST, inspected ? 'Second reef' : 'Example reef') });
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  expect(inspectedRequests).toBe(0);
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  const card = page.locator('#cinematicRecommendations a.site-recommendations__card').first();
  // The record fixture has no rating data; reproduce the nested production badge.
  await card.evaluate(el => {
    const meta = document.createElement('span');
    meta.className = 'site-recommendations__meta';
    meta.style.position = 'absolute';
    const badge = document.createElement('span');
    badge.className = 'site-recommendations__rating';
    badge.textContent = '88/100';
    meta.append(badge);
    el.querySelector('.site-recommendations__card-body').append(meta);
  });
  if (hasTouch) await card.focus(); else await card.hover();
  const summary = card.locator('.cinematic-pilot__card-summary');
  await expect(summary).toContainText('A published description.');
  await expect(summary).toHaveCSS('opacity', '1');
  const rating = card.locator('.site-recommendations__rating');
  await expect(rating).toHaveCSS('opacity', '1');
  await expect(card.locator('.site-recommendations__card-body')).toHaveCSS('opacity', '1');
  await expect(card.locator('.site-recommendations__meta')).toHaveCSS('opacity', '1');
  const titleTop = await card.locator('.site-recommendations__name').evaluate(el => el.getBoundingClientRect().top);
  const hoverTitleTop = await summary.locator('strong').evaluate(el => el.getBoundingClientRect().top);
  expect(Math.abs(hoverTitleTop - titleTop)).toBeLessThan(1);
  await card.blur();
  await page.mouse.move(0, 0);
  await expect(summary).toHaveCSS('opacity', '0');
  await card.focus();
  await expect(summary).toHaveCSS('opacity', '1');
  expect(inspectedRequests).toBe(1);
  await expect(card).toHaveAttribute('href', new RegExp(SECOND));
});

test('Malpelo cinematic pilot opens a full-page explorer with the thumbnail cards first', async ({ page }) => {
  const pilotRecord = record(MALPELO_PILOT, 'Malpelo');
  pilotRecord.related = Array.from({ length:4 }, (_, index) => ({
    site_id:`${index + 2}a532e42-9890-4ea9-b239-0f5fbb836317`,
    name:index === 0 ? 'Second reef' : `Related reef ${index + 1}`, region:'Raja Ampat', photo:{ src:`/assets/favicon-brand.ico?preview=${index}` }
  }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:pilotRecord }));
  await page.goto(`/dive-site.html?id=malpelo-${MALPELO_PILOT}`);
  await expect(page.locator('body')).toHaveClass(/cinematic-pilot/);
  // Conditions rely on inserting after this section in the main content.
  await expect(page.locator('#detailPage > .facts-section')).toHaveCount(1);
  const panel = page.locator('#cinematicRecommendations');
  const trigger = page.getByRole('button', { name:/^Keep exploring/ });
  await expect(panel).not.toBeVisible();
  // The explorer is built once the recommendations arrive, after the rating.
  await expect(trigger.locator('.cinematic-pilot__stack > *')).toHaveCount(3);
  const previews = await trigger.locator('.cinematic-pilot__stack img').evaluateAll(images => images.map(image => image.getAttribute('src')));
  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(page.locator('dialog#cinematicRecommendations[open]')).toHaveCount(1);
  await expect.poll(() => panel.evaluate(element => element.getAnimations().length)).toBe(0);
  await expect(panel.locator('.cinematic-pilot__flying-photo')).toHaveCount(0);
  const bounds = await panel.boundingBox();
  expect(bounds.x).toBe(0);
  expect(bounds.y).toBe(0);
  expect(bounds.width).toBe(page.viewportSize().width);
  expect(bounds.height).toBe(page.viewportSize().height);
  await expect.poll(() => panel.locator('.site-recommendations__image').evaluateAll(images => images.slice(0, 3).map(image => image.getAttribute('src')))).toEqual(previews);
  await expect(panel.getByRole('link', { name:/Second reef/ })).toBeVisible();
  await expect(panel.locator('.site-recommendations__card:visible')).toHaveCount(4);
  await expect(trigger.locator('.cinematic-pilot__stack > *')).toHaveCount(3);
  // Simulate a late shared-module rebuild and verify the launcher selection stays first.
  await panel.locator('ul').evaluate(list => list.replaceChildren(...[...list.children].reverse()));
  await expect.poll(() => panel.locator('.site-recommendations__image').evaluateAll(images => images.slice(0, 3).map(image => image.getAttribute('src')))).toEqual(previews);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await panel.getByRole('button', { name:'Close', exact:true }).focus();
  await page.keyboard.press('Escape');
  await expect(panel).not.toBeVisible();
  await expect(panel.locator('.cinematic-pilot__flying-photo')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await panel.getByRole('button', { name:'Close', exact:true }).click();
  await expect(panel).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await panel.getByRole('heading', { name:'Related dive sites', exact:true }).click();
  await expect(panel).toBeVisible();
  await panel.click({ position:{ x:2, y:200 } });
  await expect(panel).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('recommendations close button stays in the visible top-right while scrolling', async ({ page }) => {
  // A short viewport forces overflow even before desktop's Load more action.
  await page.setViewportSize({ ...page.viewportSize(), height:400 });
  const data = record(MALPELO_PILOT, 'Malpelo');
  data.related = Array.from({ length:12 }, (_, index) => ({
    site_id:`${index + 2}a532e42-9890-4ea9-b239-0f5fbb836317`,
    name:`Related reef ${index}`, region:'Raja Ampat', photo:{ src:'/assets/favicon-brand.ico' }
  }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:data }));
  await page.goto(`/dive-site.html?id=${MALPELO_PILOT}`);
  const trigger = page.getByRole('button', { name:/^Keep exploring/ });
  await trigger.click();
  const panel = page.locator('#cinematicRecommendations');
  await expect.poll(() => panel.evaluate(el => el.getAnimations().length)).toBe(0);
  const close = panel.getByRole('button', { name:'Close', exact:true });
  const before = await close.boundingBox();
  expect(before.x + before.width).toBeGreaterThan(page.viewportSize().width - 60);
  const scroll = panel.locator('.cinematic-pilot__recommendations-surface');
  await expect(scroll).toHaveCSS('scrollbar-width', 'none');
  expect(await scroll.evaluate(el => getComputedStyle(el, '::-webkit-scrollbar').display)).toBe('none');
  await scroll.evaluate(el => el.scrollTop = el.scrollHeight);
  expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(100);
  const after = await close.boundingBox();
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.y).toBeCloseTo(before.y, 0);
  await close.click();
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('cinematic pilot handles rapid reversals and reduced motion without stale panels', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(MALPELO_PILOT, 'Malpelo') }));
  await page.goto(`/dive-site.html?id=${MALPELO_PILOT}`);
  const trigger = page.getByRole('button', { name:/^Keep exploring/ });
  const panel = page.locator('#cinematicRecommendations');
  await trigger.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(panel).not.toBeVisible();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate(element => element.getAnimations().length)).toBe(0);
  await expect(panel).not.toHaveAttribute('inert', '');
  await page.emulateMedia({ reducedMotion:'reduce' });
  await page.keyboard.press('Escape');
  await expect(panel).not.toBeVisible();
  await trigger.click();
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(element => element.getAnimations({ subtree:true }).length)).toBe(0);
  await expect(panel.locator('.cinematic-pilot__flying-photo')).toHaveCount(0);
  await panel.getByRole('button', { name:'Close', exact:true }).click();
  await expect(trigger).toBeFocused();
  await expect(panel).not.toBeVisible();
});

test('shared cinematic appearance enhances other dive sites', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('body')).toHaveClass(/cinematic-pilot/);
  await expect(page.locator('#detailPage > .site-photo-gallery-rail')).toHaveCount(1);
  await expect(page.getByRole('heading', { name:'Example reef', exact:true })).toBeVisible();
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  await expect(page.locator('#cinematicRecommendations')).toBeVisible();
  await expect(page.locator('#relatedSites')).toBeVisible();
});

test('shared appearance keeps long titles and empty recommendations usable', async ({ page }) => {
  const site = record(FIRST, 'A very long dive site title with several descriptive words');
  site.related = [];
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:site }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('.site-hero')).toHaveClass(/cinematic-pilot--no-photo/);
  await expect(page.getByRole('heading', { name:site.name, exact:true })).toBeVisible();
  await expect(page.locator('#detailPage > .facts-section')).toBeVisible();
  await expect(page.getByRole('button', { name:/^Keep exploring/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('current appearance is visible before recommendations finish loading', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.route('**/data/dive-site-details/v2/*.json', async route => {
    await pending;
    await route.fulfill({ status:404 });
  });
  try {
    await page.goto(`/dive-site.html?id=${FIRST}`);
    await expect(page.getByRole('heading', { name:'Example reef', exact:true })).toBeVisible();
    await expect(page.locator('#detailPage > .cinematic-pilot__rail')).toBeVisible();
    await expect(page.locator('.site-hero .site-photo-gallery-rail')).toHaveCount(0);
    expect(await page.locator('body').evaluate(body => getComputedStyle(body).paddingTop)).toBe('0px');
  } finally { release(); }
});

test('generated permalinks use the shared detail appearance', async ({ page }) => {
  await page.goto('/dive-sites/1-crater-de-san-andres/');
  await expect(page.locator('body')).toHaveClass(/cinematic-pilot/);
  await expect(page.locator('#detailPage > .site-photo-gallery-rail')).toHaveCount(1);
  await expect(page.locator('#detailPage > .facts-section')).toBeVisible();
  await expect(page.locator('#cinematicRecommendations')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('missing-site form validates, sends for review, and stays on the detail page', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.addInitScript(() => {
    window.DIVE_ATLAS_SEO_SEARCH_CATALOG = [{ name:'Known reef', features:[] }];
    window.turnstile = { render: (_node, options) => { options.callback('test-token'); return 1; }, reset: () => {} };
  });
  let submitted;
  await page.route('**/api/site-suggestions', route => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json:{ success:true } });
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const trigger = page.locator('#seoSiteSearchInput');
  await trigger.fill('Unlisted reef');
  await page.locator('.dive-search-suggestion-button').click();
  await page.locator('#siteSuggestionName').fill('');
  const dialog = page.locator('#siteSuggestionDialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name:'Send suggestion' }).click();
  await expect(page.locator('#siteSuggestionStatus')).toHaveText('Enter a dive-site name.');
  await page.locator('#siteSuggestionName').fill('Missing reef');
  await page.locator('#siteSuggestionSource').fill('javascript:alert(1)');
  await dialog.getByRole('button', { name:'Send suggestion' }).click();
  await expect(page.locator('#siteSuggestionStatus')).toContainText('valid http or https');
  await page.locator('#siteSuggestionSource').fill('https://example.com/reef');
  await dialog.getByRole('button', { name:'Send suggestion' }).click();
  await expect(page.locator('#siteSuggestionStatus')).toContainText('sent for review');
  expect(submitted).toMatchObject({ siteName:'Missing reef', sourceUrl:'https://example.com/reef', turnstileToken:'test-token' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/dive-site.html\\?id=example-reef-${FIRST}`));
});

test('photo form previews a real image and submits the correct site and consent', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(), photo:{ source:'illustrative-fallback', src:'/assets/diveatlas-logo.svg', alt:'Representative image' } } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user:{ name:'Test Diver' } } }));
  let payload = '';
  await page.route('**/api/site-photo-submissions', route => {
    payload = route.request().postDataBuffer().toString();
    return route.fulfill({ json:{ success:true, status:'pending' } });
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.locator('[data-site-contribution="photo"]:visible').click();
  await expect(page.locator('#sitePhotoUploadSiteName')).toHaveText('Example reef');
  await expect(page.locator('#sitePhotoUploadCredit')).toHaveValue('Test Diver');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900;
    canvas.getContext('2d').fillRect(0, 0, 1200, 900);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  await page.locator('#sitePhotoUploadFile').setInputFiles({ name:'reef.jpg', mimeType:'image/jpeg', buffer:Buffer.from(image, 'base64') });
  await expect(page.locator('#sitePhotoUploadPreview')).toBeVisible();
  await page.locator('#sitePhotoUploadSubmitButton').click();
  await expect(page.locator('#sitePhotoUploadStatus')).toContainText('Confirm the photo');
  await page.locator('#sitePhotoUploadPolicyAttestation').check();
  await page.locator('#sitePhotoUploadSubmitButton').click();
  await expect(page.locator('#sitePhotoUploadSuccess')).toBeVisible();
  expect(payload).toContain(FIRST);
  expect(payload).toContain('name="attestRealPhoto"');
  expect(payload).toContain('name="attestRights"');
  expect(payload).toContain('originalDimensions');
  await page.locator('#sitePhotoUploadDoneButton').click();
  await expect(page.locator('#sitePhotoUploadModal')).toBeHidden();
});

test('photo sign-in and account failures do not expose an upload form', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(), photo:{ source:'illustrative-fallback', src:'/assets/diveatlas-logo.svg', alt:'Representative image' } } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user:null } }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.locator('[data-site-contribution="photo"]:visible').click();
  await expect(page.locator('#sitePhotoUploadSignIn')).toBeVisible();
  await expect(page.locator('#sitePhotoUploadForm')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.route('**/api/auth/me', route => route.fulfill({ status:503 }));
  await page.locator('[data-site-contribution="photo"]:visible').click();
  await expect(page.locator('#sitePhotoUploadSignInCopy')).toContainText('temporarily unavailable');
  await expect(page.locator('#sitePhotoUploadSignIn')).toBeHidden();
});

test('search suggestion opens in place with the search text and supports keyboard dismissal', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.addInitScript(() => {
    window.DIVE_ATLAS_SEO_SEARCH_CATALOG = [{ name:'Known reef', site_id:'1a532e42-9890-4ea9-b239-0f5fbb836317',
      lat:-0.55, lon:130.7, features:[] }];
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.locator('#seoSiteSearchInput').fill('Unlisted reef');
  await page.locator('.dive-search-suggestion-button').click();
  await expect(page.locator('#siteSuggestionName')).toHaveValue('Unlisted reef');
  await expect(page.locator('#siteSuggestionName')).toBeFocused();
  await page.locator('#siteSuggestionSubmitButton').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#siteSuggestionCloseButton')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#siteSuggestionModal')).toBeHidden();
  await expect(page.locator('#seoSiteSearchInput')).toBeFocused();
  await expect(page).toHaveURL(new RegExp(FIRST));
});

test('signed-in return resumes the saved photo submission on the detail page', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user:{ name:'Returning diver' } } }));
  await page.addInitScript(id => {
    sessionStorage.setItem('diveatlas:photo-upload-after-sign-in:v1', JSON.stringify({
      siteId:id, siteName:'Example reef', createdAt:Date.now()
    }));
  }, FIRST);
  await page.goto(`/dive-site.html?id=${FIRST}&auth_notice=signed-in`);
  await expect(page.locator('#sitePhotoUploadModal')).toBeVisible();
  await expect(page.locator('#sitePhotoUploadSiteName')).toHaveText('Example reef');
  await expect(page.locator('#sitePhotoUploadCredit')).toHaveValue('Returning diver');
  expect(await page.evaluate(() => sessionStorage.getItem('diveatlas:photo-upload-after-sign-in:v1'))).toBeNull();
});

test('running the notes again leaves one (i) per value on a static page', async ({ page }) => {
  await page.goto('/dive-sites/blue-hole-dahab/');
  const count = selector => page.locator(`.facts-section ${selector}`).count();
  // The evidence refresh marks a depth whose meaning the source does not give; presenting it adds the (i).
  await page.evaluate(() => {
    document.querySelector('.fact [data-depth-min]').append(' (unknown)');
    document.documentElement.setAttribute('lang', 'en-GB');
  });
  await expect(page.locator('.facts-section .depth-info-button')).toHaveCount(1);
  await expect(page.locator('.facts-section .level-info-button')).toHaveCount(1);
  // The notes are presented again whenever the language changes (and after each evidence refresh).
  for (const lang of ['de', 'en', 'fr', 'en', 'en-GB', 'en'])
    await page.evaluate(value => document.documentElement.setAttribute('lang', value), lang);
  await page.waitForTimeout(1000);
  expect(await count('.depth-info-button')).toBe(1);
  expect(await count('.level-info-button')).toBe(1);
  expect(await count('.fact-note-glue .depth-info-button')).toBe(1);
});

test('one shared shell renders two different IDs and keeps share/map links site-specific', async ({ page, request }) => {
  const shell = await (await request.get('/dive-site.html')).text();
  expect(shell).not.toContain('Example reef');
  expect(shell).not.toContain('data-site-id=');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/data/dive-site-details/v1/*.json', route => {
    const id = route.request().url().split('/').pop().replace('.json', '').match(/[0-9a-f-]{36}$/i)?.[0];
    return route.fulfill({ json:record(id, id === FIRST ? 'Example reef' : 'Second reef') });
  });
  await page.goto(`/dive-site.html?id=example-reef-${FIRST}`);
  await expect(page.locator('h1')).toHaveText('Example reef');
  await expect(page.locator('.facts-section')).toContainText('12 / 25 m');
  await expect(page.locator('.facts-section .depth-info-button')).toBeVisible();
  await expect(page.locator('.facts-section')).toContainText('Beginner');
  const locationBreadcrumbs = page.locator('nav.breadcrumbs[aria-label="Breadcrumb"] a');
  await expect(locationBreadcrumbs).toHaveText(['Regions', 'Asia', 'South-Eastern Asia', 'Indonesia', 'Raja Ampat']);
  await expect(locationBreadcrumbs.last()).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.site-photo-gallery-map__cta')).toHaveAttribute('href', new RegExp(FIRST));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://diveatlas.site/dive-site.html?id=example-reef-${FIRST}`);
  await expect(page.locator('.monthly-conditions-section')).toBeAttached();
  await expect(page.locator('#seoThemeButton')).toBeVisible();
  await page.locator('#seoThemeButton').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  await page.locator('#relatedSites a').click();
  await expect(page.locator('h1')).toHaveText('Second reef');
  await expect(page).toHaveURL(new RegExp(`second-reef-${SECOND}`));
  await expect(page.locator('main')).toHaveAttribute('data-site-id', SECOND);
  expect(errors).toEqual([]);
});

test('matches the static detail page recommendation filters and card links', async ({ page }) => {
  const nearbyId = '3a532e42-9890-4ea9-b239-0f5fbb836317';
  const featureId = '4a532e42-9890-4ea9-b239-0f5fbb836317';
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  const sites = [
    { site_id:nearbyId, name:'Nearby reef', country:'Indonesia', region:'Raja Ampat', lat:-0.551, lon:130.71,
      difficulty:'Beginner', features:['reef'], feature_values:['reef'], photo:null },
    { site_id:featureId, name:'Feature wall', country:'Indonesia', region:'Other region', lat:-0.56, lon:130.72,
      difficulty:'Advanced', features:['wall'], feature_values:['reef', 'wall'], photo:null }
  ];
  const shard = { schema:'dive-site-recommendations-v1', sites };
  await page.route('**/data/dive-site-details/v2/*.json', route => {
    if (route.request().url().endsWith('/recommendations.json')) return route.fulfill({ json:{
      schema:'dive-site-recommendation-manifest-v1', site_count:sites.length,
      shards:[{ file:'recommendations-0001.json', site_count:sites.length,
        bytes:Buffer.byteLength(`${JSON.stringify(shard)}\n`) }]
    } });
    if (route.request().url().endsWith('/recommendations-0001.json')) return route.fulfill({ json:shard });
    return route.fallback();
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  await expect(page.getByRole('tab', { name:'All' })).toBeVisible();
  await expect(page.locator('#relatedSites .site-recommendations__combined .site-recommendations__card')).toHaveCount(2);
  await page.getByRole('tab', { name:'Features' }).click();
  await expect(page.locator('#relatedSites [data-recommendation-group="features"] .site-recommendations__name'))
    .toHaveText(['Nearby reef', 'Feature wall']);
  await page.getByRole('tab', { name:'Nearby' }).click();
  await expect(page.locator('#relatedSites [data-recommendation-group="nearby"] .site-recommendations__name'))
    .toHaveText(['Nearby reef']);
  const ratingCardHref = await page.evaluate(() => window.DiveAtlasRecommendationCards.create({
    name:'Nearby reef', slug:'nearby-reef', lat:-0.551, lon:130.71,
    detailUrl:'/dive-site.html?id=nearby-reef-3a532e42-9890-4ea9-b239-0f5fbb836317'
  }, 87).querySelector('a').getAttribute('href'));
  expect(ratingCardHref).toBe('/dive-site.html?id=nearby-reef-3a532e42-9890-4ea9-b239-0f5fbb836317');
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({
    json:{ ...record(), categories:{ setting:'marine', access:'boat', features:'' } }
  }));
  await page.reload();
  await page.getByRole('button', { name:/^Keep exploring/ }).click();
  await expect(page.getByRole('tab', { name:/Features/ })).toHaveCount(0);
  await expect(page.getByRole('tab', { name:'Nearby', exact:true })).toBeVisible();
  await page.getByRole('tab', { name:'All', exact:true }).focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name:'Difficulty', exact:true })).toBeFocused();
});

test('uses the configured cloud URL and treats record text as text', async ({ page }) => {
  await page.route('**/js/data-assets-config.js', route => route.fulfill({
    contentType:'text/javascript', body:'window.DIVEATLAS_DATA_ASSET_BASE_URL="https://data.example.com/releases/test/";'
  }));
  let requested = '';
  await page.route('https://data.example.com/releases/test/data/dive-site-details/v9/*.json', route => {
    if (route.request().url().endsWith('/recommendations.json')) return route.fulfill({ status:404 });
    requested = route.request().url();
    const site = record(FIRST, '<img src=x onerror="window.injected=true">');
    site.sources.push(['Unsafe', 'javascript:window.injected=true']);
    return route.fulfill({ json:site, headers:{ 'access-control-allow-origin':'*' } });
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('h1')).toHaveText('<img src=x onerror="window.injected=true">');
  expect(requested).toBe(`https://data.example.com/releases/test/data/dive-site-details/v9/${FIRST}.json`);
  await expect(page.locator('.source-list a')).toHaveCount(1);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

test('invalid IDs do not request a record', async ({ page }) => {
  let requests = 0;
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    // Error pages still initialize navigation, which loads the shared catalog.
    // That catalog is not a per-site record derived from the invalid ID.
    if (pathname.includes('/data/dive-site-details/') && pathname !== '/data/dive-site-details/v2/recommendations.json') requests++;
  });
  await page.goto('/dive-site.html?id=../../private');
  await expect(page.locator('h1')).toHaveText('Choose a dive site');
  expect(requests).toBe(0);
});

test('missing records explain the failure', async ({ page }) => {
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('h1')).toHaveText('Dive site unavailable');
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false');
});

test('wrong-site responses are rejected and a retry can recover', async ({ page }) => {
  let attempt = 0;
  await page.route('**/data/dive-site-details/v1/*.json', route =>
    route.fulfill({ json:record(attempt++ ? FIRST : SECOND) }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('h1')).toHaveText('Unable to load this dive site');
  await page.getByRole('button', { name:'Try again' }).click();
  await expect(page.locator('h1')).toHaveText('Example reef');
});

test('rating chart collapse retains the release frame without flashing back open', async ({ page, hasTouch }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = relative => fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
  await page.setViewportSize({ width:390, height:844 });
  // Use the actual component sources; environmental data is independent of the gesture.
  await page.route('http://rating.test/**', route => {
    const url = route.request().url();
    if (url.includes('dive-site-rating-card.js')) {
      return route.fulfill({ contentType:'text/javascript', body:source('js/dive-site-rating-card.js') });
    }
    if (url.includes('dive-experience-outlook-map.js')) {
      return route.fulfill({ contentType:'text/javascript', body:'window.DiveAtlasDiveExperienceMap={createDataStore(){return {sample:async()=>({score:82,label:"Good"})}}}' });
    }
    return route.fulfill({ contentType:'text/html', body:`
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${source('assets/seo.css')}</style>
      <style>.site-photo-gallery-rating{position:absolute;top:100px;left:20px;width:220px;height:108px}.site-photo-gallery-rating__trend{height:260px}</style>
      <body class="cinematic-pilot">
      <section class="site-photo-gallery-rating" data-rating-lat="1" data-rating-lng="1" tabindex="0">
        <div>Rating</div><div class="site-photo-gallery-rating__score">Loading</div>
        <div class="site-photo-gallery-rating__trend"><p class="site-photo-gallery-rating__trend-title">Monthly Rating</p><div class="site-photo-gallery-rating__trend-chart"></div></div>
      </section><script src="/js/dive-site-rating-card.js"></script>` });
  });
  await page.goto('http://rating.test/');
  await expect(page.locator('.site-photo-gallery-rating__score')).toHaveAttribute('data-status', 'ready');
  const touch = Boolean(hasTouch);
  const card = page.locator('.site-photo-gallery-rating');
  const panel = page.locator('.site-photo-gallery-rating__trend');
  if (touch) await card.tap();
  else await card.hover();
  await expect(panel).toBeVisible();
  await page.evaluate(() => {
    const panel = document.querySelector('.site-photo-gallery-rating__trend');
    window.ratingCollapseFrames = [];
    panel.addEventListener('pointerup', () => {
      const start = performance.now();
      const sample = () => {
        const style = getComputedStyle(panel);
        const inset = style.clipPath.match(/inset\(([^)]+)\)/)?.[1].split(/\s+/);
        window.ratingCollapseFrames.push(inset ? parseFloat(inset[2] || inset[0]) : 0);
        if (performance.now() - start < 500) requestAnimationFrame(sample);
        else window.ratingCollapseSamplingDone = true;
      };
      sample();
    }, { capture:true, once:true });
  });
  const handle = await page.getByRole('button', { name:'Collapse monthly rating chart' }).boundingBox();
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, clientY) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints:type === 'touchEnd' ? [] : [{ x, y:clientY, id:1 }]
    });
    await send('touchStart', y);
    for (let step = 1; step <= 15; step++) await send('touchMove', y - 80 * step / 15);
    await send('touchEnd');
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps:15 });
    await page.mouse.up();
  }
  await page.waitForFunction(() => window.ratingCollapseSamplingDone);
  const frames = await page.evaluate(() => window.ratingCollapseFrames);
  expect(frames[0]).toBeCloseTo(80, 0);
  // Increasing bottom inset means the exposed height only shrinks, including cleanup.
  for (let index = 1; index < frames.length; index++) {
    expect(frames[index], `collapse frame ${index}`).toBeGreaterThanOrEqual(frames[index - 1] - 0.5);
  }
  await expect(panel).toBeHidden();
  if (!touch) {
    await page.mouse.move(x + 2, y - 80);
    await page.mouse.move(x - 2, y - 80);
    await expect(panel).toBeHidden();
    await page.mouse.move(370, 700);
    await card.hover();
    await expect(panel).toBeVisible();
  }
});


for (const theme of ['light', 'dark']) {
  test(`rating popup visibly blurs the background in ${theme} theme`, async ({ page, hasTouch }) => {
    await require('./support').emulateTransparency(page);
    const fs = require('node:fs');
    const path = require('node:path');
    const source = relative => fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
    await page.setViewportSize({ width:390, height:844 });
    await page.emulateMedia({ reducedMotion:'reduce' });
    await page.route('http://rating-glass.test/**', route => {
      const url = route.request().url();
      if (url.includes('dive-site-rating-card.js')) return route.fulfill({ contentType:'text/javascript', body:source('js/dive-site-rating-card.js') });
      if (url.includes('dive-experience-outlook-map.js')) return route.fulfill({ contentType:'text/javascript', body:'window.DiveAtlasDiveExperienceMap={createDataStore(){return {sample:async()=>({score:82,label:"Good"})}}}' });
      return route.fulfill({ contentType:'text/html', body:`
        <html data-theme="${theme}"><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${source('assets/seo.css')}</style><style>${source('assets/liquid-glass.css')}</style>
        <style>.site-photo-gallery-rating{position:absolute;top:100px;left:20px;width:220px;height:108px;container-type:inline-size}
        .site-photo-gallery-rating__trend{height:260px}
        .backing{position:absolute;top:208px;left:0;width:100%;height:1200px;background:repeating-linear-gradient(90deg,#102030 0 2px,#fff 2px 4px)}</style>
        <body class="cinematic-pilot"><section class="site-photo-gallery-rating" data-rating-lat="1" data-rating-lng="1" tabindex="0">
        <div>Rating</div><div class="site-photo-gallery-rating__score">Loading</div>
        <div class="site-photo-gallery-rating__trend"><p class="site-photo-gallery-rating__trend-title">Monthly Rating</p><div class="site-photo-gallery-rating__trend-chart"></div></div>
        </section><div class="backing"></div><script src="/js/dive-site-rating-card.js"></script></body></html>` });
    });
    await page.goto('http://rating-glass.test/');
    const card = page.locator('.site-photo-gallery-rating');
    const panel = page.locator('.site-photo-gallery-rating__trend');
    await expect(card.locator('.site-photo-gallery-rating__score')).toHaveAttribute('data-status', 'ready');
    if (hasTouch) await card.tap(); else await card.hover();
    await expect(panel.locator('svg')).toBeVisible();
    expect(await panel.evaluate(el => el.matches(':popover-open'))).toBe(true);
    const blurred = await panel.screenshot({ animations:'disabled' });
    await panel.evaluate(el => el.style.setProperty('backdrop-filter', 'none', 'important'));
    const unblurred = await panel.screenshot({ animations:'disabled' });
    // Computed backdrop-filter alone missed the original compositing failure.
    // Rendering the same fixed backing must actually produce different pixels.
    expect(blurred.equals(unblurred)).toBe(false);
    expect(unblurred.equals(await panel.screenshot({ animations:'disabled' }))).toBe(true);
    await panel.evaluate(el => el.style.removeProperty('backdrop-filter'));
    expect(blurred.equals(await panel.screenshot({ animations:'disabled' }))).toBe(true);
    const before = await panel.boundingBox();
    await page.evaluate(() => window.scrollBy(0, 25));
    await expect.poll(async () => (await panel.boundingBox()).y).toBeCloseTo(before.y - 25, 0);
  });
}

test('the intro leaves out the sentences the facts below already say', async ({ page }) => {
  const obis = 'The Ocean Biodiversity Information System (OBIS) has records of 20 species within about 2 km of the site.';
  const intro = summary => page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(), summary } }));
  // Written sentences stay; the category and access sentences go.
  await intro(`A sandy ledge. Example reef in Raja Ampat, Indonesia is a marine dive site with a reef. It is reached by boat. ${obis}`);
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('[data-seo-summary]')).toHaveText(`A sandy ledge. ${obis}`);
  // Nothing else to say: no intro at all, and the facts open the page.
  await page.unroute('**/data/dive-site-details/v1/*.json');
  await intro('Example reef is a dive site with a reef. It is a shore-entry dive.');
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('.facts-section')).toBeVisible();
  await expect(page.locator('.intro-details, [data-seo-summary]')).toHaveCount(0);
});

test('record evidence preserves multiple levels and unknown depths on shared pages', async ({ page }, testInfo) => {
  const notes = ['Recorded experience labels are source reports, not verified suitability.',
    'SSI snapshot: 26 m (maximum); snapshot date 2026-06-22; retrieval date unknown.',
    'Possible related record: 日本語の名前; 37 m (unknown). Shared identity has not been established. These records remain separate.'];
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(),
    difficulty:'Beginner | Advanced | Expert', evidence_notes:notes,
    observations:[{ depths:[{ value:26, meaning:'unknown' }, { value:26, meaning:'maximum' }, { value:37, meaning:'unknown' }] }] } }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('.fact').filter({ has:page.locator('dt', { hasText:'Level' }) })).toContainText('Beginner | Advanced | Expert');
  await expect(page.locator('.record-evidence')).toContainText('remain separate');
  await expect(page.locator('.fact-grid')).toContainText('26 m From third-party records. The source does not say whether this is the maximum depth or the usual dive depth.; 26 m (maximum); 37 m From third-party records. The source does not say whether this is the maximum depth or the usual dive depth.');
  await expect(page.locator('.record-evidence')).toContainText('retrieval date unknown');
  await expect(page.locator('.record-evidence')).toHaveCSS('overflow-wrap', 'anywhere');
  await expect(page.locator('.fact-grid [data-depth-min="26"]')).toHaveCount(2);
  const depthInfo = page.getByRole('button', { name:'About this depth' }).first();
  const depthNote = page.locator('.depth-meaning-unknown').first();
  await expect(depthNote).toBeHidden();
  const gridBefore = await page.locator('.fact-grid').boundingBox();
  await depthInfo.click();
  await expect(depthNote).toBeVisible();
  await expect(depthNote).toHaveCSS('backdrop-filter', 'blur(20px) saturate(1.8) brightness(1.08)');
  await expect(depthNote).toHaveCSS('background-color', 'color(srgb 1 1 1 / 0.92)');
  expect((await page.locator('.fact-grid').boundingBox()).height).toBe(gridBefore.height);
  await expect(depthInfo.locator('.note-icon')).toHaveCount(1);
  await expect(depthNote).toHaveAttribute('role', 'tooltip');
  await expect(depthInfo).toHaveAttribute('aria-expanded', 'true');
  await depthInfo.focus();
  await page.keyboard.press('Escape');
  await expect(depthNote).toBeHidden();
  const disclosure = page.locator('.record-evidence-body');
  const trigger = page.locator('.record-evidence-trigger');
  await expect(disclosure).toHaveCount(1);
  await expect(page.locator('.data-note')).toHaveCount(0);
  await expect(trigger).toHaveText('Sources and notes · unresolved records');
  await expect(disclosure.locator('.record-evidence-summary')).toContainText('Check local guidance before diving.');
  await expect(disclosure.locator('.record-evidence-summary')).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.record-evidence-summary')).toContainText('kept separate');
  await expect(disclosure.locator('.record-evidence-notes')).toBeHidden();
  await expect(disclosure.locator('.source-section')).toHaveCount(1);
  await expect(disclosure.locator('.source-list')).toBeHidden();
  await trigger.click();
  await expect(disclosure.locator('.record-evidence-notes')).toBeHidden();
  await disclosure.locator('.record-evidence-metadata > summary').click();
  await expect(disclosure.locator('.record-evidence-notes')).toBeVisible();
  await expect(disclosure.locator('.source-list')).toBeVisible();
  await expect(disclosure.locator('.source-list a')).toHaveAttribute('href', 'https://example.com/source');
  await expect(disclosure.locator('.record-evidence-summary')).toBeVisible();
  await page.evaluate(() => document.documentElement.lang = 'zh');
  await expect(trigger).toContainText('查看来源');
  await expect(disclosure.locator('.record-evidence-notes')).toContainText('经验等级来自来源记录');
  await expect(disclosure.locator('.record-evidence-notes')).toContainText('2026-06-22');
  await expect(disclosure.locator('.record-evidence-notes')).not.toContainText('Recorded experience labels are source reports');
  await expect(page.locator('.depth-meaning-unknown').first()).toHaveText('来自第三方记录。来源未说明这是最大深度，还是通常的潜水深度。');
  await expect(page.locator('.record-evidence-summary')).toContainText('尚未确认');
  await page.locator('.record-evidence').scrollIntoViewIfNeeded();
  await page.screenshot({ path:testInfo.outputPath('record-evidence.png'), fullPage:true });
  await page.evaluate(() => localStorage.setItem('diveatlas-length-unit', 'ft'));
  await page.reload();
  await expect(page.locator('.fact-grid')).toContainText('85 ft From third-party records. The source does not say whether this is the maximum depth or the usual dive depth.; 85 ft (maximum); 121 ft From third-party records. The source does not say whether this is the maximum depth or the usual dive depth.');
});

test('legacy indexed pages show the same uncertainty and never retain a Beginner-only badge', async ({ page }) => {
  const id = '40f5a479-c6e6-4cf3-9d78-4eb3a046f30a';
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{
    ...record(id), difficulty:'Beginner | Advanced | Expert',
    evidence_notes:['Recorded labels are not verified suitability.', 'Possible related record; identity remains unresolved.'],
    observations:[{ depths:[{ value:26, meaning:'maximum' }] }]
  } }));
  await page.route('**/legacy-record.html', route => route.fulfill({ contentType:'text/html', body:`
    <main data-site-id="${id}"><section class="facts-section"><dl class="fact-grid">
      <div class="fact"><dt>Difficulty</dt><dd>Beginner</dd></div>
      <div class="fact"><dt>Recorded depth</dt><dd data-depth-min="26" data-depth-max="26">26 m</dd></div>
    </dl></section></main><script type="module">
      import { enhanceRecordedEvidence } from '/js/dive-site-record-evidence.js';
      enhanceRecordedEvidence();
    </script>` }));
  await page.goto('/legacy-record.html');
  await expect(page.locator('.record-evidence')).toContainText('identity remains unresolved');
  await expect(page.locator('.fact-grid')).toContainText('Beginner | Advanced | Expert');
  await expect(page.locator('.fact-grid')).toContainText('26 m (maximum)');
});

test('confirmed identity aliases remain searchable and are excluded from recommendations', async ({ page }) => {
  const alias = { ...record(SECOND, '日本語の名前') }; // Older catalogs may omit canonical metadata.
  const current = { ...record(), canonical_id:FIRST, identity_status:'confirmed', identity_members:[FIRST, SECOND], aliases:'日本語の名前' };
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:current }));
  await page.route('**/data/dive-site-details/v2/recommendations.json', route => route.fulfill({ json:{
    schema:'dive-site-recommendations-v1', sites:[{ ...current, features:['reef'] }, { ...alias, features:['reef'] }]
  } }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('#site-title')).toHaveText('Example reef');
  await expect(page.locator('[data-recommendation-card]')).toHaveCount(0);
  await page.locator('#seoSiteSearchInput').fill('日本語の名前');
  await expect(page.locator('#seoSiteSearchResultsScroll')).toContainText('Example reef');
  await page.locator('#seoSiteSearchFilterToggle').click();
  await page.locator('#seoSiteSearchDifficultyPicker').click();
  await page.locator('#seoSiteSearchDifficultyPickerOptions').getByRole('option', { name:'Advanced', exact:true }).click();
  await expect(page.locator('#seoSiteSearchResultsScroll')).toContainText('Example reef');
});


test('generated Antonio profiles retain recorded labels and uncertainty without JavaScript', async ({ page }) => {
  await page.route('**/*.js*', route => route.abort());
  // Only the server-rendered text matters here; remote photos and fonts would
  // tie the page's load event to the CDN.
  await page.route('https://**', route => route.abort());
  await page.goto('/dive-sites/antonio-gaudi/index.html');
  await expect(page.locator('.fact-grid')).toContainText('Beginner | Advanced | Expert');
  await expect(page.locator('.record-evidence')).toContainText('These records remain separate');
  await page.goto('/dive-sites/site-89ebb901-okinawa-japan/index.html');
  await expect(page.locator('h1')).toHaveText('アントニオガウデイ');
  await expect(page.locator('.fact-grid')).toContainText('37 m (unknown)');
  await expect(page.locator('.record-evidence')).toContainText('Shared site or route identity has not been established');
});


test('confirmed old UUID links render the canonical identity and survive reload', async ({ page }) => {
  const canonical = { ...record(FIRST, 'Canonical reef'), canonical_id:FIRST,
    identity_status:'confirmed', identity_members:[FIRST, SECOND], aliases:'日本語の名前',
    evidence_notes:['Confirmed shared identity. Retained source records disagree on maximum depth.'] };
  await page.route('**/data/dive-site-details/v1/*.json', route => {
    const id = route.request().url().includes(SECOND) ? SECOND : FIRST;
    return route.fulfill({ json:{ ...canonical, site_id:id } });
  });
  await page.goto(`/dive-site.html?id=old-name-${SECOND}&language=ja#sources`);
  await expect(page.locator('#site-title')).toHaveText('Canonical reef');
  await expect(page.locator('main')).toHaveAttribute('data-site-id', FIRST);
  await expect(page).toHaveURL(new RegExp(`canonical-reef-${FIRST}.*language=ja#sources$`));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(FIRST));
  await expect(page.locator('.site-photo-gallery-map__cta')).toHaveAttribute('href', new RegExp(FIRST));
  await page.reload();
  await expect(page.locator('#site-title')).toHaveText('Canonical reef');
  await expect(page.locator('.record-evidence')).toContainText('Retained source records');
});

test('indexed pages refresh existing evidence and remove confirmed identities from old recommendation links', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{
    ...record(SECOND, 'Canonical reef'), canonical_id:FIRST, identity_status:'confirmed', identity_members:[FIRST, SECOND],
    identity_urls:['/dive-sites/canonical-reef/', '/dive-sites/old-alias/'],
    evidence_notes:['Confirmed shared identity; category references from both records retained.'],
    sources:[['Source A', 'https://example.com/a'], ['Source B', 'https://example.com/b']],
    observations:[{ depths:[{ value:26, meaning:'maximum' }, { value:18, meaning:'typical' }] }]
  } }));
  await page.route('**/old-alias/index.html', route => route.fulfill({ contentType:'text/html', body:`
    <link rel="canonical" href="https://diveatlas.site/dive-sites/old-alias/">
    <main class="detail-page" data-site-id="${SECOND}"><section class="facts-section"><dl class="fact-grid">
      <div class="fact"><dt>Recorded experience levels</dt><dd>Beginner</dd></div>
      <div class="fact"><dt>Source-reported depths</dt><dd>26 m</dd></div></dl></section>
      <section class="record-evidence"><h2>Source evidence and uncertainty</h2><ul><li>Old candidate decision</li></ul></section>
      <section class="source-section"><h2>Sources</h2><ul><li><a href="https://www.openstreetmap.org/">OSM</a></li></ul></section></main>
    <aside class="site-recommendations"><ul>
      <li><a href="/dive-sites/canonical-reef/">Canonical</a></li>
      <li><a href="/dive-sites/old-alias/">Alias</a></li>
      <li><a href="/dive-site.html?id=old-name-${FIRST}">Old UUID</a></li>
      <li><a href="/dive-sites/distinct-reef/">Distinct site</a></li></ul></aside>
    <script type="module">import { enhanceRecordedEvidence } from '/js/dive-site-record-evidence.js'; enhanceRecordedEvidence();</script>` }));
  await page.goto('/old-alias/index.html');
  await expect(page.locator('.record-evidence')).toContainText('Confirmed shared identity');
  await expect(page.locator('.record-evidence')).not.toContainText('Old candidate');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(FIRST));
  await expect(page.locator('.source-section a')).toHaveCount(2);
  await expect(page.locator('.source-section')).not.toContainText('OSM');
  await expect(page.locator('.fact-grid')).toContainText('26 m (maximum); 18 m (typical)');
  await expect(page.locator('.site-recommendations a')).toHaveText(['Distinct site']);
  await page.evaluate(() => {
    const item = document.createElement('li');
    item.innerHTML = '<a href="/dive-sites/old-alias/">Late alias</a>';
    document.querySelector('.site-recommendations ul').append(item);
  });
  await expect(page.locator('.site-recommendations a')).toHaveText(['Distinct site']);
});

test('unavailable evidence keeps server-rendered provenance intact', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ status:404 }));
  await page.goto('/dive-sites/antonio-gaudi/index.html');
  await expect(page.locator('.record-evidence')).toContainText('257960');
  await expect(page.locator('.fact-grid')).toContainText('Beginner | Advanced | Expert');
  await expect(page.locator('.source-section')).toContainText('SSI');
});


test('candidate metadata cannot redirect an old UUID to a canonical identity', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{
    ...record(SECOND, 'Unresolved candidate'), canonical_id:FIRST, identity_members:[FIRST, SECOND],
    identity_status:'candidate'
  } }));
  await page.goto(`/dive-site.html?id=${SECOND}`);
  await expect(page.locator('h1')).toHaveText('Unable to load this dive site');
  await expect(page).toHaveURL(new RegExp(SECOND));
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});


test('mobile search reserves the drag handle area for short and scrollable suggestion lists', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.addInitScript(() => {
    window.DIVE_ATLAS_SEO_SEARCH_CATALOG = Array.from({ length:40 }, (_, index) => ({
      name:`Known reef ${index}`, site_id:'1a532e42-9890-4ea9-b239-0f5fbb836317',
      lat:-0.55, lon:130.7, country:'Indonesia', difficulty:'Advanced', features:['reef']
    }));
  });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  for (const width of [320, 393]) {
    await page.setViewportSize({ width, height:650 });
    for (const filters of [false, true]) {
      for (const query of ['Unlisted reef', 'Known reef']) {
        if (!await page.locator('#seoSiteSearchInput').isVisible()) await page.locator('#seoSiteSearchToggle').click();
        await page.locator('#seoSiteSearchInput').fill(query);
        const toggle = page.locator('#seoSiteSearchFilterToggle');
        if ((await toggle.getAttribute('aria-expanded') === 'true') !== filters) await toggle.click();
        await page.locator('#seoSiteSearchResultsScroll').evaluate(element => { element.scrollTop = element.scrollHeight; });
        const suggestion = page.locator('.dive-search-suggestion-button');
        await expect(suggestion).toBeVisible();
        const buttonBox = await suggestion.boundingBox();
        const handleBox = await page.locator('#seoSiteSearchResultsHandle').boundingBox();
        expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(handleBox.y);
        await suggestion.click();
        await expect(page.locator('#siteSuggestionName')).toHaveValue(query);
        await page.keyboard.press('Escape');
        await expect(page.locator('#siteSuggestionModal')).toBeHidden();
      }
    }
  }
});

test('mobile search handle still dismisses with an upward drag and keyboard activation', async ({ page }) => {
  await page.setViewportSize({ width:393, height:650 });
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.addInitScript(() => { window.DIVE_ATLAS_SEO_SEARCH_CATALOG = [{ name:'Known reef', features:[] }]; });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.locator('#seoSiteSearchInput').fill('Unlisted reef');
  // The first use loads the search data; the panel takes its height once the results are in.
  await expect(page.locator('.dive-search-suggestion-button')).toBeVisible({ timeout:15000 });
  const handle = page.locator('#seoSiteSearchResultsHandle');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 85, { steps:8 });
  await page.mouse.up();
  await expect(page.locator('#seoSiteSearchResults')).toBeHidden();
  await page.locator('#seoSiteSearchInput').fill('Unlisted reef');
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#seoSiteSearchResults')).toBeHidden();
});


test('record field labels follow persisted and changed language after evidence refresh', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('global-coral-map-lang', 'zh'));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(),
    evidence_notes:['Recorded experience labels are source reports, not verified suitability.'],
    observations:[{ depths:[{ value:25, meaning:'unknown' }] }] } }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const depth = page.locator('[data-record-field="depth"] dt');
  const experience = page.locator('[data-record-field="difficulty"] dt');
  await expect(depth).toHaveText('深度');
  await expect(experience).toHaveText('等级');
  await page.locator('#seoLanguageSelect').selectOption('en', { force:true });
  await expect(depth).toHaveText('Depth');
  await expect(experience).toHaveText('Level');
  await page.locator('#seoLanguageSelect').selectOption('zh', { force:true });
  await expect(depth).toHaveText('深度');
  await expect(experience).toHaveText('等级');
});

test('getting there lists two airports, the rest tucked away, with directions', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const section = page.locator('main > .site-plan > .site-airports');
  await expect(section.locator('h2')).toHaveText('Getting there');
  const items = section.locator('.site-airports__item');
  await expect(section.locator(':scope > .site-airports__list > li')).toHaveCount(2);
  const more = section.locator('.site-airports__more');
  await expect(more.locator('summary')).toHaveText('More airports');
  await expect(items.last()).toBeHidden();
  await more.locator('summary').click();
  await expect(items.first().locator('.site-airports__meta')).toHaveText('RJM · Waisai, Indonesia');
  // Raja Ampat (-0.55, 130.7): Waisai and Sorong nearby, Ambon as the closest major airport.
  await expect(items.first()).toHaveAttribute('data-iata', 'RJM');
  await expect(items.first().locator('.site-airports__place')).toHaveText('Waisai, Indonesia');
  await expect(items.first().locator('.site-airports__distance')).toHaveText(/^\d+ km$/);
  const major = items.last();
  await expect(major).toHaveAttribute('data-iata', 'AMQ');
  await expect(major.locator('.site-airports__major')).toHaveText('Major airport');
  await expect(items.first().getByRole('link', { name:'Directions' })).toHaveAttribute('href',
    /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=-0\.4\d+%2C130\.7\d+&destination=-0\.55%2C130\.7$/);
  await expect(section.locator('.site-airports__source a')).toHaveAttribute('href', 'https://ourairports.com/data/');
  expect(await section.evaluate(node => node.parentElement.matches('main > .site-plan') &&
    node.parentElement.nextElementSibling?.matches('.record-evidence, .source-section, .data-note'))).toBe(true);
  expect(await page.locator('.site-airports').count()).toBe(1);

  await page.locator('#seoLanguageSelect').selectOption('ja', { force:true });
  await expect(section.locator('h2')).toHaveText('アクセス');
  await expect(items.first().locator('.site-airports__place')).toHaveText('Waisai, インドネシア');
  await expect(major.locator('.site-airports__major')).toHaveText('主要空港');
  await expect(items.first().locator('.site-airports__name')).toHaveText('Marinda Airport');
});

test('nearest airports stay hidden when the airport list cannot load', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/datasets/airports.json*', route => route.fulfill({ status:503, body:'Unavailable in test' }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('main .facts-section')).toBeVisible();
  await page.waitForResponse(response => response.url().includes('/datasets/airports.json'));
  await page.waitForTimeout(300);
  await expect(page.locator('.site-airports')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A stand-in for the EOT20 runtime: a semidiurnal tide in Raja Ampat's time zone.
const TIDE_RUNTIME_STUB = `
const wave = time => 0.8 * Math.cos(2 * Math.PI * (time - Date.UTC(2026, 0, 1, 3)) / (12.42 * 3600000));
export async function predictAt(lat, lon, now) {
  return { level_m: wave(now), rising: wave(now + 900000) > wave(now), timezone: 'Asia/Jayapura', series: [], extrema: [] };
}
export async function getTideSeries(lat, lon, start, hours) {
  const series = [];
  for (let time = start; time <= start + hours * 3600000; time += 600000) series.push({ time_utc: time, level_m: wave(time) });
  return series;
}`;

// Headings whose (i) is not beside, and centred on, their last line of text.
const offCentreInfoButtons = page => page.evaluate(() => [...document.querySelectorAll('main :is(h2, h3) + .info-button')]
  .filter(node => node.getClientRects().length).map(node => {
    const range = document.createRange();
    range.selectNodeContents(node.previousElementSibling);
    const line = [...range.getClientRects()].filter(rect => rect.width).pop(), own = node.getBoundingClientRect();
    return [node.previousElementSibling.textContent, Math.abs(own.top + own.height / 2 - line.top - line.height / 2) <= 1,
      own.left >= line.right && own.right <= document.documentElement.clientWidth];
  }).filter(([, centred, beside]) => !centred || !beside));

// 07:25 on 23 December in Raja Ampat: the day's first high is at 00:30, hard
// against the chart's left edge.
const TIDE_NOW = new Date('2026-12-22T22:25:00Z');

// What is wrong with the tide labels at the current width, one line a fault.
const labelFaults = (chart, width) => chart.evaluate((svg, width) => {
  const frame = svg.getBoundingClientRect();
  const marks = [...svg.querySelectorAll('.site-tides__mark')].map(mark => ({ text:mark.textContent, box:mark.getBoundingClientRect() }));
  const faults = [];
  if (Math.abs(svg.viewBox.baseVal.width - frame.width) > 1) faults.push(`${width}px: viewBox ${svg.viewBox.baseVal.width} for a ${frame.width}px chart`);
  marks.forEach(({ text, box }, index) => {
    const out = Math.max(frame.left - box.left, box.right - frame.right, frame.top - box.top, box.bottom - frame.bottom);
    if (out > 0.5) faults.push(`${width}px: "${text}" leaves the chart by ${out.toFixed(1)}px`);
    for (const other of marks.slice(index + 1)) {
      const x = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
      const y = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
      if (x > 0.5 && y > 0.5) faults.push(`${width}px: "${text}" overlaps "${other.text}"`);
    }
  });
  return marks.length ? faults : [`${width}px: no labels`];
}, width);

async function expectTidyLabels(page, chart) {
  for (const width of [320, 390, 761, 1280]) {
    await page.setViewportSize({ width, height:900 });
    await expect.poll(() => labelFaults(chart, width)).toEqual([]);
  }
}

test('tide labels stay inside the chart and apart in a wide font', async ({ page }) => {
  await page.clock.setFixedTime(TIDE_NOW);
  // Wider than any fallback a visitor is likely to get, on every platform.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '.site-tides__mark text { font-family: Verdana, "DejaVu Sans", sans-serif !important; letter-spacing: .12em; }';
    document.head.append(style);
  }));
  await page.route('**/js/tides/runtime.js', route => route.fulfill({ contentType:'text/javascript', body:TIDE_RUNTIME_STUB }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await page.getByText('Next 2 days').click();
  const charts = page.locator('.site-tides__chart > svg');
  await expect(charts).toHaveCount(3);
  for (const index of [0, 1, 2]) await expectTidyLabels(page, charts.nth(index));
});

test('tides draw today and tuck the next two days away', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(TIDE_NOW);
  await page.route('**/js/tides/runtime.js', route => route.fulfill({ contentType:'text/javascript', body:TIDE_RUNTIME_STUB }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const section = page.locator('main > .site-plan > .site-tides');
  await expect(section.locator('h2')).toHaveText('Tides');
  await expect(section.locator('.site-tides__now')).toHaveText(/^Now[+-]\d\.\d\d m(Rising|Falling)$/);
  const chart = section.getByRole('img', { name:/^Tides: (High|Low) tide \d\d:\d\d.* [+-]0\.\d\d m/ });
  await expect(chart.locator('.site-tides__curve')).toHaveCount(1);
  await expect(chart.locator('.site-tides__sea-level')).toHaveCount(1);
  await expect(chart.locator('.site-tides__dot')).toHaveCount(1);
  expect(await chart.locator('.site-tides__mark').count()).toBeGreaterThanOrEqual(3);
  const days = section.locator('.site-tides__day');
  await expect(days).toHaveCount(2);
  await expect(days.first()).toBeHidden();
  const before = await chart.boundingBox();
  await section.getByText('Next 2 days').click();
  await expect(days.nth(0).locator('.site-tides__day-name')).toHaveText('Tomorrow');
  for (let index = 0; index < 2; index += 1) {
    const day = days.nth(index).getByRole('img', { name:/: (High|Low) tide \d\d:\d\d.* [+-]0\.\d\d m/ });
    await expect(day.locator('.site-tides__curve')).toHaveCount(1);
    await expect(day.locator('.site-tides__sea-level')).toHaveCount(1);
    await expect(day.locator('.site-tides__dot')).toHaveCount(0);
    await expect.poll(() => day.locator('.site-tides__mark').count()).toBeGreaterThanOrEqual(3);
    const look = await day.locator('.site-tides__curve').evaluate(path => [getComputedStyle(path).strokeWidth,
      getComputedStyle(path).strokeDasharray]);
    expect(look).toEqual(['1.5px', 'none']);
    // One time width for all three days.
    expect(Math.abs((await day.boundingBox()).width - before.width)).toBeLessThanOrEqual(1);
  }
  // Today stays where and as it was.
  const after = await chart.boundingBox();
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  await expect(section.locator('.site-tides__zone')).toHaveText('UTC+09:00');
  await expect(section.locator('.site-tides__source a')).toHaveAttribute('href', 'https://doi.org/10.17882/79489');
  // One row with Getting there, above the evidence, in either load order.
  await expect(page.locator('main > .site-plan > section')).toHaveClass([/site-tides/, /site-airports/]);
  expect(await page.locator('.site-tides').count()).toBe(1);
  // Labels stay inside the chart and apart, down to a 320px screen.
  await expectTidyLabels(page, chart);
  for (const width of [320, 761, 1280]) {
    await page.setViewportSize({ width, height:900 });
    const [tides, airports] = await page.locator('main > .site-plan > section').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    if (width >= 761) {
      expect(Math.abs(tides.top - airports.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(tides.height - airports.height)).toBeLessThanOrEqual(1);
      const [left, right] = await page.locator('.site-plan h2').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      expect(Math.abs(left - right)).toBeLessThanOrEqual(4);
    } else expect(airports.top).toBeGreaterThanOrEqual(tides.bottom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }

  await page.locator('#seoLanguageSelect').selectOption('ja', { force:true });
  await expect(section.locator('h2')).toHaveText('潮汐');
  await expect(section.locator('.site-tides__more summary')).toHaveText('今後2日間');
  await expect(days.nth(0).locator('svg')).toHaveAttribute('aria-label', /: (満潮|干潮) /);
  await expect(section.locator(':scope > .site-tides__chart > svg')).toHaveAttribute('aria-label', /^潮汐: (満潮|干潮)/);
  await expect(section.locator('.site-tides__note')).toContainText('現地時間');
  // The disclosure stays open across the redraw.
  await expect(days.first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('tides stay hidden where the tide model has no prediction', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let loaded = false;
  await page.route('**/js/tides/runtime.js', route => {
    loaded = true;
    return route.fulfill({ contentType:'text/javascript', body:'export async function predictAt() { return null; } export async function getTideSeries() { return null; }' });
  });
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('main .facts-section')).toBeVisible();
  await expect.poll(() => loaded).toBe(true);
  await page.waitForTimeout(300);
  await expect(page.locator('.site-tides')).toHaveCount(0);
  expect(errors).toEqual([]);
});

const speciesPhoto = name => ({ src:`https://upload.wikimedia.org/${name}.jpg`, width:500, height:333, title:`${name} photo`,
  creator:'A diver', source_page:`https://commons.wikimedia.org/wiki/File:${name}.jpg`, license:'CC BY 4.0', license_url:'https://creativecommons.org/licenses/by/4.0' });
const SPECIES_INDEX = { schema:'site-species-shards-v1', source:{ fetched:'2026-12-19', year:'2005', radius_km:10 },
  species:Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six'].map(slug => [slug, { name:`Species ${slug}`, photo:speciesPhoto(slug) }])) };
const speciesEntries = count => Object.keys(SPECIES_INDEX.species).slice(0, count).map((slug, index) => [slug, 60 - index, ...(index ? [] : [[3, 4]])]);
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function mockSpecies(page, sites, { gate, failPhoto } = {}) {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.route('**/datasets/site-species/index.json*', route => route.fulfill({ json:SPECIES_INDEX }));
  await page.route('**/datasets/site-species/1a.json*', async route => {
    await gate;
    await route.fulfill({ json:{ schema:'site-species-shards-v1', sites } });
  });
  await page.route('https://upload.wikimedia.org/**', route => route.request().url().endsWith(`${failPhoto}.jpg`)
    ? route.fulfill({ status:404, body:'' }) : route.fulfill({ contentType:'image/png', body:PIXEL }));
}
const speciesSection = page => page.locator('main .site-species');
const followsFacts = page => page.evaluate(() => document.querySelector('main > .facts-section')?.nextElementSibling?.classList.contains('site-species'));

test('marine life sits directly after the facts with four species, the rest and the credits tucked away', async ({ page }) => {
  await mockSpecies(page, { [FIRST]:speciesEntries(6) }, { failPhoto:'two' });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const section = speciesSection(page);
  await expect(section.locator('h2')).toHaveText('Marine life recorded nearby');
  await expect(section.locator(':scope > ul > li')).toHaveCount(4);
  await expect(section.locator('.site-species-more li')).toHaveCount(2);
  await expect(section.locator('.site-species-more li').first()).toBeHidden();
  await expect.poll(() => followsFacts(page)).toBe(true);
  await expect(page.locator('main > .monthly-conditions-section')).toHaveCount(1);
  await expect.poll(() => followsFacts(page)).toBe(true);
  await expect(section.locator('li').first()).toContainText('Most sightings: March–April');
  await expect(section.locator('li').first()).toContainText('Sighted on 60 days');
  await section.locator('.site-species-more > summary').click();
  await expect(section.locator('.site-species-more li').first()).toBeVisible();
  await section.locator('h2 + .info-button').click();
  await expect(section.locator('.site-species-credits li')).toHaveCount(6);
  await expect(section.locator('.site-species-credits li').first()).toContainText('one photo · A diver · Wikimedia Commons · CC BY 4.0');
  // The failed photo leaves the plain block at the same size.
  const blocks = section.locator(':scope > ul > li .site-species-item__photo');
  await blocks.nth(1).scrollIntoViewIfNeeded();
  await expect(blocks.nth(1).locator('img')).toHaveCount(0);
  const [first, failed] = [await blocks.nth(0).boundingBox(), await blocks.nth(1).boundingBox()];
  expect(Math.abs(first.height - failed.height)).toBeLessThan(1);
  await page.keyboard.press('Escape');
  // The whole item is the link.
  await page.route('**/species/one/', route => route.fulfill({ contentType:'text/html', body:'<h1>One</h1>' }));
  await section.locator('li').first().locator('.site-species-item__photo').click({ force:true });  // the stretched link covers it
  await expect(page).toHaveURL(/\/species\/one\/$/);
});

test('marine life columns follow the species count and nothing scrolls sideways at 320px', async ({ page }) => {
  for (const [count, columns] of [[1, 2], [2, 2], [3, 3], [6, 4]]) {
    await page.unrouteAll({ behavior:'ignoreErrors' });
    await page.route('https://**', route => route.abort());
    await page.route('**/data/**', route => route.fulfill({ status:404, body:'Unavailable in test' }));
    await mockSpecies(page, { [FIRST]:speciesEntries(count) });
    const width = page.viewportSize().width;
    await page.goto(`/dive-site.html?id=${FIRST}`);
    const list = speciesSection(page).locator(':scope > ul');
    await expect(list.locator('li')).toHaveCount(Math.min(count, 4));
    const tracks = () => list.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
    await expect.poll(tracks).toBe(width > 760 ? columns : count < 3 ? 1 : 2);
    if (count < 3) {
      const [image, name] = [await list.locator('.site-species-item__photo').first().boundingBox(), await list.locator('h3').first().boundingBox()];
      expect(image.width).toBeCloseTo(132, 0);
      expect(name.x - image.x - image.width).toBeCloseTo(16, 0);
    }
  }
  await page.setViewportSize({ width:320, height:800 });
  await speciesSection(page).locator('h2 + .info-button').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// Month labels that leave their strip or touch a neighbour.
const monthFaults = page => page.evaluate(() => [...document.querySelectorAll('.site-species-months')]
  .filter(strip => strip.clientWidth).flatMap((strip, card) => {
    const frame = strip.getBoundingClientRect();
    const shown = [...strip.querySelectorAll('b')].filter(node => getComputedStyle(node).visibility === 'visible');
    const boxes = shown.map(node => node.getBoundingClientRect());
    return boxes.flatMap((box, index) => {
      const faults = [];
      if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5) faults.push(`card ${card}: month ${index + 1} leaves the strip`);
      if (index && box.left < boxes[index - 1].right) faults.push(`card ${card}: months ${index} and ${index + 1} touch at ${frame.width}px`);
      return faults;
    });
  }));

test('nearby species show their months: a strip, a conclusion and one legend', async ({ page }) => {
  const entries = [['one', 60, [10], 4095], ['two', 59, [3, 4], 0b000000111100], ['three', 58, 0, 0b111111110111],
    ['four', 57], ['five', 56, null, 0b11111]];
  await mockSpecies(page, { [FIRST]:entries });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const cards = speciesSection(page).locator('.site-species-item');
  await expect(cards).toHaveCount(5);
  const states = index => cards.nth(index).locator('.site-species-months > span')
    .evaluateAll(cells => cells.map(cell => cell.dataset.state[0]).join(''));
  expect(await states(0)).toBe('rrrrrrrrrbrr');
  expect(await states(1)).toBe('nnbbrrnnnnnn');
  expect(await states(2)).toBe('rrrnrrrrrrrr');
  await expect(cards.nth(0).locator('.site-species-item__season')).toHaveText('Recorded all year, most in October');
  await expect(cards.nth(1).locator('.site-species-item__season')).toHaveText('Most sightings: March–April');
  await expect(cards.nth(2).locator('.site-species-item__season')).toHaveText('Sighted in most months');
  await expect(cards.nth(3).locator('.site-species-months')).toHaveCount(0);
  await expect(cards.nth(3)).toContainText('Sighted on 57 days');
  await expect(cards.nth(1).getByRole('img')).toHaveAttribute('aria-label', 'Recorded in: March–June. Most sightings: March–April');
  expect(await cards.nth(1).locator('.site-species-months > span[aria-hidden="true"]').count()).toBe(12);
  const order = await cards.nth(1).locator('.site-species-item__text > *').evaluateAll(nodes => nodes.map(node => node.className || node.tagName));
  expect(order).toEqual(['H3', 'site-species-months', 'site-species-item__season', 'site-species-item__days']);
  const legend = speciesSection(page).locator('.site-species-legend');
  await expect(legend).toHaveText(/No records\s*Recorded\s*Most sightings/);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    const looks = await cards.nth(1).locator('.site-species-months i').evaluateAll(cells => [0, 2, 4].map(index => {
      const style = getComputedStyle(cells[index]);
      return `${style.backgroundColor} ${style.borderTopWidth} ${style.height}`;
    }));
    expect(new Set(looks).size).toBe(3);
  }
  await speciesSection(page).locator('.site-species-more > summary').click();
  for (const language of ['en', 'zh', 'ru']) {
    await changeLanguage(page, language);
    for (const width of [320, 390, 760, 761, 1280]) {
      await page.setViewportSize({ width, height:900 });
      expect(await monthFaults(page), `${language} ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  }
  // A narrow strip numbers the odd months only, in a wider font too; the
  // letters and the text for screen readers stay complete.
  const numbered = () => cards.nth(0).locator('.site-species-months b').evaluateAll(nodes =>
    nodes.filter(node => getComputedStyle(node).visibility === 'visible').map(node => node.textContent).join(' '));
  await changeLanguage(page, 'zh');
  await page.addStyleTag({ content:'.site-species-months b { font-family: Verdana, "DejaVu Sans", sans-serif !important; }' });
  await page.setViewportSize({ width:320, height:900 });
  expect(await numbered()).toBe('1 3 5 7 9 11');
  expect(await monthFaults(page)).toEqual([]);
  await expect(cards.nth(0).getByRole('img')).toHaveAttribute('aria-label', /一月–十二月|全年/);
  await changeLanguage(page, 'en');
  expect(await numbered()).toBe('J F M A M J J A S O N D');
  await changeLanguage(page, 'zh');
  await page.setViewportSize({ width:1280, height:900 });
  expect(await numbered()).toBe('1 2 3 4 5 6 7 8 9 10 11 12');
  await expect(cards.nth(0).locator('.site-species-item__season')).toHaveText('全年都有记录，十月最多');
  await expect(cards.nth(0).locator('.site-species-months b').nth(11)).toHaveText('12');
  await expect(legend).toHaveText(/无记录\s*有记录\s*目击最多/);
});

test('the description and the marine life note fill their card', async ({ page }) => {
  await mockSpecies(page, { [FIRST]:speciesEntries(3) });
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:{ ...record(),
    summary:'A long description of the reef, its walls and its channels. '.repeat(12) } }));
  await page.route('https://upload.wikimedia.org/**', route => route.fulfill({ contentType:'image/png', body:PIXEL }));
  await page.route('https://thumb.wikimedia.org/**', route => route.fulfill({ contentType:'image/png', body:PIXEL }));
  for (const url of [`/dive-site.html?id=${FIRST}`, '/dive-sites/south-kri/']) {
    // The committed page uses the real species list.
    if (url.startsWith('/dive-sites/')) await page.unroute('**/datasets/site-species/index.json*');
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height:900 });
      await page.goto(url);
      await expect(speciesSection(page).locator('.site-species-list').first()).toBeVisible();
      // How far each stops short of its card's content box, and past it.
      const short = await page.evaluate(() => {
        const inner = node => {
          const box = node.getBoundingClientRect(), style = getComputedStyle(node);
          return { left:box.left + parseFloat(style.paddingLeft), right:box.right - parseFloat(style.paddingRight) };
        };
        const facts = inner(document.querySelector('main > .facts-section'));
        const intro = document.querySelector('main > .intro-details, main > .site-intro-detail');
        const summary = intro.querySelector('[data-seo-summary]');
        const card = inner(document.querySelector('.site-species'));
        return { intro:inner(intro).right - facts.right,
          text:summary.getBoundingClientRect().right - facts.right,
          overflow:document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(Math.abs(short.intro), `${url} ${width}`).toBeLessThanOrEqual(1);
      // The text wraps within a word of the edge.
      expect(short.text, `${url} ${width}`).toBeLessThanOrEqual(1);
      expect(short.text, `${url} ${width}`).toBeGreaterThan(-90);
      expect(short.overflow).toBeLessThanOrEqual(0);
    }
  }
});

test('a shard without recorded months shows no strip and no legend', async ({ page }) => {
  await mockSpecies(page, { [FIRST]:speciesEntries(3) });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(speciesSection(page).locator('.site-species-item')).toHaveCount(3);
  await expect(speciesSection(page).locator('.site-species-months, .site-species-legend')).toHaveCount(0);
});

test('late marine life moves nothing above it and follows the page language', async ({ page }) => {
  let release;
  await mockSpecies(page, { [FIRST]:speciesEntries(3) }, { gate:new Promise(resolve => { release = resolve; }) });
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await expect(page.locator('main > .monthly-conditions-section')).toHaveCount(1);
  await page.waitForFunction(() => Boolean(window.DiveAtlasSiteDetailI18n));
  const facts = page.locator('main > .facts-section');
  const top = async () => (await facts.boundingBox()).y + await page.evaluate(() => window.scrollY);
  await expect(page.locator('.cinematic-pilot__rail')).toBeVisible();
  const before = await top();
  release();
  await expect(speciesSection(page)).toBeVisible();
  expect(await top()).toBeCloseTo(before, 0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('diveatlas:language-change', { detail:{ language:'zh' } })));
  await expect(speciesSection(page).locator('h2')).toHaveText('附近记录到的海洋生物');
  await expect(speciesSection(page).locator('h2 + .info-button')).toHaveAttribute('aria-label', '关于这些海洋生物记录');
});

test('a site with no recorded species has no marine life section', async ({ page }) => {
  await mockSpecies(page, {});
  const shard = page.waitForResponse('**/datasets/site-species/1a.json*');
  await page.goto(`/dive-site.html?id=${FIRST}`);
  await shard;
  await expect(page.locator('main > .facts-section')).toBeVisible();
  await expect(speciesSection(page)).toHaveCount(0);
});

test('a static page keeps its server marine life and an unbuilt one renders it', async ({ page }) => {
  const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
  await page.route('https://upload.wikimedia.org/**', route => route.fulfill({ contentType:'image/png', body:PIXEL }));
  await page.route('https://thumb.wikimedia.org/**', route => route.fulfill({ contentType:'image/png', body:PIXEL }));
  await page.goto('/dive-sites/south-kri/');
  await expect(speciesSection(page).locator(':scope > ul > li')).toHaveCount(4);
  await expect(speciesSection(page)).toHaveAttribute('data-site-species-for', id);
  await expect.poll(() => followsFacts(page)).toBe(true);
  const markup = await speciesSection(page).evaluate(node => node.outerHTML);
  const committed = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../dive-sites/south-kri/index.html'), 'utf8')
    .replace(/(<section class="detail-section facts-section"[\s\S]*?<\/section>)/, facts => `${facts}${markup.replace(/ data-site-species-for="[^"]*"/, '')}`);
  await page.route('**/dive-sites/south-kri/', route => route.fulfill({ contentType:'text/html; charset=utf-8',
    body:committed.replace('</body>', '<script src="/js/site-species.js?v=7" defer></script></body>') }));
  let shardRequests = 0;
  page.on('request', request => { if (request.url().includes('/datasets/site-species/')) shardRequests += 1; });
  await page.reload({ waitUntil:'networkidle' });
  await expect(speciesSection(page)).toHaveCount(1);
  await expect.poll(() => followsFacts(page)).toBe(true);
  expect(shardRequests).toBe(0);
});

test('a translated map link stays in the facts and sources share the chevron', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.addInitScript(() => localStorage.setItem('global-coral-map-lang', 'de'));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const link = page.locator('.fact-grid .coordinate-map-button');
  await expect(link).toHaveText('In Google Maps öffnen');
  for (const width of [320, 761, 1060, 1280]) {
    await page.setViewportSize({ width, height:900 });
    await expect.poll(() => link.evaluate(node => Math.max(node.getBoundingClientRect().right, node.querySelector('span').getBoundingClientRect().right) -
      Math.min(node.closest('.fact').getBoundingClientRect().right, node.closest('.fact-grid').getBoundingClientRect().right))).toBeLessThanOrEqual(0.5);
  }
  // The sources row is an (i) button, so it has no chevron.
  const trigger = page.locator('main > .record-evidence > .record-evidence-trigger');
  await expect(trigger.locator('.note-icon')).toBeVisible();
  expect(await trigger.locator('.record-evidence-action').evaluate(node => getComputedStyle(node, '::after').content)).toBe('none');
});

test('the page keeps the one stylesheet version its HTML asks for', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  const sheet = /\/assets\/dive-site-cinematic-pilot\.css\?v=\d+/;
  const current = (await (await page.request.get('/dive-site.html')).text()).match(sheet)[0];
  for (const url of [`/dive-site.html?id=${FIRST}`, '/dive-sites/south-kri/']) {
    // A committed page may have no link of its own; the script then adds the current one.
    const written = (await (await page.request.get(url)).text()).match(sheet)?.[0] || current;
    await page.goto(url);
    await expect(page.locator('body')).toHaveClass(/cinematic-pilot/);
    await expect(page.locator('#detailPage[data-appearance-initialized]')).toHaveCount(1);
    expect(await page.locator('link[href*="dive-site-cinematic-pilot.css"]')
      .evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual([written]);
  }
});

test('a static page asks the data base for its conditions', async ({ page }) => {
  const base = 'https://data.example.com/releases/test/';
  const asked = [], stayed = [];
  await page.route('**/js/data-assets-config.js', route => route.fulfill({
    contentType:'text/javascript', body:`window.DIVEATLAS_DATA_ASSET_BASE_URL="${base}";`
  }));
  await page.route(`${base}**`, route => route.fulfill({ status:404, headers:{ 'access-control-allow-origin':'*' }, body:'' }));
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.url().startsWith(base)) asked.push(request.url().slice(base.length).split('?')[0]);
    else if (url.pathname.includes('/data/waves/')) stayed.push(url.pathname);
  });
  await page.goto('/dive-sites/south-kri/');
  await expect.poll(() => asked).toContain('data/waves/metadata.json');
  expect(stayed).toEqual([]);
});

// The page sets <html lang> and then announces the change; see js/seo-page-controls.js.
// The dictionary sets the saved language when it loads, so wait for it first.
const changeLanguage = async (page, language) => {
  await page.waitForFunction(() => window.DiveAtlasSiteDetailI18n);
  await page.evaluate(value => {
    document.documentElement.lang = value;
    window.dispatchEvent(new CustomEvent('diveatlas:language-change', { detail:{ language:value } }));
  }, language);
};

for (const kind of ['static', 'live']) {
  test(`species names follow the language on the ${kind} page`, async ({ page }) => {
    const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(id, 'South Kri') }));
    await page.goto(kind === 'static' ? '/dive-sites/south-kri/' : `/dive-site.html?id=${id}`);
    const name = slug => speciesSection(page).locator(`[data-site-species-link="${slug}"]`);
    const { species } = await (await page.request.get('/datasets/site-species/index.json')).json();
    const links = speciesSection(page).locator('[data-site-species-link]');
    await expect(name('whale-shark').or(name('humphead-wrasse')).first()).toBeAttached();
    const slugs = await links.evaluateAll(nodes => nodes.map(node => node.dataset.siteSpeciesLink));
    for (const language of ['de', 'ja', 'en', 'de']) {
      await changeLanguage(page, language);
      for (const slug of slugs) {
        const translated = species[slug].names?.[language];
        await expect(name(slug)).toHaveText(translated || species[slug].name);
        expect(await name(slug).getAttribute('lang')).toBe(language !== 'en' && !translated ? 'en' : null);
      }
    }
    // At least one name here has a German form and at least one falls back.
    expect(slugs.some(slug => species[slug].names?.de)).toBe(true);
    expect(slugs.some(slug => !species[slug].names?.de)).toBe(true);
  });
}

test('the source evidence block is worded in the page language', async ({ page }) => {
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record() }));
  await page.goto(`/dive-site.html?id=${FIRST}`);
  const trigger = page.locator('main > .record-evidence > .record-evidence-trigger');
  const block = page.locator('main > .record-evidence > .record-evidence-body');
  await expect(trigger).toHaveText('Sources and notes');
  await changeLanguage(page, 'de');
  await expect(trigger).toHaveText('Quellen und Hinweise');
  await trigger.click();
  await expect(block.locator('.record-evidence-summary')).toContainText('Informiere dich vor dem Tauchen');
  await expect(block.locator('.source-section h2')).toHaveText('Quellen');
  const metadata = block.locator('.record-evidence-metadata > summary');
  await expect(metadata).toHaveText('Originaleinträge und Unsicherheiten');
  // The page's chevron, flush with the text above it. Its line width follows
  // the screen density, so it is compared with the block's own chevron.
  const line = await metadata.evaluate(node => getComputedStyle(node, '::after').borderRightWidth);
  expect(parseFloat(line)).toBeGreaterThan(0);
  const look = () => metadata.evaluate(node => {
    const after = getComputedStyle(node, '::after'), own = getComputedStyle(node);
    const range = document.createRange(); range.selectNodeContents(node);
    const above = document.querySelector('.record-evidence-summary').getBoundingClientRect().left;
    return [own.listStyleType, after.borderRightWidth, own.columnGap, own.fontSize, own.fontWeight,
      Math.round(range.getBoundingClientRect().left - above)];
  });
  expect(await look()).toEqual(['none', line, '8px', '13px', '600', 0]);
  await changeLanguage(page, 'en');
  await expect(metadata).toHaveText('Original records and uncertainties');
});

for (const kind of ['static', 'live']) {
  test(`source notes open from the (i) button on the ${kind} page`, async ({ page, isMobile }) => {
    const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(id, 'South Kri') }));
    // The build adds these two scripts to the committed pages.
    if (kind === 'static') await page.route('**/dive-sites/south-kri/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body:(await response.text()).replace('</body>',
        '<script src="/js/site-tides.js" defer></script><script src="/js/site-airports.js" defer></script></body>') });
    });
    await page.route('**/js/tides/runtime.js', route => route.fulfill({ contentType:'text/javascript', body:TIDE_RUNTIME_STUB }));
    await page.goto(kind === 'static' ? '/dive-sites/south-kri/' : `/dive-site.html?id=${id}`);
    const button = speciesSection(page).locator('h2 + .info-button');
    const note = speciesSection(page).locator('.site-species-sources');
    const sources = page.locator('.record-evidence-trigger');
    const body = page.locator('.record-evidence-body');
    await expect(button).toHaveAttribute('aria-label', 'About these marine life records');
    await expect(note).toBeHidden();
    // Each button is centred on the last line of its heading, wrapped or not.
    await expect(page.locator('.site-airports h2 + .info-button')).toBeVisible();
    const offCentre = () => offCentreInfoButtons(page);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height:900 });
      for (const language of ['de', 'zh', 'en']) {
        await changeLanguage(page, language);
        await expect.poll(offCentre).toEqual([]);
      }
    }
    await page.addStyleTag({ content:'main h2 { max-width: 130px; }' });
    await expect.poll(offCentre).toEqual([]);
    await page.reload();
    await expect(speciesSection(page).locator('.site-species-list').first()).toBeVisible();

    await button.click();
    await expect(note).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(button).toHaveAttribute('aria-controls', await note.getAttribute('id'));
    await expect(note).toHaveAttribute('role', 'dialog');
    const box = await note.boundingBox(), view = page.viewportSize();
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width - 8);
    expect(box.width).toBeLessThanOrEqual(420);
    expect(box.height).toBeLessThanOrEqual(view.height * 0.6 + 1);
    // Scrolling inside keeps it open, scrolling the page closes it.
    await note.evaluate(node => { node.scrollTop = 40; node.dispatchEvent(new Event('scroll')); });
    await expect(note).toBeVisible();
    await speciesSection(page).locator('h2').click();
    await expect(note).toBeHidden();
    await button.click();
    await page.evaluate(() => {
      for (const node of [document.scrollingElement, document.querySelector('#detailPage')]) node.scrollTop += 120;
    });
    await expect(note).toBeHidden();

    // Keyboard: focus opens, Tab walks the links, Escape returns to the button.
    await button.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(note).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(note.locator('a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(note).toBeHidden();
    await expect(button).toBeFocused();

    // Only one is open at a time.
    await button.click();
    await sources.scrollIntoViewIfNeeded();
    await sources.click();
    await expect(body).toBeVisible();
    await expect(note).toBeHidden();
    await expect(body.locator('.record-evidence-summary')).toBeVisible();

    if (!isMobile) {
      await page.keyboard.press('Escape');
      await page.mouse.move(2, 2);
      await button.scrollIntoViewIfNeeded();
      await button.hover();
      await expect(note).toBeVisible();
      await note.locator('a').first().hover();
      await page.waitForTimeout(400);
      await expect(note).toBeVisible();
      await page.mouse.move(2, 2);
      await expect(note).toBeHidden();
    } else {
      const reach = await button.evaluate(node => {
        const own = node.getBoundingClientRect(), around = getComputedStyle(node, '::after');
        return own.width - parseFloat(around.left) - parseFloat(around.right);
      });
      expect(reach).toBeGreaterThanOrEqual(44);
    }
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled:false });
  test('a built page keeps every source note readable', async ({ page }) => {
    await page.goto('/dive-sites/south-kri/');
    await expect(page.locator('.source-section')).toBeVisible();
    await expect(page.locator('.info-button')).toHaveCount(0);
  });
});

for (const kind of ['static', 'live']) {
  const open = async page => {
    const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(id, 'South Kri') }));
    await page.route('**/js/tides/runtime.js', route => route.fulfill({ contentType:'text/javascript', body:TIDE_RUNTIME_STUB }));
    // The build adds these two scripts to the committed pages.
    if (kind === 'static') await page.route('**/dive-sites/south-kri/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body:(await response.text()).replace('</body>',
        '<script src="/js/site-tides.js" defer></script><script src="/js/site-airports.js" defer></script></body>') });
    });
    // A held stylesheet may delay the load event.
    await page.goto(kind === 'static' ? '/dive-sites/south-kri/' : `/dive-site.html?id=${id}`, { waitUntil:'commit' });
  };
  for (const [name, selector] of [['site-tides', '.site-tides'], ['site-airports', '.site-airports'],
    ['site-species', '.site-species'], ['info-popover', '.info-button']]) {
    // A built page already holds its marine life; only the browser-built one is inserted.
    test(`${name}.css is applied before ${selector} appears on the ${kind} page`, async ({ page }) => {
      const held = [];
      await page.route(`**/assets/${name}.css*`, route => { held.push(route); });
      await open(page);
      await expect.poll(() => held.length).toBeGreaterThan(0);
      await page.waitForTimeout(1500);
      await expect(page.locator(selector)).toHaveCount(0);
      for (const route of held) await route.continue();
      await expect(page.locator(selector).first()).toBeAttached();
    });
  }

  test(`the ${kind} page stays readable when the tide and popover styles fail`, async ({ page }) => {
    for (const name of ['site-tides', 'info-popover']) await page.route(`**/assets/${name}.css*`, route => route.abort());
    await open(page);
    const curve = page.locator('.site-tides__curve').first();
    await expect(curve).toBeAttached();
    await expect(curve).toHaveCSS('fill', 'none');
    await expect(curve).not.toHaveCSS('stroke', 'none');
    const text = page.locator('.site-tides__mark-time').first();
    expect(await text.evaluate(node => getComputedStyle(node).fill === getComputedStyle(node.closest('.site-tides')).color)).toBe(true);
    await expect(page.locator('.info-button')).toHaveCount(0);
    await expect(page.locator('.site-tides__source')).toBeVisible();
    await expect(page.locator('.record-evidence')).toBeVisible();
  });
}

for (const kind of ['static', 'live']) {
  test(`the ${kind} page keeps its source notes readable without the popover module`, async ({ page }) => {
    const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(id, 'South Kri') }));
    await page.route('**/js/info-popover.js*', route => route.abort());
    await page.goto(kind === 'static' ? '/dive-sites/south-kri/' : `/dive-site.html?id=${id}`);
    await expect(page.locator('html')).toHaveClass(/info-notes-plain/);
    await expect(speciesSection(page).locator('.site-species-sources')).toBeVisible();
    await expect(page.locator('.source-section')).toBeVisible();
    await expect(page.locator('.info-button')).toHaveCount(0);
  });
}

for (const kind of ['static', 'live']) for (const late of ['tides', 'airports']) {
  test(`the ${kind} page keeps (i) buttons centred when ${late} arrives last`, async ({ page }) => {
    const id = '8384c222-a513-4b51-bd1b-48f33e8e5509';
    await page.clock.setFixedTime(TIDE_NOW);
    await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record(id, 'South Kri') }));
    // The build adds these two scripts to the committed pages.
    if (kind === 'static') await page.route('**/dive-sites/south-kri/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body:(await response.text()).replace('</body>',
        '<script src="/js/site-tides.js" defer></script><script src="/js/site-airports.js" defer></script></body>') });
    });
    let release, held;
    // Hold each section's data, not a script: a held script also holds the
    // page's load, and what runs then would put the buttons right by itself.
    const stub = TIDE_RUNTIME_STUB.replace(/export async function getTideSeries\(([^)]*)\) *\{/,
      match => `${match} await fetch('/tide-gate');`);
    expect(stub).not.toBe(TIDE_RUNTIME_STUB);
    await page.route('**/js/tides/runtime.js', route => route.fulfill({ contentType:'text/javascript', body:stub }));
    await page.route('**/tide-gate', async route => {
      if (late === 'tides') await held;
      await route.fulfill({ body:'' });
    });
    await page.route('**/datasets/airports.json*', async route => {
      if (late === 'airports') await held;
      await route.continue();
    });
    const first = late === 'tides' ? '.site-airports' : '.site-tides';
    for (const width of [390, 1280]) {
      held = new Promise(resolve => { release = resolve; });
      await page.setViewportSize({ width, height:900 });
      await page.goto(kind === 'static' ? '/dive-sites/south-kri/' : `/dive-site.html?id=${id}`, { waitUntil:'commit' });
      await expect(page.locator(`${first} h2 + .info-button`)).toBeVisible();
      await expect.poll(() => offCentreInfoButtons(page)).toEqual([]);
      // Past the first observations, so that only the late section can move it.
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      await expect(page.locator(`.site-${late}`)).toHaveCount(0);
      release();
      await expect(page.locator(`.site-${late} h2 + .info-button`)).toBeVisible();
      await expect.poll(() => offCentreInfoButtons(page)).toEqual([]);
    }
    // Spacing that changes around any heading, and content put above it.
    for (const content of ['main section { min-height: 900px; }', 'main section { padding-top: 40px !important; }',
      'main section { border-top: 9px solid transparent !important; }']) {
      await page.addStyleTag({ content });
      await expect.poll(() => offCentreInfoButtons(page)).toEqual([]);
    }
    await page.evaluate(() => document.querySelectorAll('main :is(h2, h3) + .info-button').forEach(button => {
      const block = document.createElement('div');
      block.style.height = '30px';
      button.parentElement.prepend(block);
    }));
    await expect.poll(() => offCentreInfoButtons(page)).toEqual([]);
  });
}
