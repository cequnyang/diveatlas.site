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
    ['DiveAtlasTripCopy', '/js/saved-trips-i18n.js?v=8'],
    ['DiveAtlasSearchResultsMenu', '/js/search-results-menu.js?v=20'],
    ['DiveAtlasTripCloud', '/js/trip-cloud.js?v=2'],
    ['DiveAtlasTripReminder', '/js/trip-reminder.js?v=1'],
    ['DiveAtlasTripCard', '/js/trip-card.js?v=2'],
    ['DiveAtlasShare', '/js/share-dialog.js?v=3'],
    ['DiveAtlasSavedTrips', '/js/saved-trips.js?v=26']
  ];
  const STYLES = ['/assets/map-welcome.css?v=8', '/assets/site-contributions.css?v=3', '/assets/share-dialog.css?v=3', '/assets/saved-trips.css?v=25', '/assets/saved-trips-page.css?v=1'];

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
  // A dive site's own page: the site it describes, as the map would describe it.
  // Pre-rendered site pages carry it in their markup; the site page template
  // (dive-site.html) writes the same markup once the site's data has loaded.
  function readPageSite() {
    const main = document.querySelector('#detailPage[data-site-id], main[data-site-id]');
    const title = document.getElementById('site-title');
    if (!main || !title) return null;
    let place = null;
    for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const items = [JSON.parse(node.textContent)].flat().flatMap(item => item?.['@graph'] || [item]);
        place = items.find(item => item?.['@type'] === 'Place' && item.geo) || place;
      } catch (_) { /* not ours */ }
    }
    const lat = Number(place?.geo?.latitude), lng = Number(place?.geo?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const crumbs = [...document.querySelectorAll('.breadcrumbs a')].map(link => link.textContent.trim()).filter(Boolean);
    const country = String(place.address?.addressCountry || crumbs.at(-1) || '');
    return {
      id:main.dataset.siteId, name:title.textContent.trim(), lat, lng,
      location:country, country, region:crumbs.length > 2 ? crumbs.at(-2) : ''
    };
  }
  let pageSite = null;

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
    describe: id => ((pageSite ||= readPageSite()) && id === pageSite.id ? { id:pageSite.id, name:pageSite.name, lat:pageSite.lat, lng:pageSite.lng, location:pageSite.location } : null),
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

  // The trip copy for languages other than English lives in the map's text
  // file for that language (see js/saved-trips-i18n.js). The map page loads
  // it; here it loads with the panel and again whenever the language changes.
  const PACKS = ['zh', 'ja', 'fr', 'de', 'nl', 'it', 'ru', 'pt', 'sv', 'no', 'es', 'ko', 'id'];
  const packFor = value => {
    const base = String(value || '').toLowerCase().split(/[-_]/)[0];
    const pack = base === 'nb' ? 'no' : base;
    return PACKS.includes(pack) ? pack : null;
  };
  // Resolves true once this page's language has trip copy it did not have before.
  function loadTripCopy() {
    const pack = packFor(lang());
    if (!pack || window.DiveAtlasMapLanguagePacks?.[pack]?.DiveAtlasTripCopy) return Promise.resolve(false);
    const src = window.DiveAtlasMapLanguage?.packUrl?.(pack) || `/js/i18n/map-app/${pack}.js`;
    return loadScript(src.startsWith('/') ? src : `/${src}`)
      .then(() => Boolean(window.DiveAtlasMapLanguagePacks?.[pack]?.DiveAtlasTripCopy))
      // English copy still works without it.
      .catch(error => { console.warn('My trips is showing English:', error); return false; });
  }

  let ready = null, mounted = false;
  function load() {
    ready ||= (async () => {
      STYLES.forEach(addStyle);
      await Promise.all([
        ...SCRIPTS.filter(([name]) => !window[name]).map(([, src]) => loadScript(src)),
        loadTripCopy()
      ]);
      window.DiveAtlasSavedTrips.mount(adapter);
      mounted = true;
    })().catch(error => { ready = null; console.warn('My trips is unavailable:', error); throw error; });
    return ready;
  }
  // Switching language: fetch that language's copy, then have the panel redraw.
  new MutationObserver(() => {
    if (!mounted) return;
    loadTripCopy().then(loaded => {
      if (loaded) document.dispatchEvent(new CustomEvent('diveatlas:trip-copy-change'));
    });
  }).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });

  window.DiveAtlasSavedTripsPage = Object.freeze({ load });

  // On a dive site's page, "Save to trip" and "I dived here" sit beside the
  // title's share button, as bookmark and check-in sit beside share in the
  // map's site sheet.
  const BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 4h12v17l-6-4-6 4Z" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/></svg>';
  function installTitleActions() {
    const share = document.getElementById('siteTitleShareButton');
    if (!share || share.parentElement.classList.contains('site-title-actions')) return;
    pageSite = readPageSite();
    if (!pageSite) return;
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'site-title-share site-title-action saved-trips-save';
    save.dataset.saveTripSite = pageSite.id;
    save.setAttribute('aria-label', 'Save to trip');
    save.title = 'Save to trip';
    save.innerHTML = BOOKMARK;
    const dived = document.createElement('button');
    dived.type = 'button';
    dived.className = 'site-title-share site-title-action dive-log-toggle dive-log-toggle--icon';
    const logData = { site:pageSite.id, name:pageSite.name, lat:pageSite.lat, lng:pageSite.lng, country:pageSite.country, region:pageSite.region };
    Object.entries(logData).forEach(([key, value]) => { dived.dataset[`diveLog${key[0].toUpperCase()}${key.slice(1)}`] = value; });
    dived.setAttribute('aria-pressed', 'false');
    dived.hidden = true;
    // One group, so the three icons wrap together beside or under the title.
    const group = document.createElement('span');
    group.className = 'site-title-actions';
    share.replaceWith(group);
    group.append(save, dived, share);
    // dive-log.js paints every check-in button, and binds their clicks, once loaded.
    addStyle('/assets/dive-log.css?v=5');
    loadScript('/js/dive-log-i18n.js?v=1')
      .then(() => loadScript('/js/dive-log.js?v=7'))
      .then(() => { window.DiveAtlasDiveLog?.paint(dived); dived.hidden = false; })
      .catch(error => { dived.remove(); console.warn('The dive log is unavailable:', error); });
    // The trip panel keeps this state current once it has mounted.
    save.classList.toggle('is-saved', Boolean(storedTrips().trips?.some(trip => trip.sites?.some(site => site.id === pageSite.id))));
  }
  installTitleActions();
  if (document.querySelector('.site-hero, #detailPage, main[data-site-id]') || location.pathname.startsWith('/dive-sites/')) {
    new MutationObserver(installTitleActions).observe(document.documentElement, { childList:true, subtree:true });
  }

  // Until the panel has mounted (and bound its own click handlers), the first
  // click on My trips or a save button loads it and then repeats the click.
  document.addEventListener('click', event => {
    const target = event.target.closest?.('#savedTripsButton, [data-save-trip-site]');
    if (!target || document.getElementById('savedTripsPanel')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    load().then(() => target.click()).catch(() => {});
  }, { capture:true });
  // Load once the page is idle so the count badge appears without a click.
  const idle = window.requestIdleCallback || (callback => setTimeout(callback, 1200));
  const start = () => idle(() => { load().catch(() => {}); });
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once:true });
})();
