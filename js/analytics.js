// Privacy-preserving product events for DiveAtlas.
//
// Page views come from Cloudflare Web Analytics (no cookies). This adds a small
// allowlist of product events, sent with sendBeacon to /api/events, where the
// auth Worker writes them to Workers Analytics Engine. No cookies, identifiers or
// IP addresses are stored. Events are sent only on the production hostnames and
// are skipped when the browser signals Do Not Track or Global Privacy Control.
//
// Usage: window.DiveAtlasAnalytics?.track('trip_save', { surface: 'map' })
// The build injects a queue stub before this script, so early calls are kept.
(() => {
  'use strict';
  const ENDPOINT = '/api/events';
  const HOSTS = new Set(['diveatlas.site', 'www.diveatlas.site']);
  const EVENTS = new Set([
    'search_no_results', 'site_suggestion_open', 'trip_save', 'share', 'map_view', 'welcome_finish',
    'trip_reminder', 'site_open', 'search_select', 'trip_open', 'visit', 'share_visit', 'ui_action', 'perf', 'content_save',
    'client_error', 'visit_depth', 'offline_use'
  ]);
  // The date of the last visit, kept only where events are sent, so a visit
  // can say how long since the previous one. No identifier is stored.
  const LAST_VISIT_KEY = 'diveatlas-last-visit';
  const SESSION_VISIT_KEY = 'diveatlas-visit-sent';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const PROP_KEYS = new Set(['platform', 'surface', 'view', 'action', 'step', 'q', 'lang', 'kind']);
  const MAX_VALUE = 60;

  function enabled() {
    try {
      if (!HOSTS.has(location.hostname)) return false;
      if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function pageType() {
    const path = location.pathname;
    if (path === '/' || path === '/index.html') return 'map';
    if (path === '/dive-site.html' || /^\/dive-sites\/[^/]+\/$/.test(path) && !path.startsWith('/dive-sites/page/')) return 'site';
    if (path.startsWith('/dive-sites/')) return 'site-directory';
    if (path.startsWith('/regions/')) return path === '/regions/' ? 'region-directory' : 'region';
    if (path.startsWith('/compare/')) return 'compare';
    if (path.startsWith('/destinations/')) return 'destinations';
    return 'other';
  }

  function cleanProps(props) {
    const clean = {};
    if (!props || typeof props !== 'object') return clean;
    for (const [key, value] of Object.entries(props)) {
      if (!PROP_KEYS.has(key) || value === undefined || value === null) continue;
      clean[key] = String(value).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_VALUE);
    }
    return clean;
  }

  let sitesOpened = 0;
  // value: an optional measurement (milliseconds, or CLS x 1000) for perf events.
  function send(name, props, value) {
    if (!EVENTS.has(name) || !enabled()) return;
    let lang = '';
    try { lang = document.documentElement.lang || ''; } catch (_) {}
    const payload = { name, page: pageType(), props: cleanProps({ lang, ...props }) };
    if (Number.isFinite(value) && value >= 0) payload.value = Math.round(value);
    if (name === 'site_open') sitesOpened += 1;
    const body = JSON.stringify(payload);
    try {
      // text/plain keeps the beacon a simple same-origin request.
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
      fetch(ENDPOINT, { method: 'POST', body, keepalive: true, credentials: 'omit',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }).catch(() => {});
    } catch (_) {}
  }

  const timers = new Map();
  function trackDebounced(key, name, props, delay = 1500) {
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => { timers.delete(key); send(name, props); }, delay));
  }

  // Share buttons live in shared dialogs on every page; one delegated listener covers them.
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const surface = pageType();
    const platformButton = target.closest('[data-share-platform]');
    if (platformButton) return send('share', { platform: platformButton.dataset.sharePlatform, surface });
    if (target.closest('#shareCopyButton, #sharePreviewCopyButton')) return send('share', { platform: 'copy', surface });
    if (target.closest('#shareNativeButton')) return send('share', { platform: 'native', surface });
    if (target.closest('#diveSearchSuggestButton')) send('site_suggestion_open', { surface });
  }, true);

  // One visit event per browser session, with the gap since the last visit:
  // new, same-day, 1-6d, 7-29d or 30d+.
  function visitGap(last, now) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(last || '')) return 'new';
    const days = Math.floor((Date.parse(`${now}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / DAY_MS);
    if (!Number.isFinite(days) || days < 0) return 'new';
    if (days === 0) return 'same-day';
    if (days < 7) return '1-6d';
    if (days < 30) return '7-29d';
    return '30d+';
  }
  // Where a session starts: the referrer's kind (never the referrer itself)
  // and the landing path, which is a public page address.
  const SEARCH_HOSTS = /(^|\.)(google|bing|baidu|duckduckgo|yandex|ecosia|yahoo|naver|sogou|so|qwant|brave|startpage|seznam)\.[a-z.]+$/;
  const SOCIAL_HOSTS = /(^|\.)(facebook|instagram|t|twitter|x|reddit|pinterest|youtube|tiktok|linkedin|weibo|xiaohongshu|zhihu|threads|whatsapp|telegram|line|wechat|weixin|qq|douban|bilibili|vk)\.[a-z.]+$/;
  function entry() {
    let surface = 'direct';
    try {
      const host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : '';
      if (host && !HOSTS.has(host)) {
        surface = SEARCH_HOSTS.test(host) ? 'search' : SOCIAL_HOSTS.test(host) ? 'social'
          : /(^|\.)(chatgpt|openai|perplexity|claude|gemini|copilot)\.[a-z.]+$/.test(host) ? 'ai' : 'other';
      } else if (host) {
        surface = 'internal';
      }
    } catch (_) {}
    let view = '';
    try { view = String(location.pathname || '/').replace(/\/index\.html$/, '/').slice(0, MAX_VALUE); } catch (_) {}
    return { surface, view };
  }
  function displayMode() {
    try {
      return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true ? 'app' : 'browser';
    } catch (_) {
      return 'browser';
    }
  }
  function sendVisit() {
    if (!enabled()) return;
    try {
      if (window.sessionStorage.getItem(SESSION_VISIT_KEY)) return;
      window.sessionStorage.setItem(SESSION_VISIT_KEY, '1');
      const today = new Date().toISOString().slice(0, 10);
      const kind = visitGap(window.localStorage.getItem(LAST_VISIT_KEY), today);
      window.localStorage.setItem(LAST_VISIT_KEY, today);
      send('visit', { kind, ...entry(), step: displayMode() });
    } catch (_) {}
  }

  // A page opened from a DiveAtlas share link, so shares can be compared with
  // the visits they bring. Kinds: site (dive-site card), map (map view),
  // trip (?trip=) and log (/dive-log/#log=). Sent once per link per session.
  function shareArrival() {
    try {
      const path = location.pathname || '';
      const params = new URLSearchParams(location.search || '');
      if (params.has('shareSiteId') || params.has('shareTarget')) return 'site';
      const onMap = path === '/' || path === '/index.html';
      if (onMap && params.get('trip')) return 'trip';
      if (onMap && params.has('z') && params.has('layers')) return 'map';
      if (path.startsWith('/dive-log/') && /(?:^#|&)log=/.test(location.hash || '')) return 'log';
    } catch (_) {}
    return '';
  }
  function sendShareVisit() {
    const kind = shareArrival();
    if (!kind || !enabled()) return;
    try {
      const key = `diveatlas-share-visit:${kind}:${location.search || ''}${kind === 'log' ? location.hash : ''}`.slice(0, 200);
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch (_) {}
    send('share_visit', { kind });
  }

  // Key map and page actions, seen through the controls' own trusted events so
  // the page code needs no calls. kind: layer, month, filter, popup-tab, scroll, species_from_site_page.
  function onChange(event) {
    if (!event.isTrusted) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.matches('.layer-toggle-input[data-layer]')) {
      return send('ui_action', { kind: 'layer', view: target.dataset.layer, action: target.checked ? 'on' : 'off',
        surface: /^tutorial/.test(target.id) ? 'welcome' : 'layers' });
    }
    if (target.matches('select[id$="Month"]')) {
      const layer = target.id.replace(/Month$/, '');
      return trackDebounced(`month:${layer}`, 'ui_action', { kind: 'month', view: layer, action: target.value });
    }
    const filterHost = target.closest('[id^="diveLayerFilter"][id$="PickerHost"]');
    if (filterHost) {
      const filter = filterHost.id.replace(/^diveLayerFilter|PickerHost$/g, '').toLowerCase();
      trackDebounced(`filter:${filter}`, 'ui_action', { kind: 'filter', view: filter });
    }
  }
  function onClick(event) {
    if (!event.isTrusted) return;
    const link = event.target instanceof Element ? event.target.closest('a[data-ui-action]') : null;
    if (link && /^(destination|species)_from_[a-z]+$/.test(link.dataset.uiAction)) return send('ui_action', { kind: link.dataset.uiAction });
    const tab = event.target instanceof Element ? event.target.closest('[data-temperature-tab]') : null;
    if (tab) send('ui_action', { kind: 'popup-tab', view: 'temperature', action: tab.dataset.temperatureTab });
    const species = event.target instanceof Element ? event.target.closest('a[data-site-species-link]') : null;
    if (species) send('ui_action', { kind: 'species_from_site_page', view: species.dataset.siteSpeciesLink });
  }
  // How far down a dive-site page visitors read: 50% and 90%, once each.
  function watchScrollDepth() {
    if (pageType() !== 'site') return;
    const marks = [50, 90];
    let ticking = false;
    const check = () => {
      ticking = false;
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight;
      if (scrollable < 200) return;
      const depth = 100 * window.scrollY / scrollable;
      while (marks.length && depth >= marks[0]) send('ui_action', { kind: 'scroll', action: String(marks.shift()) });
      if (!marks.length) window.removeEventListener('scroll', onScroll);
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } };
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Real-user performance, bucketed and with the raw value for percentiles:
  // LCP, INP (slowest interaction), CLS, and on the map the time until the
  // first dive markers show. Sent once per page, when it is hidden.
  function deviceClass() {
    try {
      return window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768 ? 'mobile' : 'desktop';
    } catch (_) {
      return 'desktop';
    }
  }
  function bucket(kind, value) {
    const limits = {
      lcp: [[1000, '<1s'], [2500, '1-2.5s'], [4000, '2.5-4s'], [8000, '4-8s']],
      markers: [[1000, '<1s'], [2500, '1-2.5s'], [4000, '2.5-4s'], [8000, '4-8s']],
      inp: [[200, '<200ms'], [500, '200-500ms'], [1000, '500ms-1s']],
      cls: [[100, '<0.1'], [250, '0.1-0.25']]
    }[kind];
    const hit = limits.find(([limit]) => value < limit);
    return hit ? hit[1] : `${kind === 'cls' ? '0.25' : kind === 'inp' ? '1s' : '8s'}+`;
  }
  function watchPerformance() {
    if (!enabled() || typeof PerformanceObserver !== 'function') return;
    const metrics = {};
    const observe = (type, handle, options = {}) => {
      try { new PerformanceObserver(list => list.getEntries().forEach(handle)).observe({ type, buffered: true, ...options }); } catch (_) {}
    };
    observe('largest-contentful-paint', entry => { metrics.lcp = entry.startTime; });
    observe('event', entry => {
      if (entry.interactionId) metrics.inp = Math.max(metrics.inp || 0, entry.duration);
    }, { durationThreshold: 40 });
    observe('layout-shift', entry => {
      if (!entry.hadRecentInput) metrics.cls = (metrics.cls || 0) + entry.value * 1000;
    });
    if (pageType() === 'map') {
      const started = performance.now();
      const poll = setInterval(() => {
        if (document.querySelector('.leaflet-diveSite-pane path, .leaflet-diveSite-pane .map-count-cluster')) {
          metrics.markers = performance.now();
          clearInterval(poll);
        } else if (performance.now() - started > 60000) {
          clearInterval(poll);
        }
      }, 250);
    }
    let sent = false;
    const flush = () => {
      if (sent || document.visibilityState !== 'hidden') return;
      sent = true;
      const device = deviceClass();
      for (const kind of ['lcp', 'inp', 'cls', 'markers']) {
        if (!Number.isFinite(metrics[kind])) continue;
        send('perf', { kind, view: device, action: bucket(kind, metrics[kind]) }, metrics[kind]);
      }
    };
    document.addEventListener('visibilitychange', flush);
  }

  const queued = Array.isArray(window.DiveAtlasAnalytics?.q) ? window.DiveAtlasAnalytics.q : [];
  window.DiveAtlasAnalytics = Object.freeze({ track: send, trackDebounced });
  queued.forEach(([name, props]) => send(name, props));
  sendVisit();
  sendShareVisit();
  // Script errors and failed script or stylesheet loads, at most three per
  // page: the kind, the file name and the error type. Never the message,
  // stack or page data. Browser extensions are ignored.
  const reportedErrors = new Set();
  function fileName(url) {
    try {
      const parsed = new URL(url, location.href);
      if (!HOSTS.has(parsed.hostname) && parsed.hostname !== location.hostname) return 'external';
      return parsed.pathname.split('/').pop().slice(0, MAX_VALUE) || 'page';
    } catch (_) {
      return 'unknown';
    }
  }
  function reportError(kind, view, action) {
    const key = `${kind}|${view}|${action}`;
    if (reportedErrors.size >= 3 || reportedErrors.has(key)) return;
    reportedErrors.add(key);
    send('client_error', { kind, view, action });
  }
  function onError(event) {
    const target = event.target;
    if (target && target !== window && typeof target.tagName === 'string') {
      const tag = target.tagName.toLowerCase();
      if (tag === 'script' || (tag === 'link' && /stylesheet/i.test(target.rel || ''))) {
        reportError('resource', fileName(target.src || target.href || ''), tag);
      }
      return;
    }
    const source = String(event.filename || '');
    if (/^(chrome|moz|safari|safari-web)-extension:/.test(source)) return;
    reportError('js', source ? fileName(source) : 'inline', String(event.error?.name || 'Error'));
  }
  function onRejection(event) {
    const reason = event.reason;
    const name = reason && typeof reason === 'object' ? String(reason.name || 'Error') : typeof reason;
    if (/^(chrome|moz|safari)-extension:/.test(String(reason?.stack || ''))) return;
    reportError('promise', 'promise', name);
  }

  // How many dive sites one map page opens, sent with the page's last state.
  function depthBucket(count) {
    if (count <= 0) return '0';
    if (count === 1) return '1';
    if (count <= 3) return '2-3';
    if (count <= 9) return '4-9';
    return '10+';
  }
  function watchVisitDepth() {
    if (pageType() !== 'map') return;
    let sent = false;
    document.addEventListener('visibilitychange', () => {
      if (sent || document.visibilityState !== 'hidden') return;
      sent = true;
      send('visit_depth', { kind: depthBucket(sitesOpened) });
    });
  }

  // Pages opened with no connection are counted on the device and sent once
  // it is back online, as one offline_use event with the count.
  const OFFLINE_KEY = 'diveatlas-offline-pages';
  function watchOffline() {
    try {
      if (navigator.onLine === false) {
        const count = Number(window.localStorage.getItem(OFFLINE_KEY) || 0);
        window.localStorage.setItem(OFFLINE_KEY, String(Math.min(count + 1, 999)));
      }
      const flush = () => {
        const count = Number(window.localStorage.getItem(OFFLINE_KEY) || 0);
        if (!count || navigator.onLine === false) return;
        window.localStorage.removeItem(OFFLINE_KEY);
        send('offline_use', { kind: displayMode() }, count);
      };
      flush();
      window.addEventListener('online', flush);
    } catch (_) {}
  }

  // Installing the app is a strong sign someone will come back.
  try { window.addEventListener('appinstalled', () => send('content_save', { kind: 'app-install' })); } catch (_) {}
  // Measurement must never break the page.
  try {
    if (enabled()) {
      document.addEventListener('change', onChange, true);
      document.addEventListener('click', onClick, true);
      watchScrollDepth();
      window.addEventListener('error', onError, true);
      window.addEventListener('unhandledrejection', onRejection);
      watchVisitDepth();
      watchOffline();
    }
    watchPerformance();
  } catch (_) {}
})();
