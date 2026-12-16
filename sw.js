// DiveAtlas service worker: keeps pages and files people have opened so the
// site still opens without a connection (on a boat, on an island).
//
// Online, pages and site files always come from the network, so a deploy is
// seen at once; saved copies are used only when the network fails or, for
// pages, takes longer than PAGE_TIMEOUT_MS. Versioned data and fonts never
// change at their URLs, so those come from the saved copy first.
// Bump VERSION to drop every saved copy; to switch offline support off, ship
// a sw.js that unregisters itself.
const VERSION = 'v1';
const PAGES = `diveatlas-pages-${VERSION}`;
const FILES = `diveatlas-files-${VERSION}`;
const DATA = `diveatlas-data-${VERSION}`;
const PHOTOS = `diveatlas-photos-${VERSION}`;
const BASEMAP = `diveatlas-basemap-${VERSION}`;
const OFFLINE_PAGE = '/offline.html';
const PAGE_TIMEOUT_MS = 6000;
// Responses a page cannot read (no CORS) count as several MB each against the
// browser's storage quota, so keep these caches short.
// Basemap tiles people have viewed: about 1000 tiles (roughly 30-60 MB) shows
// the coast for areas already browsed; the oldest are dropped first.
const LIMITS = { [PAGES]: 80, [FILES]: 500, [DATA]: 300, [PHOTOS]: 40, [BASEMAP]: 1000 };
const BASEMAP_HOST = 'tiles.openfreemap.org';
// Share links and their preview cards are served by the share Worker; leave them alone.
const SHARE_HOST = 'share.diveatlas.site';
const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(PAGES).then(cache => cache.add(OFFLINE_PAGE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set(Object.keys(LIMITS));
    for (const name of await caches.keys()) {
      if (name.startsWith('diveatlas-') && !keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

let basemapSaves = 0;

async function save(cacheName, request, response) {
  // Only complete responses: partial (206), errors and redirects are not kept.
  if (!(response.status === 200 || response.type === 'opaque') || response.redirected) return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
    // Listing a large cache on every tile is costly; trim it every 25 saves.
    if (cacheName === BASEMAP && ++basemapSaves % 25) return;
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - LIMITS[cacheName]))) await cache.delete(old);
  } catch (_) {
    // A full quota only means this copy is not kept.
  }
}

async function networkFirst(event, cacheName) {
  const request = event.request;
  try {
    const response = await fetch(request);
    event.waitUntil(save(cacheName, request, response.clone()));
    return response;
  } catch (error) {
    const cached = await caches.match(request, { cacheName });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(event, cacheName) {
  const request = event.request;
  const cached = await caches.match(request, { cacheName });
  if (cached) return cached;
  const response = await fetch(request);
  event.waitUntil(save(cacheName, request, response.clone()));
  return response;
}

function page(event) {
  const request = event.request;
  const network = fetch(request);
  // Register the save now: by the time the network answers, a saved copy may
  // already have been served and the request would no longer accept waitUntil.
  event.waitUntil(network.then(response => {
    if (response.ok && response.type === 'basic') return save(PAGES, request, response.clone());
  }).catch(() => {}));
  return (async () => {
    const cache = await caches.open(PAGES);
    const cached = await cache.match(request) ||
      (new URL(request.url).pathname === '/' ? await cache.match('/', { ignoreSearch: true }) : undefined);
    if (!cached) {
      try { return await network; } catch (_) { return (await cache.match(OFFLINE_PAGE)) || Response.error(); }
    }
    // A slow connection gets the saved copy; the network copy still replaces it when it arrives.
    const timeout = new Promise(resolve => setTimeout(() => resolve(cached), PAGE_TIMEOUT_MS));
    return Promise.race([network.catch(() => cached), timeout]);
  })();
}

// Where a request is saved and which copy wins: null leaves it to the network.
function route(url) {
  if (url.origin === self.location.origin) {
    // Sign-in, sync and other API calls always go straight to the network.
    if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return null;
    return { cache: FILES, first: 'network' };
  }
  if (url.hostname === SHARE_HOST) return null;
  if (url.hostname === 'assets.diveatlas.site') {
    if (url.pathname.startsWith('/site-photos/')) return { cache: PHOTOS, first: 'cache' };
    // Data-layer tiles (_tiles/) stay with the browser's own cache; there are too many to keep.
    if (url.pathname.startsWith('/releases/') && !/_tiles\//.test(url.pathname)) return { cache: DATA, first: 'cache' };
    return null;
  }
  if (url.hostname === BASEMAP_HOST) {
    // Styles and the tile index (which names the current tile version) can change;
    // tiles, sprites and glyphs sit at versioned or fixed URLs.
    if (url.pathname.startsWith('/styles/') || /^\/[a-z_]+\/?$/.test(url.pathname)) return { cache: FILES, first: 'network' };
    if (url.pathname.startsWith('/sprites/') || url.pathname.startsWith('/fonts/')) return { cache: FILES, first: 'cache' };
    return { cache: BASEMAP, first: 'cache' };
  }
  if (CDN_HOSTS.includes(url.hostname)) return { cache: FILES, first: 'cache' };
  if (url.hostname === 'fonts.googleapis.com') return { cache: FILES, first: 'network' };
  return null;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const where = route(url);
  if (!where) return;
  if (request.mode === 'navigate') return event.respondWith(page(event));
  return event.respondWith(where.first === 'cache' ? cacheFirst(event, where.cache) : networkFirst(event, where.cache));
});

// On a first visit the page and its files load before this worker is in
// control, so the fetch handler never sees them. The page (js/offline-support.js)
// sends their addresses once the worker is ready; keep the ones not saved yet.
async function keep(href, pageUrl) {
  let url;
  try { url = new URL(href, self.location.origin); } catch (_) { return; }
  url.hash = '';
  const isPage = url.href === pageUrl;
  const cacheName = isPage ? PAGES : route(url)?.cache;
  if (!cacheName || await caches.match(url.href, { cacheName })) return;
  try {
    const sameOrigin = url.origin === self.location.origin;
    // Most copies are still in the browser's HTTP cache, so this rarely downloads again.
    const response = await fetch(url.href, { cache: 'force-cache', credentials: sameOrigin ? 'same-origin' : 'omit' })
      .catch(() => sameOrigin ? Promise.reject() : fetch(url.href, { cache: 'force-cache', mode: 'no-cors' }));
    if (isPage && !(response.ok && response.type === 'basic')) return;
    await save(cacheName, url.href, response);
  } catch (_) {
    // Not kept; the fetch handler saves it the next time it is used.
  }
}

self.addEventListener('message', event => {
  const data = event.data;
  if (!data || data.type !== 'diveatlas-keep' || !Array.isArray(data.urls) || !event.source) return;
  const pageUrl = event.source.url.split('#')[0];
  // Only the sending page itself is saved as a page; everything else must pass route().
  const urls = [...new Set(data.urls.filter(url => typeof url === 'string'))].slice(0, 400);
  event.waitUntil((async () => {
    for (let i = 0; i < urls.length; i += 6) await Promise.all(urls.slice(i, i + 6).map(url => keep(url, pageUrl)));
  })());
});
