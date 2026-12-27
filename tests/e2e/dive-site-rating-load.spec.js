const { test, expect } = require('@playwright/test');
const { mockR2Images } = require('./photo-assets.cjs');
const { execFileSync } = require('node:child_process');

// The rating comes first: it must not wait for the recommendation catalog or
// the photo lists, and one failed request must not lose it.
const SITE = '1a532e42-9890-4ea9-b239-0f5fbb836317';
const NEARBY = '3a532e42-9890-4ea9-b239-0f5fbb836317';
const assignments = require('../../assets/dive-sites/assignments.json');
const assigned = assignments.find(entry => entry.role === 'main' && entry.hero && entry.alt);

// A committed page with recommendation photos.
const WITH_CARDS = 'ss-thistlegorm-wreck';
const record = {
  schema:'dive-site-detail-v1', site_id:SITE, name:'Example reef', lat:-0.55, lon:130.7,
  country:'Indonesia', region:'Raja Ampat', difficulty:'Beginner',
  categories:{ setting:'marine', access:'boat', features:'reef' }, sources:[], related:[], photo:null
};
// Generated pages are committed as written and rewritten when the site is built;
// test the built form.
const built = new Map();
const builtPage = slug => {
  if (!built.has(slug)) built.set(slug, execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c',
    'import sys; from tools.site_header_assets import install_shared_header_assets as build; '
    + 'sys.stdout.buffer.write(build(open(sys.argv[1], encoding="utf-8").read(), "0.0.1").encode("utf-8"))',
    `dive-sites/${slug}/index.html`], { maxBuffer:8 * 1024 * 1024 }).toString('utf8'));
  return built.get(slug);
};
const catalog = [{ site_id:NEARBY, name:'Nearby reef', country:'Indonesia', region:'Raja Ampat',
  lat:-0.551, lon:130.71, difficulty:'Beginner', features:['reef'], feature_values:['reef'], photo:null }];

// Stands in for the scoring module: the same data store contract, with one
// manifest and the land mask as its requests.
const outlookModule = `window.DiveAtlasDiveExperienceMap={createDataStore({fetchImpl,baseUrl,landMaskUrl}){
  let loading;
  const load=()=>loading||=Promise.all([fetchImpl(baseUrl+'manifest.json'),fetchImpl(landMaskUrl)])
    .then(([manifest])=>manifest.json()).catch(error=>{loading=null;throw error;});
  return {sample:()=>load()};
}};`;

function gate() {
  let open;
  const opened = new Promise(resolve => { open = resolve; });
  return { open, opened };
}

async function setUp(page, { manifest, shards } = {}) {
  const requests = { manifest:0, mask:0, catalog:[], all:[] };
  page.on('request', request => requests.all.push(request.url()));
  await page.route('https://**', route => route.abort());
  await mockR2Images(page);
  for (const slug of [assigned.slug, WITH_CARDS]) {
    await page.route(`**/dive-sites/${slug}/`, route =>
      route.fulfill({ contentType:'text/html; charset=utf-8', body:builtPage(slug) }));
  }
  await page.route('**/data/**', route => route.fulfill({ status:404, body:'Unavailable in test' }));
  await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({ json:record }));
  await page.route('**/data/dive-site-details/v2/*.json', async route => {
    requests.catalog.push(route.request().url());
    if (shards) await shards;
    const isManifest = route.request().url().endsWith('/recommendations.json');
    await route.fulfill({ json:isManifest
      ? { schema:'dive-site-recommendation-manifest-v1', site_count:catalog.length,
        shards:[{ file:'recommendations-0001.json', site_count:catalog.length }] }
      : { schema:'dive-site-recommendations-v1', sites:catalog } });
  });
  await page.route('**/js/dive-experience-outlook-map.js*', route =>
    route.fulfill({ contentType:'text/javascript', body:outlookModule }));
  await page.route('**/datasets/dive-experience-land-mask-v1.bin.gz', route => {
    requests.mask++;
    return route.fulfill({ body:'mask' });
  });
  await page.route('**/data/dive-experience-outlook/**/manifest.json', async route => {
    requests.manifest++;
    if (manifest) return manifest(route, requests.manifest);
    return route.fulfill({ json:{ score:82, label:'Excellent' } });
  });
  return requests;
}

const pages = [
  ['live', `/dive-site.html?id=${SITE}`],
  ['generated', `/dive-sites/${assigned.slug}/`]
];
const score = page => page.locator('.site-photo-gallery-rating__score');

for (const [kind, url] of pages) {
  test(`${kind} page shows the score while the recommendation catalog is held back`, async ({ page }) => {
    const held = gate();
    const requests = await setUp(page, { shards:held.opened });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect(score(page)).toContainText('82/100', { timeout:7000 });
    held.open();
    // A generated page asks for the catalog only once search is used.
    if (kind === 'live') await expect.poll(() => requests.catalog.length).toBeGreaterThan(0);
    else expect(requests.catalog).toEqual([]);
  });

  test(`${kind} page retries a failed rating request once and keeps the loading text`, async ({ page }) => {
    const requests = await setUp(page, { manifest:(route, attempt) => attempt === 1
      ? route.fulfill({ status:503, body:'busy' })
      : route.fulfill({ json:{ score:82, label:'Excellent' } }) });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect.poll(() => requests.manifest).toBe(1);
    await expect(score(page)).toHaveText('Loading rating…');
    await expect(score(page)).toContainText('82/100', { timeout:10_000 });
    expect(requests.manifest).toBe(2);
    expect(requests.mask).toBe(1);
  });

  test(`${kind} page reports an unavailable rating only after the second failure`, async ({ page }) => {
    const requests = await setUp(page, { manifest:route => route.abort() });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect.poll(() => requests.manifest).toBe(1);
    await expect(score(page)).toHaveText('Loading rating…');
    await expect(score(page)).toHaveText('Rating unavailable', { timeout:10_000 });
    expect(requests.manifest).toBeGreaterThanOrEqual(2);
  });

  test(`${kind} page does not retry a site with no score`, async ({ page }) => {
    const requests = await setUp(page, { manifest:route => route.fulfill({ json:{ score:null } }) });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect(score(page)).toHaveText('No score available');
    await page.waitForTimeout(2600);
    expect(requests.manifest).toBe(1);
  });

  test(`${kind} page never downloads the whole assignment list`, async ({ page }) => {
    const requests = await setUp(page);
    await page.goto(kind === 'live' ? `/dive-site.html?id=${assigned.site_id}` : url);
    if (kind === 'live') {
      await page.unroute('**/data/dive-site-details/v1/*.json');
      await page.route('**/data/dive-site-details/v1/*.json', route => route.fulfill({
        json:{ ...record, site_id:assigned.site_id, name:assigned.name } }));
      await page.reload();
    }
    await expect(page.locator('main[data-reviewed-images="main"] .reviewed-credit')).toContainText(assigned.licence);
    expect(requests.all.filter(value => value.includes('assignments.json'))).toEqual([]);
    expect(requests.all.some(value => value.includes(`/assets/reviewed-photos/entry/${assigned.site_id.slice(0, 2)}.json`))).toBe(true);
  });
}

test('header search loads the catalog as soon as it is opened, before the score', async ({ page }) => {
  const held = gate();
  const requests = await setUp(page, { manifest:async route => {
    await held.opened;
    await route.fulfill({ json:{ score:82, label:'Excellent' } });
  } });
  await page.goto(`/dive-site.html?id=${SITE}`, { waitUntil:'domcontentloaded' });
  await expect.poll(() => requests.manifest).toBe(1);
  expect(requests.catalog).toEqual([]);
  const toggle = page.locator('#seoSiteSearchToggle');
  await toggle.click();
  const input = page.locator('#seoSiteSearchInput');
  await input.fill('Nearby');
  await expect(page.locator('#seoSiteSearchResultsScroll')).toContainText('Nearby reef');
  await expect(score(page)).toHaveText('Loading rating…');
  held.open();
  await expect(score(page)).toContainText('82/100');
});

for (const order of ['score first', 'cards first']) {
  test(`live page recommendations and rating list work with the ${order}`, async ({ page }) => {
    const held = gate();
    await setUp(page, { manifest:order === 'cards first' ? async route => {
      await held.opened;
      await route.fulfill({ json:{ score:82, label:'Excellent' } });
    } : undefined });
    await page.goto(`/dive-site.html?id=${SITE}`, { waitUntil:'domcontentloaded' });
    const trigger = page.getByRole('button', { name:/^Keep exploring/ });
    if (order === 'cards first') {
      // Opening search is one of the things that asks for the catalog early.
      await page.locator('#seoSiteSearchToggle').click();
      await page.locator('#seoSiteSearchInput').press('Escape');
    }
    await expect(trigger).toBeVisible();
    if (order === 'cards first') await expect(score(page)).toHaveText('Loading rating…');
    await trigger.click();
    await expect(page.locator('#relatedSites .site-recommendations__combined .site-recommendations__card')).toHaveCount(1);
    if (order === 'cards first') held.open();
    await expect(score(page)).toContainText('82/100');
    await expect(page.locator('#relatedSites .site-recommendations__combined .site-recommendations__rating')).toHaveText('82/100');
    await page.getByRole('tab', { name:'Rating' }).click();
    await expect(page.locator('[data-recommendation-rating-candidates] .site-recommendations__name')).toHaveText(['Nearby reef']);
  });
}

const times = (requests, part) => requests.all.filter(value => value.includes(part)).length;
const chooseLanguage = async (page, language) => {
  await page.locator('#seoLanguageSelect').selectOption(language, { force:true });
  await expect(page.locator('html')).toHaveAttribute('lang', language);
};

for (const [kind, url] of pages) {
  test(`${kind} page asks for each rating file once and for the search data only when search is used`, async ({ page }) => {
    const held = gate();
    const requests = await setUp(page, { manifest:async route => {
      await held.opened;
      await route.fulfill({ json:{ score:82, label:'Excellent' } });
    } });
    await page.goto(url, { waitUntil:'load' });
    await expect.poll(() => requests.manifest).toBe(1);
    await expect(page.locator('#seoLanguageButton')).toBeVisible();
    expect(times(requests, 'dive-site-name-translations.js')).toBe(0);
    held.open();
    await expect(score(page)).toContainText('82/100');
    await expect.poll(() => times(requests, 'site-airports.js')).toBe(1);
    // An English page needs neither list until search; the live page draws its
    // recommendations from the catalog.
    expect(times(requests, 'dive-site-name-translations.js')).toBe(0);
    expect(times(requests, 'area-search-aliases.js')).toBe(0);
    expect(requests.catalog.length === 0).toBe(kind === 'generated');
    const input = page.locator('#seoSiteSearchInput');
    if (!await input.isVisible()) await page.locator('#seoSiteSearchToggle').click();
    else await input.focus();
    await input.fill('Nearby');
    await expect(page.locator('#seoSiteSearchResultsScroll')).toContainText('Nearby reef');
    expect(times(requests, 'dive-site-name-translations.js')).toBe(1);
    expect(times(requests, 'area-search-aliases.js')).toBe(1);
    expect(times(requests, '/recommendations.json')).toBe(1);
    expect(requests.manifest).toBe(1);
    expect(requests.mask).toBe(1);
    for (const file of ['dive-site-rating-first.js', 'dive-site-rating-card.js', '/js/data-assets.js']) {
      expect(times(requests, file), file).toBe(1);
    }
  });

  test(`${kind} page changes language before the name list arrives`, async ({ page }) => {
    const held = gate(), names = gate();
    const requests = await setUp(page, { manifest:async route => {
      await held.opened;
      await route.fulfill({ json:{ score:82, label:'Excellent' } });
    } });
    await page.route('**/datasets/dive-site-name-translations.js*', async route => {
      await names.opened;
      await route.fallback();
    });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => Boolean(window.DiveAtlasSiteDetailI18n))).toBe(true);
    await chooseLanguage(page, 'de');
    await expect.poll(() => times(requests, 'dive-site-name-translations.js')).toBe(1);
    names.open();
    held.open();
    await expect(score(page)).toContainText('82/100');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await chooseLanguage(page, 'en');
    await chooseLanguage(page, 'ja');
    expect(times(requests, 'dive-site-name-translations.js')).toBe(1);
  });

  test(`${kind} page asks for the name list at once in another language`, async ({ page }) => {
    const held = gate();
    const requests = await setUp(page, { manifest:async route => {
      await held.opened;
      await route.fulfill({ json:{ score:82, label:'Excellent' } });
    } });
    await page.addInitScript(() => localStorage.setItem('global-coral-map-lang', 'de'));
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect.poll(() => times(requests, 'dive-site-name-translations.js')).toBe(1);
    held.open();
    await expect(score(page)).toContainText('82/100');
    expect(times(requests, 'dive-site-name-translations.js')).toBe(1);
  });

  test(`${kind} page serves a search opened before the score`, async ({ page }) => {
    const held = gate();
    const requests = await setUp(page, { manifest:async route => {
      await held.opened;
      await route.fulfill({ json:{ score:82, label:'Excellent' } });
    } });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await expect.poll(() => requests.manifest).toBe(1);
    expect(requests.catalog).toEqual([]);
    const input = page.locator('#seoSiteSearchInput');
    if (!await input.isVisible()) await page.locator('#seoSiteSearchToggle').click();
    await input.fill('Nearby');
    await expect(page.locator('#seoSiteSearchResultsScroll')).toContainText('Nearby reef');
    await expect(score(page)).toHaveText('Loading rating…');
    expect(times(requests, 'dive-site-name-translations.js')).toBe(1);
    held.open();
    await expect(score(page)).toContainText('82/100');
  });
}

test('generated page holds its recommendation photos until the score is shown', async ({ page }) => {
  await page.clock.install();
  const held = gate();
  await setUp(page, { manifest:async route => {
    await held.opened;
    await route.fulfill({ json:{ score:82, label:'Excellent' } });
  } });
  await page.goto(`/dive-sites/${WITH_CARDS}/`, { waitUntil:'load' });
  const images = page.locator('.site-recommendations__groups img.site-recommendations__image, .site-recommendations__combined img.site-recommendations__image');
  const waiting = page.locator('.site-recommendations img[data-held-src]');
  await expect(waiting.first()).toBeAttached();
  expect(await images.evaluateAll(all => all.filter(image => !image.src.startsWith('data:')).length)).toBe(0);
  // A slow score that is still arriving keeps them back, however long it takes.
  for (let elapsed = 0; elapsed < 3; elapsed++) {
    await page.clock.fastForward(10000);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('diveatlas:rating-progress')));
  }
  await expect(score(page)).toHaveText('Loading rating…');
  expect(await images.evaluateAll(all => all.filter(image => !image.src.startsWith('data:')).length)).toBe(0);
  held.open();
  await expect(score(page)).toContainText('82/100');
  await expect(waiting).toHaveCount(0);
  expect(await images.evaluateAll(all => all.filter(image => image.src.startsWith('data:')).length)).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled:false });
  test('generated page keeps its recommendation photos as written', async ({ page }) => {
    await setUp(page);
    await page.goto(`/dive-sites/${WITH_CARDS}/`);
    const sources = await page.locator('img.site-recommendations__image').evaluateAll(all => all.map(image => image.getAttribute('src')));
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter(src => src.startsWith('data:'))).toEqual([]);
  });
});

const RECORD_URL = '**/data/dive-site-details/v1/*.json';
const live = `/dive-site.html?id=${SITE}`;

test('live page asks for no scoring data or search tables until the record has arrived', async ({ page }) => {
  const recordHeld = gate(), scoreHeld = gate();
  const requests = await setUp(page, { manifest:async route => {
    await scoreHeld.opened;
    await route.fulfill({ json:{ score:82, label:'Excellent' } });
  } });
  await page.route(RECORD_URL, async route => {
    await recordHeld.opened;
    await route.fulfill({ json:record });
  });
  await page.goto(live, { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(1500);
  const early = () => requests.all.filter(url => /outlook\/.*manifest|land-mask|area-search-aliases|name-translations/.test(url));
  expect(early()).toEqual([]);
  recordHeld.open();
  // The record renders although the scoring responses are still held back.
  await expect(page.locator('h1')).toHaveText('Example reef');
  await expect.poll(() => requests.manifest).toBe(1);
  await expect(score(page)).toHaveText('Loading rating…');
  expect(requests.all.filter(url => url.includes('area-search-aliases'))).toEqual([]);
  scoreHeld.open();
  await expect(score(page)).toContainText('82/100');
});

for (const [failure, fail] of [['a server error', route => route.fulfill({ status:503, body:'busy' })],
  ['a dropped connection', route => route.abort()]]) {
  test(`live page asks for the record once more after ${failure}`, async ({ page }) => {
    await setUp(page);
    let attempts = 0;
    await page.route(RECORD_URL, route => ++attempts === 1 ? fail(route) : route.fulfill({ json:record }));
    await page.goto(live, { waitUntil:'domcontentloaded' });
    await expect(page.locator('h1')).toHaveText('Example reef');
    await expect(score(page)).toContainText('82/100');
  });
}

test('live page shows the error with a retry button only after the record fails twice', async ({ page }) => {
  const requests = await setUp(page);
  let attempts = 0;
  await page.route(RECORD_URL, route => { attempts++; return route.fulfill({ status:503, body:'busy' }); });
  await page.goto(live, { waitUntil:'domcontentloaded' });
  await expect(page.locator('h1')).toHaveText('Unable to load this dive site');
  await expect(page.getByRole('button', { name:'Try again' })).toBeVisible();
  expect(attempts).toBe(2);
  expect(requests.manifest).toBe(0);
});

test('live page does not ask again for a record that does not exist', async ({ page }) => {
  await setUp(page);
  let attempts = 0;
  await page.route(RECORD_URL, route => { attempts++; return route.fulfill({ status:404, body:'none' }); });
  await page.goto(live, { waitUntil:'domcontentloaded' });
  await expect(page.locator('h1')).toHaveText('Dive site unavailable');
  await page.waitForTimeout(2600);
  expect(attempts).toBe(1);
});
