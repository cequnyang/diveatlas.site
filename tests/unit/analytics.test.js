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

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), values };
}

function loadWithStorage({ last, sessionSent = false, doNotTrack = null, today = '2026-12-15' } = {}) {
  const local = storage(last ? { 'diveatlas-last-visit': last } : {});
  const session = storage(sessionSent ? { 'diveatlas-visit-sent': '1' } : {});
  const beacons = [];
  const window = { DiveAtlasAnalytics: { q: [] }, localStorage: local, sessionStorage: session };
  const RealDate = Date;
  const FixedDate = class extends RealDate { constructor(...args) { super(...(args.length ? args : [`${today}T12:00:00Z`])); } };
  FixedDate.parse = RealDate.parse;
  vm.runInNewContext(source, {
    window, location: { hostname: 'diveatlas.site', pathname: '/' },
    navigator: { doNotTrack, sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
    document: { documentElement: { lang: 'en' }, addEventListener() {} },
    Blob: class { constructor(parts) { this.text = parts.join(''); } }, Element: class {},
    fetch: () => Promise.resolve(), setTimeout, clearTimeout, Date: FixedDate
  });
  return { beacons, local, session };
}

test('a visit reports the gap since the last one and stores only the date', () => {
  const cases = [[undefined, 'new'], ['2026-12-15', 'same-day'], ['2026-12-12', '1-6d'], ['2026-12-01', '7-29d'], ['2026-10-01', '30d+'], ['garbage', 'new']];
  for (const [last, kind] of cases) {
    const { beacons, local } = loadWithStorage({ last });
    assert.deepEqual(beacons.map(beacon => [beacon.name, beacon.props.kind]), [['visit', kind]], String(last));
    assert.deepEqual([...local.values], [['diveatlas-last-visit', '2026-12-15']]);
  }
});

test('a visit is sent once per browser session and never under Do Not Track', () => {
  assert.equal(loadWithStorage({ last: '2026-12-01', sessionSent: true }).beacons.length, 0);
  const dnt = loadWithStorage({ last: '2026-12-01', doNotTrack: '1' });
  assert.equal(dnt.beacons.length, 0);
  // Nothing is stored where events are not sent.
  assert.equal(dnt.local.values.get('diveatlas-last-visit'), '2026-12-01');
  assert.equal(dnt.session.values.size, 0);
});

test('accepts the site, search, trip and visit events', () => {
  const { api, beacons } = load();
  for (const name of ['site_open', 'search_select', 'trip_open', 'trip_reminder']) api.track(name, { kind: 'x' });
  assert.deepEqual(beacons.map(beacon => JSON.parse(beacon.blob.text).name), ['site_open', 'search_select', 'trip_open', 'trip_reminder']);
});

function loadShareVisit({ pathname = '/', search = '', hash = '', sent = {} } = {}) {
  const session = storage(sent);
  const beacons = [];
  const window = { DiveAtlasAnalytics: { q: [] }, localStorage: storage({ 'diveatlas-last-visit': '2026-12-15' }), sessionStorage: session };
  vm.runInNewContext(source, {
    window, URLSearchParams, location: { hostname: 'diveatlas.site', pathname, search, hash },
    navigator: { sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
    document: { documentElement: { lang: 'en' }, addEventListener() {} },
    Blob: class { constructor(parts) { this.text = parts.join(''); } }, Element: class {},
    fetch: () => Promise.resolve(), setTimeout, clearTimeout
  });
  return { shareVisits: beacons.filter(beacon => beacon.name === 'share_visit').map(beacon => beacon.props.kind), session };
}

test('a page opened from a share link reports the kind of share', () => {
  const cases = [
    [{ search: '?z=8&layers=d&site=abc&shareSiteId=abc&shareTarget=map' }, ['site']],
    [{ pathname: '/dive-sites/x/', search: '?shareSiteId=abc&shareTarget=detail' }, ['site']],
    [{ search: '?language=en&z=6&layers=d,t&c=xyz' }, ['map']],
    [{ search: '?trip=abc123' }, ['trip']],
    [{ pathname: '/dive-log/', hash: '#log=abc' }, ['log']],
    [{}, []],
    [{ search: '?site=abc' }, []],
    [{ pathname: '/dive-log/' }, []],
    [{ pathname: '/regions/x/', search: '?trip=abc' }, []]
  ];
  for (const [page, kinds] of cases) assert.deepEqual(loadShareVisit(page).shareVisits, kinds, JSON.stringify(page));
});

test('a share link is reported once per browser session', () => {
  const first = loadShareVisit({ search: '?trip=abc123' });
  assert.deepEqual(first.shareVisits, ['trip']);
  const again = loadShareVisit({ search: '?trip=abc123', sent: Object.fromEntries(first.session.values) });
  assert.deepEqual(again.shareVisits, []);
});
