const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../js/analytics.js'), 'utf8');

function load({ hostname = 'diveatlas.site', pathname = '/', doNotTrack = null, queued = [] } = {}) {
  const beacons = [];
  const listeners = [];
  const window = { DiveAtlasAnalytics: { q: queued } };
  const context = {
    window,
    location: { hostname, pathname },
    navigator: {
      doNotTrack,
      sendBeacon(url, blob) { beacons.push({ url, blob }); return true; }
    },
    document: {
      documentElement: { lang: 'zh' },
      addEventListener(type, handler) { listeners.push({ type, handler }); }
    },
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    Element: class {},
    fetch: () => Promise.resolve(),
    setTimeout, clearTimeout
  };
  vm.runInNewContext(source, context);
  return { api: window.DiveAtlasAnalytics, beacons, listeners, context };
}

test('sends allowlisted events with page type and cleaned props', () => {
  const { api, beacons } = load({ pathname: '/dive-sites/1000-rocks/' });
  api.track('share', { platform: 'WhatsApp', secret: 'drop me' });
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0].url, '/api/events');
  assert.deepEqual(JSON.parse(beacons[0].blob.text),
    { name: 'share', page: 'site', props: { lang: 'zh', platform: 'whatsapp' } });
});

test('drops unknown events, non-production hosts and Do Not Track', () => {
  const production = load();
  production.api.track('page_view');
  assert.equal(production.beacons.length, 0);
  const local = load({ hostname: 'localhost' });
  local.api.track('share', { platform: 'x' });
  assert.equal(local.beacons.length, 0);
  const dnt = load({ doNotTrack: '1' });
  dnt.api.track('share', { platform: 'x' });
  assert.equal(dnt.beacons.length, 0);
});

test('replays calls queued by the inline stub', () => {
  const { beacons } = load({ queued: [['trip_save', { kind: 'first-site' }]] });
  assert.equal(beacons.length, 1);
  assert.equal(JSON.parse(beacons[0].blob.text).name, 'trip_save');
});

test('debounced search events send only the last query', async () => {
  const { api, beacons } = load();
  api.trackDebounced('search', 'search_no_results', { q: 'man' }, 5);
  api.trackDebounced('search', 'search_no_results', { q: 'manta point' }, 5);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(beacons.length, 1);
  assert.equal(JSON.parse(beacons[0].blob.text).props.q, 'manta point');
});

test('delegated clicks report the share platform', () => {
  const { listeners, beacons, context } = load({ pathname: '/' });
  const button = Object.assign(new context.Element(), { dataset: { sharePlatform: '微信' } });
  const target = Object.assign(new context.Element(), { closest: selector => selector === '[data-share-platform]' ? button : null });
  listeners.find(listener => listener.type === 'click').handler({ target });
  assert.deepEqual(JSON.parse(beacons[0].blob.text).props, { lang: 'zh', platform: '微信', surface: 'map' });
});
