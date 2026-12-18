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
    'trip_reminder', 'site_open', 'search_select', 'trip_open', 'visit', 'share_visit'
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

  function send(name, props) {
    if (!EVENTS.has(name) || !enabled()) return;
    let lang = '';
    try { lang = document.documentElement.lang || ''; } catch (_) {}
    const body = JSON.stringify({ name, page: pageType(), props: cleanProps({ lang, ...props }) });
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
  function sendVisit() {
    if (!enabled()) return;
    try {
      if (window.sessionStorage.getItem(SESSION_VISIT_KEY)) return;
      window.sessionStorage.setItem(SESSION_VISIT_KEY, '1');
      const today = new Date().toISOString().slice(0, 10);
      const kind = visitGap(window.localStorage.getItem(LAST_VISIT_KEY), today);
      window.localStorage.setItem(LAST_VISIT_KEY, today);
      send('visit', { kind });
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

  const queued = Array.isArray(window.DiveAtlasAnalytics?.q) ? window.DiveAtlasAnalytics.q : [];
  window.DiveAtlasAnalytics = Object.freeze({ track: send, trackDebounced });
  queued.forEach(([name, props]) => send(name, props));
  sendVisit();
  sendShareVisit();
})();
