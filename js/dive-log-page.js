// The dive log page: counts, a footprint map and the logged sites grouped by country.
// A /dive-log/#log=… link (dive-log-share.js) shows someone else's log read-only instead.
(() => {
  'use strict';
  const log = window.DiveAtlasDiveLog;
  const copy = window.DiveAtlasDiveLogCopy;
  const root = document.getElementById('diveLog');
  if (!log || !copy || !root) return;

  const lang = () => document.documentElement.lang || 'en';
  const t = key => copy.text(lang(), key);
  const mapNode = document.getElementById('diveLogMap');
  const stats = root.querySelector('[data-dive-log-stats]');
  const empty = root.querySelector('[data-dive-log-empty]');
  const listRoot = root.querySelector('[data-dive-log-list]');
  const share = window.DiveAtlasDiveLogShare;
  const shareBox = root.querySelector('[data-dive-log-share]');
  const shareButton = root.querySelector('[data-dive-log-share-button]');
  const shareStatus = root.querySelector('[data-dive-log-share-status]');
  const shareUrl = root.querySelector('[data-dive-log-share-url]');
  const sharedCta = root.querySelector('[data-dive-log-shared-cta]');
  // null: the visitor's own log; an array: the sites of a shared link; false: a damaged link.
  let shared = null;
  // The marine life list carried by a shared link (species slugs).
  let sharedSpecies = [];
  const MAPLIBRE = '/vendor/maplibre-gl@5.24.1/maplibre-gl.js';
  let map = null, mapLoading = null;

  const siteSlug = name => String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dive-site';
  const siteUrl = entry => `/dive-site.html?id=${encodeURIComponent(`${siteSlug(entry.name)}-${entry.id}`)}`;
  const lng180 = value => ((value + 540) % 360) - 180;

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const dateText = value => new Intl.DateTimeFormat(copy.language(lang()), {dateStyle: 'medium', timeZone: 'UTC'})
    .format(new Date(`${value}T00:00:00Z`));

  function item(entry) {
    const li = element('li', 'dive-log__item');
    li.dataset.diveLogEntry = entry.id;
    const link = element('a', 'dive-log__name', entry.name);
    link.href = siteUrl(entry);
    if (entry.region) link.append(element('small', '', entry.region));
    if (shared) {
      li.append(link);
      if (entry.date) {
        const time = element('time', 'dive-log__date-text', dateText(entry.date));
        time.dateTime = entry.date;
        li.append(time);
      }
      return li;
    }
    const date = element('input', 'dive-log__date');
    date.type = 'date';
    date.value = entry.date || '';
    date.max = new Date().toISOString().slice(0, 10);
    date.setAttribute('aria-label', `${t('date')}: ${entry.name}`);
    date.addEventListener('change', () => log.setDate(entry.id, date.value || null));
    const remove = element('button', 'dive-log__remove', t('remove'));
    remove.type = 'button';
    remove.setAttribute('aria-label', `${t('remove')}: ${entry.name}`);
    remove.addEventListener('click', () => log.remove(entry.id));
    li.append(link, date, remove);
    return li;
  }

  function geojson(entries) {
    return {
      type: 'FeatureCollection',
      features: entries.map(entry => ({
        type: 'Feature',
        properties: {name: entry.name},
        geometry: {type: 'Point', coordinates: [lng180(entry.lng), entry.lat]}
      }))
    };
  }

  function loadMapLibre() {
    if (window.maplibregl) return Promise.resolve(window.maplibregl);
    mapLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = MAPLIBRE;
      script.onload = () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error('MapLibre missing'));
      script.onerror = () => reject(new Error('MapLibre failed to load'));
      document.head.append(script);
    });
    return mapLoading;
  }

  function fit(entries) {
    if (!map || !entries.length) return;
    const bounds = entries.reduce((box, entry) => box.extend([lng180(entry.lng), entry.lat]),
      new window.maplibregl.LngLatBounds());
    map.fitBounds(bounds, {padding: 48, maxZoom: 7, duration: 0});
  }

  async function drawMap(entries) {
    mapNode.hidden = !entries.length;
    if (!entries.length) return;
    try {
      const maplibregl = await loadMapLibre();
      if (!map) {
        const dark = document.documentElement.dataset.theme === 'dark';
        map = new maplibregl.Map({
          container: mapNode,
          style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
          center: [0, 20], zoom: 1, attributionControl: {compact: true}, cooperativeGestures: true
        });
        map.on('load', () => {
          map.addSource('dive-log', {type: 'geojson', data: geojson(current())});
          map.addLayer({
            id: 'dive-log-sites', type: 'circle', source: 'dive-log',
            paint: {'circle-radius': 6, 'circle-color': '#1f9d63', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'}
          });
          fit(current());
          mapNode.dataset.ready = 'true';
        });
        return;
      }
      map.getSource('dive-log')?.setData(geojson(entries));
      fit(entries);
    } catch (_) {
      // The list and counts still work without the map.
      mapNode.hidden = true;
    }
  }

  const current = () => shared || (shared === false ? [] : log.all());
  // In a shared log the heading and lead describe someone else's dives.
  const SHARED_TEXT = {title: 'sharedTitle', lead: 'sharedLead'};
  const textKey = key => shared !== null && SHARED_TEXT[key] ? SHARED_TEXT[key] : key;

  function render(entries = current()) {
    document.title = `${t(textKey('title'))} | DiveAtlas`;
    root.querySelectorAll('[data-dive-log-text]').forEach(node => { node.textContent = t(textKey(node.dataset.diveLogText)); });
    const note = root.querySelector('[data-dive-log-note]');
    note.textContent = shared === false ? t('broken') : t(log.syncedAccount ? 'synced' : 'local');
    note.hidden = Array.isArray(shared);
    sharedCta.hidden = shared === null;
    shareBox.hidden = shared !== null || !entries.length || !share;
    const countries = new Set(entries.map(entry => entry.country).filter(Boolean));
    const regions = new Set(entries.map(entry => `${entry.country}|${entry.region}`).filter(key => key !== '|'));
    const format = new Intl.NumberFormat(copy.language(lang()));
    root.querySelector('[data-dive-log-count="sites"]').textContent = format.format(entries.length);
    root.querySelector('[data-dive-log-count="countries"]').textContent = format.format(countries.size);
    root.querySelector('[data-dive-log-count="regions"]').textContent = format.format(regions.size);
    stats.hidden = !entries.length;
    empty.hidden = Boolean(entries.length) || shared !== null;

    // Group by country, countries and sites in alphabetical order; sites without a country last.
    const collator = new Intl.Collator(copy.language(lang()));
    const groups = new Map();
    for (const entry of entries) {
      const key = entry.country || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    const keys = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || collator.compare(a, b));
    listRoot.replaceChildren(...keys.flatMap(key => {
      const list = element('ul', 'dive-log__list');
      list.append(...groups.get(key).sort((a, b) => collator.compare(a.name, b.name)).map(item));
      return [element('h2', 'dive-log__country', key || t('other')), list];
    }));
    void drawMap(entries);
    // The life list and footprint summary (js/dive-career.js) render from this.
    window.dispatchEvent(new CustomEvent('diveatlas:dive-log-render', {detail: state()}));
  }
  const state = () => ({entries: current(), shared: shared !== null, species: shared ? sharedSpecies : null, root, listRoot});
  window.DiveAtlasDiveLogPage = {state};

  function resetShare() {
    shareStatus.textContent = '';
    shareUrl.hidden = true;
  }

  // Phones get the system share sheet; elsewhere the link is copied, or shown to copy by hand.
  async function shareLog() {
    resetShare();
    const entries = log.all();
    if (!entries.length) return;
    const species = (window.DiveAtlasLifeList?.all?.() || []).map(item => item.slug);
    const url = await share.link(entries, location.origin, species);
    const title = `${t('title')} | DiveAtlas`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({title, url});
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      shareStatus.textContent = t('copied');
    } catch (_) {
      shareStatus.textContent = t('copyFailed');
      shareUrl.value = url;
      shareUrl.setAttribute('aria-label', t('share'));
      shareUrl.hidden = false;
      shareUrl.select();
    }
  }
  shareButton.addEventListener('click', () => { void shareLog(); });

  async function readLink() {
    const value = share?.fromHash(location.hash) ?? null;
    const decoded = value === null ? null : await share.decodeLog(value);
    shared = value === null ? null : decoded?.sites || false;
    sharedSpecies = decoded?.species || [];
    resetShare();
    render();
  }

  log.subscribe(entries => { if (shared === null) { resetShare(); render(entries); } });
  window.addEventListener('diveatlas:language-change', () => render());
  window.addEventListener('hashchange', () => { void readLink(); });
  if (share?.fromHash(location.hash) != null) void readLink();
  else render();
})();
