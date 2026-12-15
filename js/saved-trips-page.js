// My trips on pages without the map (site details, browse lists, compare,
// dive log...). The shared header carries the same My trips button as the map
// page; this file loads the trip panel behind it and gives the panel a page
// adapter. Actions that need the map, such as opening a saved site or
// resuming a trip's map view, go to the map page instead.
(() => {
  'use strict';
  if (window.DiveAtlasSavedTripsPage || document.getElementById('topMenuBar')) return;
  const KEY = 'diveatlas-saved-trips-v1';
  // Same files and versions as index.html, so the browser cache is shared.
  const SCRIPTS = [
    ['DiveAtlasTripCopy', '/js/saved-trips-i18n.js?v=7'],
    ['DiveAtlasSearchResultsMenu', '/js/search-results-menu.js?v=20'],
    ['DiveAtlasTripCloud', '/js/trip-cloud.js?v=2'],
    ['DiveAtlasTripReminder', '/js/trip-reminder.js?v=1'],
    ['DiveAtlasTripCard', '/js/trip-card.js?v=2'],
    ['DiveAtlasShare', '/js/share-dialog.js?v=3'],
    ['DiveAtlasSavedTrips', '/js/saved-trips.js?v=24']
  ];
  const STYLES = ['/assets/map-welcome.css?v=5', '/assets/saved-trips.css?v=24', '/assets/saved-trips-page.css?v=1'];

  // Scripts download in parallel but run in order (async = false).
  const loadScript = src => new Promise((resolve, reject) => {
    const path = src.split('?')[0];
    if ([...document.scripts].some(node => node.getAttribute('src')?.split('?')[0] === path)) { resolve(); return; }
    const script = document.createElement('script');
    script.async = false;
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`My trips could not load ${src}`));
    document.head.append(script);
  });
  const addStyle = href => {
    const path = href.split('?')[0];
    if ([...document.querySelectorAll('link[rel="stylesheet"]')].some(node => node.getAttribute('href')?.split('?')[0] === path)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  };

  const storedTrips = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; }
  };
  const mapUrl = query => `/${query ? `?${query}` : ''}`;
  const lang = () => document.documentElement.lang || 'en';

  function depthText(site) {
    const [min, max, recorded] = [site.depthMin, site.depthMax, site.recordedDepth].map(value => value == null ? null : Number(value));
    const format = value => `${Math.round(value)} m`;
    if (Number.isFinite(min) && Number.isFinite(max) && max > min) return `${Math.round(min)}–${format(max)}`;
    const single = [max, min, recorded].find(value => Number.isFinite(value) && value > 0);
    return single ? format(single) : '';
  }

  // Swipe the mobile sheet down by its handle to close it, as on the map.
  function bindSheetDrag(handle, surface, onDismiss) {
    if (!handle) return;
    let start = null;
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      start = { y:event.clientY, id:event.pointerId };
      handle.setPointerCapture?.(event.pointerId);
      surface.classList.add('mobile-vertical-dragging');
    });
    handle.addEventListener('pointermove', event => {
      if (!start || event.pointerId !== start.id) return;
      surface.style.setProperty('--mobile-panel-drag-y', `${Math.max(0, event.clientY - start.y)}px`);
    });
    const end = event => {
      if (!start || event.pointerId !== start.id) return;
      const distance = event.clientY - start.y;
      start = null;
      surface.classList.remove('mobile-vertical-dragging');
      surface.style.removeProperty('--mobile-panel-drag-y');
      if (event.type === 'pointerup' && distance > 72) onDismiss();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function closeHeaderMenus() {
    for (const id of ['seoMenuButton', 'seoLanguageButton']) {
      const button = document.getElementById(id);
      if (button?.getAttribute('aria-expanded') === 'true') button.click();
    }
  }

  const adapter = {
    prepareOverlay: closeHeaderMenus,
    onOverlayOpen(callback) { document.addEventListener('diveatlas:overlay-open', callback); },
    // A plain <select> is the month picker here; the map's wheel needs the map.
    monthWheel: () => null,
    loadSites: () => Promise.resolve(),
    bindSheetDrag,
    enterSheet() {},
    exitSheet(surface, done) { done(); },
    resetSheet(surface) {
      surface.classList.remove('mobile-sheet-exiting', 'mobile-vertical-dragging');
      surface.style.removeProperty('--mobile-panel-drag-y');
    },
    tripExample(site) {
      const month = new Date().getMonth() + 1;
      const monthName = new Intl.DateTimeFormat(lang(), { month:'long' }).format(new Date(2020, month - 1, 1));
      const location = site.location || site.name;
      const formatName = value => window.DiveAtlasTripCopy.text(lang(), 'exampleName', { location:value, month:monthName });
      return { name:formatName(location.slice(0, Math.max(1, 70 - formatName('').length))), month };
    },
    depth: depthText,
    details: () => '',
    describe: () => null,
    // This page has no map view of its own. Keep the trip's saved map view
    // (the panel stores capture() when it closes), or point at a chosen site.
    capture(siteId) {
      if (siteId) return `site=${encodeURIComponent(siteId)}`;
      const data = storedTrips();
      return data.trips?.find(trip => trip.id === data.active)?.context ?? null;
    },
    restore(query) { window.location.assign(mapUrl(query)); },
    closePopup() {},
    // Open the site on the map. The page unloads, so the returned promise
    // never settles and the panel does not record a context afterwards.
    focus(site) {
      window.location.assign(mapUrl(`site=${encodeURIComponent(site.id)}`));
      return new Promise(() => {});
    },
    onContextChange() {}
  };

  let ready = null;
  function load() {
    ready ||= (async () => {
      STYLES.forEach(addStyle);
      await Promise.all(SCRIPTS.filter(([name]) => !window[name]).map(([, src]) => loadScript(src)));
      window.DiveAtlasSavedTrips.mount(adapter);
    })().catch(error => { ready = null; console.warn('My trips is unavailable:', error); throw error; });
    return ready;
  }

  window.DiveAtlasSavedTripsPage = Object.freeze({ load });
  const button = document.getElementById('savedTripsButton');
  // Until the panel has mounted (and bound its own click handler), the first
  // click loads it and then opens it.
  button?.addEventListener('click', event => {
    if (document.getElementById('savedTripsPanel')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    load().then(() => button.click()).catch(() => {});
  }, { capture:true });
  // Load once the page is idle so the count badge appears without a click.
  const idle = window.requestIdleCallback || (callback => setTimeout(callback, 1200));
  const start = () => idle(() => { load().catch(() => {}); });
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once:true });
})();
