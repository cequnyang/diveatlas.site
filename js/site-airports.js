// "Nearest airports" on dive site pages: the closest airports with scheduled
// flights (OurAirports, public domain; datasets/airports.json, built by
// tools/build_airports.js), so a diver planning a trip sees where to fly to.
// Works on generated /dive-sites/ pages and on the shared dive-site.html,
// which renders its record after load.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteAirports = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') api.start();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DATA_URL = '/datasets/airports.json?v=1';
  const STYLE_URL = '/assets/site-airports.css?v=2';
  const NEAR_KM = 400;          // list up to MAX_NEAR airports within this distance
  const MAX_NEAR = 3;
  const SHOWN = 2;              // the rest wait under "More airports"
  const FALLBACK_KM = 1500;     // remote sites: still name the closest airport
  const LARGE_KM = 1500;        // add the closest major airport when none is listed
  const EARTH_RADIUS_KM = 6371.0088;

  function distanceKm(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // rows: [iata, lat, lon, size (0 large, 1 medium, 2 small), name, municipality, country]
  function nearestAirports(rows, lat, lon) {
    if (!Array.isArray(rows) || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const ranked = rows
      .map(row => ({ iata: row[0], lat: row[1], lon: row[2], size: row[3], name: row[4], municipality: row[5] || '', country: row[6] || '',
        km: distanceKm(lat, lon, row[1], row[2]) }))
      .sort((a, b) => a.km - b.km || a.size - b.size);
    let chosen = ranked.filter(airport => airport.km <= NEAR_KM).slice(0, MAX_NEAR);
    if (!chosen.length && ranked[0] && ranked[0].km <= FALLBACK_KM) chosen = [ranked[0]];
    if (chosen.length && !chosen.some(airport => airport.size === 0)) {
      const major = ranked.find(airport => airport.size === 0);
      if (major && major.km <= LARGE_KM) chosen.push(major);
    }
    return chosen;
  }

  function roundKm(km) {
    if (km < 10) return Math.max(1, Math.round(km));
    if (km < 100) return Math.round(km / 5) * 5;
    return Math.round(km / 10) * 10;
  }

  function directionsUrl(airport, lat, lon) {
    return `https://www.google.com/maps/dir/?api=1&origin=${airport.lat}%2C${airport.lon}&destination=${lat}%2C${lon}`;
  }

  function pageLanguage() {
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || 'en';
    return lang === 'no' ? 'nb' : lang;
  }

  function countryName(code, language) {
    if (!code) return '';
    try { return new Intl.DisplayNames([language, 'en'], { type: 'region' }).of(code) || code; } catch (_) { return code; }
  }

  function formatKm(km, language) {
    try {
      return new Intl.NumberFormat([language, 'en'], { style: 'unit', unit: 'kilometer', unitDisplay: 'short', maximumFractionDigits: 0 }).format(roundKm(km));
    } catch (_) {
      return `${roundKm(km)} km`;
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function siteCoordinates() {
    const rating = document.querySelector('main .site-photo-gallery-rating[data-rating-lat][data-rating-lng]');
    if (!rating) return null;
    const lat = Number(rating.dataset.ratingLat);
    const lon = Number(rating.dataset.ratingLng);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  }

  function buildSection(airports, site) {
    const language = pageLanguage();
    const section = el('section', 'detail-section site-airports');
    section.setAttribute('aria-labelledby', 'site-airports-heading');
    section.dataset.siteAirportsFor = `${site.lat},${site.lon}`;
    const heading = el('h2', '', 'Getting there');
    heading.id = 'site-airports-heading';
    const list = el('ul', 'site-airports__list');
    const rest = el('ul', 'site-airports__list');
    airports.forEach((airport, index) => {
      const item = el('li', 'site-airports__item');
      item.dataset.iata = airport.iata;
      const body = el('span', 'site-airports__body');
      const name = el('span', 'site-airports__name', airport.name);
      name.setAttribute('data-i18n-ignore', '');
      name.setAttribute('translate', 'no');
      const meta = el('span', 'site-airports__meta');
      const code = el('span', 'site-airports__code', airport.iata);
      code.setAttribute('data-i18n-ignore', '');
      code.setAttribute('translate', 'no');
      const place = [airport.municipality, countryName(airport.country, language)].filter(Boolean).join(', ');
      const where = el('span', 'site-airports__place', place);
      where.setAttribute('data-i18n-ignore', '');
      meta.append(code, document.createTextNode(' · '), where);
      if (airport.size === 0) meta.append(document.createTextNode(' · '), el('span', 'site-airports__major', 'Major airport'));
      body.append(name, meta);
      const side = el('span', 'site-airports__side');
      const distance = el('span', 'site-airports__distance', formatKm(airport.km, language));
      distance.setAttribute('data-i18n-ignore', '');
      const route = el('a', 'site-airports__route', 'Directions');
      route.href = directionsUrl(airport, site.lat, site.lon);
      route.target = '_blank';
      route.rel = 'noopener noreferrer';
      side.append(distance, route);
      item.append(body, side);
      (index < SHOWN ? list : rest).append(item);
    });
    const note = el('p', 'site-airports__note');
    note.append(el('span', '', 'Check transfers and boat access locally.'));
    const source = el('div', 'site-airports__source');
    source.dataset.info = 'About these distances';
    const method = el('p', '');
    const credit = el('a', 'site-airports__credit', 'OurAirports');
    credit.href = 'https://ourairports.com/data/';
    credit.target = '_blank';
    credit.rel = 'noopener noreferrer';
    credit.setAttribute('data-i18n-ignore', '');
    method.append(el('span', '', 'Straight-line distances to airports with scheduled flights.'), document.createTextNode(' '), credit);
    source.append(method);
    section.append(heading, list);
    if (rest.children.length) {
      const more = el('details', 'site-disclosure site-airports__more');
      more.append(el('summary', '', 'More airports'), rest);
      section.append(more);
    }
    section.append(note, source);
    return section;
  }

  // Tides and Getting there share one row (js/site-tides.js does the same, so
  // either may arrive first). It goes above the source evidence.
  function sitePlan(main) {
    let plan = main.querySelector(':scope > .site-plan');
    if (plan) return plan;
    plan = el('div', 'site-plan');
    const sources = [...main.children].find(child => child.matches('.record-evidence, .source-section, .data-note'));
    if (sources) sources.before(plan);
    else {
      const after = [...main.children].filter(child =>
        child.matches('.facts-section, .site-species, .monthly-conditions-section, .season-section')).pop();
      if (!after) return null;
      after.after(plan);
    }
    return plan;
  }

  function insertSection(section) {
    const main = document.querySelector('main');
    const plan = main && sitePlan(main);
    if (!plan) return false;
    plan.append(section);
    return true;
  }

  // Requested when the script starts; the section waits until it applies.
  let styles = null;
  function ensureStyles() {
    // Without the popover module the source notes stay as text in the page.
    styles ||= Promise.all([
      import('/js/section-styles.js?v=1').then(module => module.loadStylesheet(STYLE_URL)).catch(() => {}),
      import('/js/info-popover.js?v=2').then(module => module.watchInfoNotes())
        .catch(() => document.documentElement.classList.add('info-notes-plain'))
    ]);
    return styles;
  }

  let airportsPromise = null;
  function loadAirports() {
    if (!airportsPromise) {
      airportsPromise = fetch(DATA_URL)
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then(data => (Array.isArray(data?.airports) ? data.airports : []))
        .catch(error => { airportsPromise = null; throw error; });
    }
    return airportsPromise;
  }

  let rendering = '';
  async function render() {
    const site = siteCoordinates();
    if (!site || !document.querySelector('main .facts-section')) return;
    const key = `${site.lat},${site.lon}`;
    const existing = document.querySelector('.site-airports');
    if ((existing && existing.dataset.siteAirportsFor === key) || rendering === key) return;
    rendering = key;
    try {
      const airports = nearestAirports(await loadAirports(), site.lat, site.lon);
      await ensureStyles();
      const current = siteCoordinates();
      if (!current || `${current.lat},${current.lon}` !== key) return;
      document.querySelector('.site-airports')?.remove();
      if (airports.length) {
        const section = buildSection(airports, site);
        section.dataset.airports = JSON.stringify(airports.map(({ iata, km }) => [iata, km]));
        insertSection(section);
      }
    } catch (_) {
      // Leave the page as it was; the section is a convenience.
    } finally {
      if (rendering === key) rendering = '';
    }
  }

  // Country names and distances follow the page language.
  function relocalize() {
    const section = document.querySelector('.site-airports');
    const site = siteCoordinates();
    if (!section || !site || !section.dataset.airports) return;
    const language = pageLanguage();
    loadAirports().then(rows => {
      const airports = nearestAirports(rows, site.lat, site.lon);
      section.querySelectorAll('.site-airports__item').forEach((item, index) => {
        const airport = airports[index];
        if (!airport || airport.iata !== item.dataset.iata) return;
        const place = [airport.municipality, countryName(airport.country, language)].filter(Boolean).join(', ');
        item.querySelector('.site-airports__place').textContent = place;
        item.querySelector('.site-airports__distance').textContent = formatKm(airport.km, language);
      });
    }).catch(() => {});
  }

  function start() {
    ensureStyles();
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      (window.requestIdleCallback || (callback => setTimeout(callback, 200)))(() => { scheduled = false; render(); });
    };
    const begin = () => {
      schedule();
      // dive-site.html renders the record (and may replace it) after load.
      new MutationObserver(() => {
        const site = siteCoordinates();
        const section = document.querySelector('.site-airports');
        if (site && (!section || section.dataset.siteAirportsFor !== `${site.lat},${site.lon}`)) schedule();
      }).observe(document.body, { childList: true, subtree: true });
      window.addEventListener('diveatlas:language-change', () => setTimeout(relocalize, 0));
      new MutationObserver(relocalize).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
  }

  return Object.freeze({ distanceKm, nearestAirports, roundKm, directionsUrl, start });
});
