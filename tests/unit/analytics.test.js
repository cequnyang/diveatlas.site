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
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key), values };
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

function loadActions({ pathname = '/' } = {}) {
  const beacons = [];
  const listeners = [];
  const observers = {};
  const doc = {
    documentElement: { lang: 'en', scrollHeight: 3000 }, visibilityState: 'visible',
    addEventListener(type, handler, capture) { listeners.push({ type, handler, capture }); },
    querySelector: () => null
  };
  const context = {
    window: { DiveAtlasAnalytics: { q: [] }, innerWidth: 390, scrollY: 0, matchMedia: () => ({ matches: true }),
      addEventListener() {}, removeEventListener() {} },
    location: { hostname: 'diveatlas.site', pathname },
    navigator: { sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
    document: doc,
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    Element: class {},
    PerformanceObserver: class {
      constructor(callback) { this.callback = callback; }
      observe({ type }) { observers[type] = entries => this.callback({ getEntries: () => entries }); }
    },
    performance: { now: () => 0 },
    fetch: () => Promise.resolve(), setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: fn => fn()
  };
  vm.runInNewContext(source, context);
  const element = (props) => Object.assign(new context.Element(), { matches: () => false, closest: () => null, ...props });
  const fire = (type, target, isTrusted = true) => listeners.filter(l => l.type === type).forEach(l => l.handler({ type, target, isTrusted }));
  return { beacons, fire, element, observers, doc, listeners };
}

test('layer toggles, temperature tabs and filters report key actions; scripted changes do not', async () => {
  const { beacons, fire, element } = loadActions();
  const toggle = element({ id: 'reefLayerToggle', checked: false, dataset: { layer: 'reef' }, matches: s => s.startsWith('.layer-toggle-input') });
  fire('change', toggle);
  fire('change', toggle, false);
  const tabButton = element({ dataset: { temperatureTab: 'profile' } });
  fire('click', element({ closest: s => s === '[data-temperature-tab]' ? tabButton : null }));
  const speciesLink = element({ dataset: { siteSpeciesLink: 'whale-shark' } });
  fire('click', element({ closest: s => s === 'a[data-site-species-link]' ? speciesLink : null }));
  const host = element({ id: 'diveLayerFilterFeaturePickerHost' });
  fire('change', element({ closest: s => s.startsWith('[id^="diveLayerFilter"]') ? host : null }));
  await new Promise(resolve => setTimeout(resolve, 1600));
  const actions = beacons.filter(b => b.name === 'ui_action').map(b => b.props);
  assert.deepEqual(actions, [
    { lang: 'en', kind: 'layer', view: 'reef', action: 'off', surface: 'layers' },
    { lang: 'en', kind: 'popup-tab', view: 'temperature', action: 'profile' },
    { lang: 'en', kind: 'species_from_site_page', view: 'whale-shark' },
    { lang: 'en', kind: 'filter', view: 'feature' }
  ]);
});

test('month changes are debounced to the last value per layer', async () => {
  const { beacons, fire, element } = loadActions();
  const month = value => element({ id: 'temperatureMonth', value, matches: s => s === 'select[id$="Month"]' });
  fire('change', month('3'));
  fire('change', month('7'));
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.deepEqual(beacons.filter(b => b.name === 'ui_action').map(b => [b.props.view, b.props.action]), [['temperature', '7']]);
});

test('performance is sent once when the page is hidden, bucketed with the raw value', () => {
  const { beacons, observers, doc, listeners } = loadActions();
  observers['largest-contentful-paint']([{ startTime: 2100.4 }]);
  observers.event([{ interactionId: 1, duration: 120 }, { interactionId: 2, duration: 640 }, { interactionId: 0, duration: 900 }]);
  observers['layout-shift']([{ value: 0.05, hadRecentInput: false }, { value: 0.5, hadRecentInput: true }]);
  const visibility = () => listeners.filter(l => l.type === 'visibilitychange').forEach(l => l.handler());
  visibility();
  assert.equal(beacons.filter(b => b.name === 'perf').length, 0);
  doc.visibilityState = 'hidden';
  visibility();
  visibility();
  const perf = beacons.filter(b => b.name === 'perf').map(b => [b.props.kind, b.props.view, b.props.action, b.value]);
  assert.deepEqual(perf, [['lcp', 'mobile', '1-2.5s', 2100], ['inp', 'mobile', '500ms-1s', 640], ['cls', 'mobile', '<0.1', 50]]);
});

function loadEntry(referrer, pathname = '/dive-sites/x/') {
  const beacons = [];
  vm.runInNewContext(source, {
    window: { DiveAtlasAnalytics: { q: [] }, localStorage: storage(), sessionStorage: storage(), addEventListener() {} },
    URL, location: { hostname: 'diveatlas.site', pathname },
    navigator: { sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
    document: { referrer, documentElement: { lang: 'en' }, addEventListener() {} },
    Blob: class { constructor(parts) { this.text = parts.join(''); } }, Element: class {},
    fetch: () => Promise.resolve(), setTimeout, clearTimeout
  });
  const visit = beacons.find(beacon => beacon.name === 'visit');
  return [visit.props.surface, visit.props.view];
}

test('a visit records the kind of referrer and the landing path, never the referrer', () => {
  assert.deepEqual(loadEntry(''), ['direct', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://www.google.com/search?q=secret'), ['search', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://www.baidu.com/s?wd=x'), ['search', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://l.facebook.com/'), ['social', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://chatgpt.com/'), ['ai', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://someblog.example/post'), ['other', '/dive-sites/x/']);
  assert.deepEqual(loadEntry('https://diveatlas.site/regions/', '/index.html'), ['internal', '/']);
});

test('a map page reports how many dive sites it opened, once, when hidden', () => {
  const { beacons, doc, listeners } = loadActions();
  const hide = () => listeners.filter(l => l.type === 'visibilitychange').forEach(l => l.handler());
  doc.visibilityState = 'hidden';
  hide();
  hide();
  assert.deepEqual(beacons.filter(b => b.name === 'visit_depth').map(b => b.props.kind), ['0']);
});

function loadErrors() {
  const beacons = [];
  const windowListeners = [];
  const window = { DiveAtlasAnalytics: { q: [] }, innerWidth: 1200, matchMedia: () => ({ matches: false }),
    addEventListener(type, handler) { windowListeners.push({ type, handler }); }, removeEventListener() {} };
  vm.runInNewContext(source, {
    window, URL, location: { hostname: 'diveatlas.site', pathname: '/regions/x/', href: 'https://diveatlas.site/regions/x/' },
    navigator: { onLine: true, sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
    document: { referrer: '', documentElement: { lang: 'en' }, visibilityState: 'visible', addEventListener() {} },
    Blob: class { constructor(parts) { this.text = parts.join(''); } }, Element: class {},
    fetch: () => Promise.resolve(), setTimeout, clearTimeout
  });
  const fire = (type, event) => windowListeners.filter(l => l.type === type).forEach(l => l.handler(event));
  return { beacons, fire, window };
}

test('script errors report kind, file and error type only, at most three per page', () => {
  const { beacons, fire, window } = loadErrors();
  fire('error', { target: window, filename: 'https://diveatlas.site/js/map-app.js?v=9', error: { name: 'TypeError', message: 'secret' } });
  fire('error', { target: window, filename: 'https://diveatlas.site/js/map-app.js?v=9', error: { name: 'TypeError' } });
  fire('error', { target: window, filename: 'chrome-extension://abc/x.js', error: { name: 'Error' } });
  fire('error', { target: { tagName: 'SCRIPT', src: 'https://diveatlas.site/js/area-search.js?v=39' } });
  fire('error', { target: { tagName: 'IMG', src: 'https://diveatlas.site/a.jpg' } });
  fire('unhandledrejection', { reason: { name: 'AbortError' } });
  fire('unhandledrejection', { reason: 'x' });
  const errors = beacons.filter(b => b.name === 'client_error').map(b => [b.props.kind, b.props.view, b.props.action]);
  assert.deepEqual(errors, [['js', 'map-app.js', 'typeerror'], ['resource', 'area-search.js', 'script'], ['promise', 'promise', 'aborterror']]);
  assert.ok(!JSON.stringify(beacons).includes('secret'));
});

test('pages opened offline are counted and sent once back online', () => {
  const local = storage();
  const run = onLine => {
    const beacons = [];
    vm.runInNewContext(source, {
      window: { DiveAtlasAnalytics: { q: [] }, localStorage: local, sessionStorage: storage(), matchMedia: () => ({ matches: true }), addEventListener() {} },
      URL, location: { hostname: 'diveatlas.site', pathname: '/dive-log/' },
      navigator: { onLine, sendBeacon(url, blob) { beacons.push(JSON.parse(blob.text)); return true; } },
      document: { referrer: '', documentElement: { lang: 'en' }, addEventListener() {} },
      Blob: class { constructor(parts) { this.text = parts.join(''); } }, Element: class {},
      fetch: () => Promise.resolve(), setTimeout, clearTimeout
    });
    return beacons.filter(b => b.name === 'offline_use').map(b => [b.props.kind, b.value]);
  };
  assert.deepEqual(run(false), []);
  assert.deepEqual(run(false), []);
  assert.deepEqual(run(true), [['app', 2]]);
  assert.deepEqual(run(true), []);
});

test('guide and species links on the map report where they were clicked', () => {
  const { beacons, fire, element } = loadActions();
  for (const action of ['destination_from_search', 'destination_from_welcome', 'destination_from_popup', 'destination_from_label', 'species_from_popup', 'species_from_label', 'other_thing']) {
    const link = element({ dataset: { uiAction: action } });
    fire('click', element({ closest: s => s === 'a[data-ui-action]' ? link : null }));
  }
  assert.deepEqual(beacons.filter(b => b.name === 'ui_action').map(b => b.props.kind),
    ['destination_from_search', 'destination_from_welcome', 'destination_from_popup', 'destination_from_label', 'species_from_popup', 'species_from_label']);
});

test('a destination label preview is sent as a ui_action with its kind and surface', () => {
  const { api, beacons } = load();
  api.track('ui_action', { kind: 'destination_label_preview', surface: 'touch' });
  assert.deepEqual(beacons.map(beacon => JSON.parse(beacon.blob.text)),
    [{ name: 'ui_action', page: 'map', props: { lang: 'zh', kind: 'destination_label_preview', surface: 'touch' } }]);
});
