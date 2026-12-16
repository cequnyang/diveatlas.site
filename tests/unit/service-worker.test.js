'use strict';

// sw.js decides which requests it handles. API calls and the share Worker's
// host (share links and their preview cards) must always reach the network.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadWorker() {
  const listeners = {};
  const self = { location: new URL('https://diveatlas.site/sw.js'), addEventListener: (type, fn) => { listeners[type] = fn; } };
  const context = vm.createContext({ self, URL, Promise, setTimeout, caches: {}, fetch: () => Promise.reject(new Error('offline')) });
  vm.runInContext(`${fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8')}\nthis.route = route;`, context);
  return { route: href => context.route(new URL(href)), listeners };
}

const { route, listeners } = loadWorker();

test('API calls, the worker itself and the share host are left to the network', () => {
  for (const href of [
    'https://diveatlas.site/api/auth/me',
    'https://diveatlas.site/api/trips/sync',
    'https://diveatlas.site/api/auth/google',
    'https://diveatlas.site/sw.js',
    'https://share.diveatlas.site/trip/abc/',
    'https://share.diveatlas.site/share/some-site/',
    'https://share.diveatlas.site/image/compare.jpg?a=1',
    'https://assets.diveatlas.site/releases/r1/reef_tiles/3/1/2.pbf',
    'https://example.com/anything'
  ]) assert.equal(route(href), null, href);
});

test('pages, site files, release data and photos are saved', () => {
  assert.deepEqual({ ...route('https://diveatlas.site/') }, { cache: 'diveatlas-files-v1', first: 'network' });
  assert.equal(route('https://diveatlas.site/js/map-app.js?v=3').first, 'network');
  assert.equal(route('https://diveatlas.site/data/dive-site-catalog/v1/all.json').cache, 'diveatlas-files-v1');
  assert.deepEqual({ ...route('https://assets.diveatlas.site/releases/r1/data/a.json') }, { cache: 'diveatlas-data-v1', first: 'cache' });
  assert.equal(route('https://assets.diveatlas.site/site-photos/ab/c.webp').cache, 'diveatlas-photos-v1');
  assert.equal(route('https://unpkg.com/x@1/x.js').first, 'cache');
});

test('viewed basemap tiles are kept; its style and tile index stay fresh', () => {
  assert.deepEqual({ ...route('https://tiles.openfreemap.org/planet/20251210_001001_pt/5/1/2.pbf') }, { cache: 'diveatlas-basemap-v1', first: 'cache' });
  assert.equal(route('https://tiles.openfreemap.org/natural_earth/ne2sr/3/1/2.png').cache, 'diveatlas-basemap-v1');
  assert.deepEqual({ ...route('https://tiles.openfreemap.org/styles/positron') }, { cache: 'diveatlas-files-v1', first: 'network' });
  assert.equal(route('https://tiles.openfreemap.org/planet').first, 'network');
  assert.equal(route('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf').first, 'cache');
  assert.equal(route('https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json').cache, 'diveatlas-files-v1');
});

test('the fetch handler does not answer for API calls, POSTs or the share host', () => {
  const answered = [];
  const event = (url, method = 'GET', mode = 'navigate') => ({ request: { url, method, mode }, respondWith: () => answered.push(url), waitUntil() {} });
  listeners.fetch(event('https://diveatlas.site/api/auth/google'));
  listeners.fetch(event('https://share.diveatlas.site/trip/abc/', 'GET', 'cors'));
  listeners.fetch(event('https://diveatlas.site/dive-log/', 'POST'));
  assert.deepEqual(answered, []);
});

test('first-visit saving ignores messages that are not its own', () => {
  let waited = 0;
  listeners.message({ data: { type: 'other', urls: ['/'] }, source: { url: 'https://diveatlas.site/' }, waitUntil: () => { waited++; } });
  listeners.message({ data: { type: 'diveatlas-keep', urls: '/' }, source: { url: 'https://diveatlas.site/' }, waitUntil: () => { waited++; } });
  assert.equal(waited, 0);
});
