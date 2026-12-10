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
const OFFLINE_PAGE = '/offline.html';
const PAGE_TIMEOUT_MS = 6000;
// Responses a page cannot read (no CORS) count as several MB each against the
// browser's storage quota, so keep these caches short.
const LIMITS = { [PAGES]: 60, [FILES]: 300, [DATA]: 300, [PHOTOS]: 40 };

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

async function save(cacheName, request, response) {
  // Only complete responses: partial (206), errors and redirects are not kept.
  if (!(response.status === 200 || response.type === 'opaque') || response.redirected) return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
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

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    // Sign-in, sync and other API calls always go straight to the network.
    if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
    if (request.mode === 'navigate') return event.respondWith(page(event));
    return event.respondWith(networkFirst(event, FILES));
  }
  if (url.hostname === 'assets.diveatlas.site') {
    if (url.pathname.startsWith('/site-photos/')) return event.respondWith(cacheFirst(event, PHOTOS));
    // Map tiles stay with the browser's own cache; there are too many to keep.
    if (url.pathname.startsWith('/releases/') && !/_tiles\//.test(url.pathname)) return event.respondWith(cacheFirst(event, DATA));
    return;
  }
  if (['unpkg.com', 'cdn.jsdelivr.net', 'fonts.gstatic.com'].includes(url.hostname)) return event.respondWith(cacheFirst(event, FILES));
  if (url.hostname === 'fonts.googleapis.com') return event.respondWith(networkFirst(event, FILES));
});
