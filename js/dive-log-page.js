// The dive log page: counts, a footprint map and the logged sites grouped by country.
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
  const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.1/dist/maplibre-gl.js';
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

  function item(entry) {
    const li = element('li', 'dive-log__item');
    const link = element('a', 'dive-log__name', entry.name);
    link.href = siteUrl(entry);
    if (entry.region) link.append(element('small', '', entry.region));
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
          map.addSource('dive-log', {type: 'geojson', data: geojson(log.all())});
          map.addLayer({
            id: 'dive-log-sites', type: 'circle', source: 'dive-log',
            paint: {'circle-radius': 6, 'circle-color': '#1f9d63', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'}
          });
          fit(log.all());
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

  function render(entries = log.all()) {
    document.title = `${t('title')} | DiveAtlas`;
    root.querySelectorAll('[data-dive-log-text]').forEach(node => { node.textContent = t(node.dataset.diveLogText); });
    root.querySelector('[data-dive-log-note]').textContent = t(log.syncedAccount ? 'synced' : 'local');
    const countries = new Set(entries.map(entry => entry.country).filter(Boolean));
    const regions = new Set(entries.map(entry => `${entry.country}|${entry.region}`).filter(key => key !== '|'));
    const format = new Intl.NumberFormat(copy.language(lang()));
    root.querySelector('[data-dive-log-count="sites"]').textContent = format.format(entries.length);
    root.querySelector('[data-dive-log-count="countries"]').textContent = format.format(countries.size);
    root.querySelector('[data-dive-log-count="regions"]').textContent = format.format(regions.size);
    stats.hidden = !entries.length;
    empty.hidden = Boolean(entries.length);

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
  }

  log.subscribe(render);
  window.addEventListener('diveatlas:language-change', () => render());
  render();
})();
