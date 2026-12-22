const { expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const MAP_URL = '/?__diveatlas_test=1&lat=-5.7&lng=131&z=7';
const sourceRoot = path.resolve(__dirname, '../..');
const dataAssetConfigPath = path.join(__dirname, '../../_site/js/data-assets-config.js');
const dataAssetConfig = fs.existsSync(dataAssetConfigPath)
  ? fs.readFileSync(dataAssetConfigPath, 'utf8').match(/^window\.DIVEATLAS_DATA_ASSET_BASE_URL = (null|"[^"\r\n]*");$/m)?.[1]
  : null;
const dataAssetBaseUrl = dataAssetConfig && dataAssetConfig !== 'null' ? JSON.parse(dataAssetConfig) : null;
const dataAssetBase = dataAssetBaseUrl ? new URL(dataAssetBaseUrl) : null;

// Pages load Leaflet and MapLibre from the site's own vendor/ copies. Any
// pinned unpkg.com or jsDelivr file a page still requests is served from the
// locked devDependencies, so tests never depend on a CDN.
function localCdnFile(url) {
  const pathname = url.hostname === 'unpkg.com' ? url.pathname
    : url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/') ? url.pathname.slice('/npm'.length) : null;
  const match = pathname && decodeURIComponent(pathname).match(/^\/((?:@[^/]+\/)?[^/@]+)@([^/]+)\/(.+)$/);
  if (!match) return null;
  const [, name, version, file] = match;
  const packageRoot = path.join(sourceRoot, 'node_modules', ...name.split('/'));
  const packageJson = path.join(packageRoot, 'package.json');
  if (!fs.existsSync(packageJson) || JSON.parse(fs.readFileSync(packageJson, 'utf8')).version !== version) return null;
  const filePath = path.resolve(packageRoot, file);
  return filePath.startsWith(`${packageRoot}${path.sep}`) && fs.existsSync(filePath) && fs.statSync(filePath).isFile() ? filePath : null;
}
for (const [cdnUrl] of ['index.html', 'js/map-app.js'].map(file => fs.readFileSync(path.join(sourceRoot, file), 'utf8')).join('\n').matchAll(/https:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/[^"'\s]+/g)) {
  if (!localCdnFile(new URL(cdnUrl))) {
    throw new Error(`${cdnUrl} has no local copy: pin the same version in package.json devDependencies and run npm ci.`);
  }
}

// The glass tests check the translucent material, which a host with the OS
// "reduce transparency" preference turns opaque. Pin the preference so they
// pass on any machine; tests of the reduced material set it back to 'reduce'.
async function emulateTransparency(page, value = 'no-preference') {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value }] });
}

async function openMap(page, { url = MAP_URL, localStorage = {}, externalAssets = false, disableLegendAutoCollapse = true, theme = 'light', waitForDiveCatalog = true } = {}) {
  await emulateTransparency(page);
  // Most interaction tests need stable panel geometry; the dedicated mobile
  // panel test covers the real idle-collapse timer and its 48px affordance.
  await page.addInitScript(disabled => {
    window.__DIVEATLAS_TEST_DISABLE_LEGEND_AUTO_COLLAPSE = disabled;
  }, disableLegendAutoCollapse);
  await page.addInitScript(initialStorage => {
    try {
      localStorage.clear();
      for (const [key, value] of Object.entries(initialStorage)) {
        localStorage.setItem(key, String(value));
      }
      localStorage.setItem('global-coral-map-theme', initialStorage['global-coral-map-theme'] || 'light');
    } catch (_) {}
    window.__firstVisiblePopup = null;
    new MutationObserver(() => {
      if (window.__firstVisiblePopup) return;
      const popup = document.querySelector('.leaflet-popup');
      if (!popup || getComputedStyle(popup).visibility === 'hidden') return;
      const rect = popup.getBoundingClientRect();
      window.__firstVisiblePopup = {
        className: popup.className,
        arrowSide: popup.dataset.arrowSide || null,
        left: rect.left,
        top: rect.top
      };
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'data-arrow-side'] });
  }, { ...localStorage, 'global-coral-map-theme':theme });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if ((url.hostname === '127.0.0.1' || url.hostname === 'localhost') && url.pathname.startsWith('/data/tests/fixtures/')) {
      const fixturePath = path.resolve(sourceRoot, 'tests', 'fixtures', decodeURIComponent(url.pathname.slice('/data/tests/fixtures/'.length)));
      if (fixturePath.startsWith(`${path.resolve(sourceRoot, 'tests/fixtures')}${path.sep}`) && fs.existsSync(fixturePath) && fs.statSync(fixturePath).isFile()) {
        return route.fulfill({ path: fixturePath });
      }
    }
    if (externalAssets && url.hostname === '127.0.0.1' && url.pathname === '/js/data-assets-config.js' && fs.existsSync(dataAssetConfigPath)) {
      return route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: fs.readFileSync(dataAssetConfigPath, 'utf8')
      });
    }
    if (dataAssetBase && url.origin === dataAssetBase.origin && url.pathname.startsWith(dataAssetBase.pathname)) {
      // Route published assets through the local test server. Its Python
      // client matches the release preflight and avoids Cloudflare's challenge
      // page for Node-based requests to the public R2 hostname.
      const relativeAssetPath = url.pathname.slice(dataAssetBase.pathname.length).replace(/^\/+/, '');
      const localAssetUrl = new URL(`/${relativeAssetPath}${url.search}`, page.url());
      let response;
      let body;
      try {
        // Keep the proxy read independent of Playwright's request context:
        // canceled browser tiles can dispose route.fetch responses mid-read.
        response = await fetch(localAssetUrl.href, { signal: AbortSignal.timeout(60_000) });
        body = Buffer.from(await response.arrayBuffer());
      } catch (error) {
        if (page.isClosed()) return;
        throw error;
      }
      const headers = Object.fromEntries(response.headers);
      // Node fetch decompresses the body, so the wire encoding and size no
      // longer describe the bytes passed to the browser.
      delete headers['content-encoding'];
      delete headers['content-length'];
      const pageOrigin = route.request().headers().origin;
      if (pageOrigin) headers['access-control-allow-origin'] = pageOrigin;
      return route.fulfill({ status:response.status, headers, body });
    }
    if ((url.hostname === '127.0.0.1' || url.hostname === 'localhost') && url.pathname.startsWith('/data/')) {
      // Let test-specific routes run before the local server serves a checked-in
      // asset or proxies an absent data file from the configured R2 release.
      return route.fallback();
    }
    const cdnFile = localCdnFile(url);
    if (cdnFile) {
      return route.fulfill({
        path: cdnFile,
        contentType: cdnFile.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8',
        headers: { 'access-control-allow-origin': '*' }
      });
    }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === 'unpkg.com') {
      return route.fallback();
    }
    return route.abort();
  });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => Boolean(window.__DIVEATLAS_TEST__?.map))).toBe(true);
  await page.evaluate(() => new Promise(resolve => {
    window.__DIVEATLAS_TEST__.map.whenReady(resolve);
  }));
  await page.evaluate(() => window.__DIVEATLAS_TEST__.map.invalidateSize({ animate: false }));
  // The whole dive-site catalog loads once the page is idle and redraws the
  // dive layer, which would drop fixtures added before it arrives.
  if (waitForDiveCatalog) {
    await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.diveCatalogSettled()), { timeout: 30_000 }).toBe(true);
  }
}

async function setMapView(page, lat, lng, zoom) {
  await page.evaluate(([nextLat, nextLng, nextZoom]) => {
    window.__DIVEATLAS_TEST__.setView(nextLat, nextLng, nextZoom);
  }, [lat, lng, zoom]);
}

async function addFixture(page, type, { id, lat, lng, count } = {}) {
  await page.evaluate(({ type, id, lat, lng, count }) => {
    const api = window.__DIVEATLAS_TEST__;
    if (type === 'aggregate') api.addAggregate('species', lat, lng, count, id);
    if (type === 'fish-aggregate') api.addAggregate('fish', lat, lng, count, id);
    if (type === 'dive-aggregate') api.addAggregate('dive', lat, lng, count, id);
    if (type === 'coral-point') api.addCoralPoint(lat, lng, id);
    if (type === 'coral-grid') api.addCoralGrid(lat, lng, id);
    if (type === 'fish-point') api.addFishPoint(lat, lng, id);
    if (type === 'dive-site') api.addDiveSite(lat, lng, id);
  }, { type, id: id || type, lat, lng, count });
}

async function fixturePoint(page, id) {
  return page.evaluate(id => {
    const point = window.__DIVEATLAS_TEST__.pointFor(id);
    const rect = document.getElementById('map').getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, id);
}

async function clickFixture(page, id, options = {}) {
  const point = await fixturePoint(page, id);
  await page.mouse.click(point.x, point.y, options);
}

async function waitForClickResolution(page) {
  await page.evaluate(() => new Promise(resolve => {
    window.setTimeout(resolve, 410);
  }));
}

async function expectNoPopup(page) {
  await waitForClickResolution(page);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
}

async function mapState(page) {
  return page.evaluate(() => window.__DIVEATLAS_TEST__.getState());
}

async function resetActionCount(page) {
  await page.evaluate(() => window.__DIVEATLAS_TEST__.clearActionCount());
}

async function readTestDataAsset(relativePath) {
  const segments = relativePath.split('/').filter(Boolean);
  if (!segments.length || segments.some(segment => segment === '.' || segment === '..' || segment.includes('\\'))) {
    throw new Error(`Invalid test data path: ${relativePath}`);
  }

  if (dataAssetBase) {
    const assetUrl = new URL(segments.map(encodeURIComponent).join('/'), dataAssetBase);
    const response = await fetch(assetUrl);
    if (!response.ok) throw new Error(`Test data asset returned HTTP ${response.status}: ${relativePath}`);
    return Buffer.from(await response.arrayBuffer());
  }

  const localPath = path.resolve(sourceRoot, ...segments);
  if (!localPath.startsWith(`${sourceRoot}${path.sep}`)) throw new Error(`Invalid test data path: ${relativePath}`);
  return fs.promises.readFile(localPath);
}

async function openMobileSettings(page) {
  const lengthUnits = page.locator('#measurementUnitSwitch');
  if (await lengthUnits.isVisible()) return;
  await openTopMenu(page);
  await expect(lengthUnits).toBeVisible();
}

async function openTopMenu(page) {
  const menu = page.locator('#topMenuDropdown');
  if (await menu.isHidden()) await page.getByRole('button', { name: 'Menu' }).click();
  await expect(menu).toBeVisible();
}

async function closeTopMenu(page) {
  const menu = page.locator('#topMenuDropdown');
  if (await menu.isVisible()) {
    await page.keyboard.press('Escape');
  }
  await expect(menu).toBeHidden();
}

async function waitForMapInteractionWindow(page) {
  await expect.poll(() => page.evaluate(() => {
    const state = window.__DIVEATLAS_TEST__?.getState?.();
    return Boolean(state && !state.pendingInteraction && !state.activePointerGesture && performance.now() >= state.suppressedUntil);
  })).toBe(true);
}

async function waitForMapMovementToSettle(page) {
  await page.evaluate(() => new Promise(resolve => {
    const map = window.__DIVEATLAS_TEST__.map;
    let timer;
    const finishAfterQuietPeriod = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        map.off('move', finishAfterQuietPeriod);
        resolve();
      }, 120);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      map.on('move', finishAfterQuietPeriod);
      finishAfterQuietPeriod();
    }));
  }));
}

// Popups grow out of the button that opened them (js/liquid-glass-refraction.js):
// until that ends, a popup is moved, clipped and without its own glass. Wait
// for it before measuring where a popup sits, what it paints or what is on
// top. The growth starts within a frame of the popup appearing.
async function waitForPopupSettled(locator) {
  await locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect.poll(() => locator.evaluate(element => !element.hasAttribute('data-lg-growing')
    && element.getAnimations({ subtree: true }).every(animation => animation.playState !== 'running'))).toBe(true);
}

async function addDiveSiteAtScreenPoint(page, id, x, y) {
  await page.evaluate(({ id, x, y }) => {
    const api = window.__DIVEATLAS_TEST__;
    const latlng = api.latLngAt(x, y);
    api.addDiveSite(latlng.lat, latlng.lng, id);
  }, { id, x, y });
}

// The map reads shared lat/lng/site parameters on load and then replaces
// them with a clean URL, so a page-URL assertion can poll right past them.
// Wait for the top-level navigation request instead; it keeps the URL as sent.
function waitForMapNavigation(page, pattern) {
  return page.waitForRequest(request =>
    request.isNavigationRequest() && request.frame() === page.mainFrame() && pattern.test(request.url()));
}

// Serves rows as the map's whole catalog, in the area format the map loads
// (js/dive-site-catalog-areas.js), all in one area. Row [12] is the site UUID.
async function routeMapCatalog(page, rows) {
  const ids = Buffer.concat(rows.map(row => Buffer.from(String(row[12]).replace(/-/g, ''), 'hex')));
  const area = {
    order: rows.map(() => 1),
    ids: ids.toString('base64'),
    rows: rows.map(row => Object.assign([...row], { 12: 0 }))
  };
  const catalog = { format: 'diveatlas-catalog-areas-v1', sites: rows.length, evidenceAreas: [] };
  // index.json lists no real area, so the map loads no sites in view early.
  await page.route('**/data/dive-site-catalog/v1/index.json', route => route.fulfill({
    json: { ...catalog, areas: { fixture: rows.length } }
  }));
  await page.route('**/data/dive-site-catalog/v1/all.json', route => route.fulfill({
    json: { ...catalog, areas: { fixture: area } }
  }));
  await page.route('**/data/dive-site-catalog/v1/overview.json', route => route.fulfill({
    json: { format: 'diveatlas-catalog-overview-v1', sites: rows.length, lods: [], singles: {} }
  }));
}

module.exports = {
  emulateTransparency,
  routeMapCatalog,
  MAP_URL,
  dataAssetBaseUrl,
  addDiveSiteAtScreenPoint,
  addFixture,
  clickFixture,
  expectNoPopup,
  fixturePoint,
  mapState,
  openMobileSettings,
  openTopMenu,
  closeTopMenu,
  readTestDataAsset,
  openMap,
  resetActionCount,
  setMapView,
  waitForMapInteractionWindow,
  waitForMapMovementToSettle,
  waitForClickResolution,
  waitForPopupSettled,
  waitForMapNavigation
};
