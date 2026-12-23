// "Marine life recorded nearby" on dive site pages: species GBIF.org has
// sighting days for near the site, from the small shards in
// datasets/site-species/ (tools/build_site_species.py). Built static pages
// already carry the same markup (tools/detail_page_extras.py); this renders it
// on the shared dive-site.html and on unbuilt static pages, and keeps the
// section directly after the facts.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteSpecies = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') api.start();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DATA_ROOT = '/datasets/site-species/';
  const DATA_VERSION = '?v=3';
  const STYLE_URL = '/assets/site-species.css?v=4';
  const SHOWN = 4;            // further species go in "More species"
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  const escapeText = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' })[c]);

  // Name 1-based months as ranges, wrapping December into January.
  function monthRanges(months) {
    const chosen = [...new Set(months)].sort((a, b) => a - b);
    if (!chosen.length) return '';
    if (chosen.length === 12) return 'all year';
    const runs = [];
    for (const month of chosen) {
      if (runs.length && month === runs[runs.length - 1].at(-1) + 1) runs[runs.length - 1].push(month);
      else runs.push([month]);
    }
    if (runs.length > 1 && runs[0][0] === 1 && runs.at(-1).at(-1) === 12) runs[0] = [...runs.pop(), ...runs[0]];
    const names = runs.map(run => run.length === 1 ? MONTHS[run[0] - 1] : `${MONTHS[run[0] - 1]}–${MONTHS[run.at(-1) - 1]}`);
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  }

  // Twelve cells, January first: no records, recorded, or one of the busiest months.
  function stripMarkup(recorded, busiest) {
    const label = `Recorded in: ${monthRanges(recorded)}`
      + (busiest.length ? `. Most sightings: ${monthRanges(busiest)}` : '');
    const cells = MONTHS.map((name, index) => {
      const state = busiest.includes(index + 1) ? 'busiest' : recorded.includes(index + 1) ? 'recorded' : 'none';
      return `<span data-state="${state}" aria-hidden="true"><i></i><b>${name[0]}</b></span>`;
    }).join('');
    return `<div class="site-species-months" role="img" aria-label="${escapeText(label)}" `
      + `data-site-species-months="${recorded.join(',')}" data-site-species-busiest="${busiest.join(',')}">${cells}</div>`;
  }

  const MONTH_LEGEND = '<p class="monthly-conditions-legend site-species-legend">'
    + [['none', 'No records'], ['recorded', 'Recorded'], ['busiest', 'Most sightings']].map(([state, label]) =>
      `<span class="monthly-conditions-legend-item" data-kind="bar" data-state="${state}"><i aria-hidden="true"></i>`
      + `<span>${label}</span></span>`).join('')
    + '</p>';

  function itemMarkup({ slug, species, days, season, months }) {
    const photo = species.photo;
    const image = photo
      ? `<img src="${escapeText(photo.src)}" width="${escapeText(photo.width)}" height="${escapeText(photo.height)}" alt="" loading="lazy" decoding="async">`
      : '';
    const strip = months ? stripMarkup(months, season || []) : '';
    let seasonLine = '';
    if (season === 0) seasonLine = '<p class="site-species-item__season" data-site-species-spread>Sighted in most months</p>';
    else if (season && months?.length === 12) {
      seasonLine = `<p class="site-species-item__season" data-site-species-peak="${season.join(',')}" data-site-species-all-year>Recorded all year, most in ${monthRanges(season)}</p>`;
    } else if (season) {
      seasonLine = `<p class="site-species-item__season" data-site-species-peak="${season.join(',')}">Most sightings: ${monthRanges(season)}</p>`;
    }
    return `<li class="site-species-item"><span class="site-species-item__photo">${image}</span>`
      + `<div class="site-species-item__text"><h3><a href="/species/${escapeText(slug)}/" data-site-species-link="${escapeText(slug)}">`
      + `${escapeText(species.name)}</a></h3>${strip}${seasonLine}`
      + `<p class="site-species-item__days" data-count="${days}">Sighted on ${Number(days).toLocaleString('en-US')} days</p></div></li>`;
  }

  function creditMarkup(photo) {
    let licence = escapeText(photo.license || '');
    if (photo.license && photo.license_url) {
      licence = `<a href="${escapeText(photo.license_url)}" target="_blank" rel="noopener noreferrer">${licence}</a>`;
    }
    const parts = [`<a href="${escapeText(photo.source_page || '')}" target="_blank" rel="noopener noreferrer">${escapeText(photo.title || '')}</a>`,
      escapeText(photo.creator || ''), 'Wikimedia Commons', licence];
    return `<li>${parts.filter(Boolean).join(' · ')}</li>`;
  }

  // entries: [[slug, days, season?, months?]], in the order shown; months is a
  // 12-bit number, January the lowest bit, and older shards do not carry it.
  function sectionItems(index, entries) {
    return (entries || []).filter(entry => index.species[entry[0]])
      .map(([slug, days, season, bits]) => ({ slug, species: index.species[slug], days, season: season ?? null,
        months: bits ? MONTHS.map((_, index) => index + 1).filter(month => bits & (1 << (month - 1))) : null }));
  }

  function sectionMarkup(source, items) {
    const cards = items.map(itemMarkup);
    const credits = items.filter(item => item.species.photo).map(item => creditMarkup(item.species.photo)).join('');
    const { year, radius_km: km, fetched } = source;
    const [fetchedYear, month, day] = fetched.split('-').map(Number);
    const label = `${MONTHS[month - 1].slice(0, 3)} ${day}, ${fetchedYear}`;
    const legend = items.some(item => item.months) ? MONTH_LEGEND : '';
    const more = cards.length > SHOWN
      ? '<details class="site-disclosure site-species-more"><summary>More species</summary>'
        + `<ul class="site-species-list">${cards.slice(SHOWN).join('')}</ul></details>`
      : '';
    return '<section class="detail-section site-species" id="site-species" aria-labelledby="site-species-heading" data-i18n-ignore '
      + `data-species-columns="${Math.min(cards.length, SHOWN)}" data-site-species-date="${escapeText(fetched)}" `
      + `data-site-species-year="${escapeText(year)}" data-site-species-km="${escapeText(km)}">`
      + '<h2 id="site-species-heading">Marine life recorded nearby</h2>'
      + '<p class="site-species-note">Wildlife that people have logged near this site. These are records from the surrounding area, '
      + 'not a promise you will see them on your dive.</p>'
      + `<ul class="site-species-list">${cards.slice(0, SHOWN).join('')}</ul>${more}${legend}`
      + '<details class="site-disclosure site-species-sources"><summary>Sources and photo credits</summary>'
      + '<p class="site-species-source"><span class="site-species-source__intro">Occurrence records from</span> <a href="https://www.gbif.org/" target="_blank" rel="noopener noreferrer">GBIF.org</a><span class="site-species-source__tail">, '
      + `downloaded ${label}: days with at least one sighting since ${escapeText(year)} within ${escapeText(km)} km of this site. `
      + 'Busier months partly reflect when more divers visit. Only species with a DiveAtlas guide are shown; each guide lists its sources and licences.</span></p>'
      + `${credits ? `<ul class="site-species-credits">${credits}</ul>` : ''}</details></section>`;
  }

  // A photo that fails leaves the plain block behind it.
  function dropBrokenPhoto(image) {
    if (image.matches?.('.site-species-item__photo img')) image.remove();
  }

  const requests = new Map();
  function loadJson(name) {
    if (!requests.has(name)) {
      requests.set(name, fetch(`${DATA_ROOT}${name}${DATA_VERSION}`)
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .catch(error => { requests.delete(name); throw error; }));
    }
    return requests.get(name);
  }

  // Resolves once the styles apply, so the section does not arrive unstyled.
  let styles = null;
  function ensureStyles() {
    if (!styles) {
      styles = new Promise(resolve => {
        if (document.querySelector('link[rel="stylesheet"][href*="/assets/site-species.css"]')) { resolve(); return; }
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = STYLE_URL;
        link.onload = link.onerror = () => resolve();
        document.head.append(link);
      });
    }
    return styles;
  }

  function pageSite() {
    const main = document.querySelector('main');
    const facts = main?.querySelector(':scope > .facts-section');
    const id = String(main?.dataset.canonicalId || main?.dataset.siteId || '').toLowerCase();
    return facts && UUID.test(id) ? { main, facts, id } : null;
  }

  const pageLanguage = () => (document.documentElement.lang || 'en').split('-')[0];

  // The page is written with English names. Other languages show the names
  // datasets/site-species/index.json has for them; the rest stay English and say so.
  async function localizeNames() {
    const links = [...document.querySelectorAll('.site-species [data-site-species-link]')];
    if (!links.length) return;
    links.forEach(link => { link.dataset.siteSpeciesName ||= link.textContent; });
    const language = pageLanguage();
    let species = {};
    if (language !== 'en') {
      try { species = (await loadJson('index.json')).species; } catch (_) {}
      if (pageLanguage() !== language) return;  // the later change makes its own pass
    }
    for (const link of links) {
      const name = species[link.dataset.siteSpeciesLink]?.names?.[language];
      const text = name || link.dataset.siteSpeciesName;
      if (link.textContent !== text) link.textContent = text;
      if (language !== 'en' && !name) link.lang = 'en';
      else link.removeAttribute('lang');
    }
  }

  // Other modules insert their sections after the facts too; species stays first.
  function place(site, section) {
    if (site.facts.nextElementSibling !== section) site.facts.after(section);
  }

  const settled = new Set();  // site ids already answered, with or without species
  let rendering = '';
  async function render() {
    const site = pageSite();
    if (!site) return;
    const existing = site.main.querySelector('.site-species');
    if (existing) {
      place(site, existing);
      ensureStyles();
      localizeNames();
      existing.querySelectorAll('img').forEach(image => { if (image.complete && !image.naturalWidth) dropBrokenPhoto(image); });
      return;
    }
    if (settled.has(site.id) || rendering === site.id) return;
    rendering = site.id;
    try {
      const shard = await loadJson(`${site.id.slice(0, 2)}.json`);
      const entries = shard.sites?.[site.id];
      const index = entries ? await loadJson('index.json') : null;
      const items = index ? sectionItems(index, entries) : [];
      if (items.length) await ensureStyles();
      const current = pageSite();
      if (!current || current.id !== site.id || current.main.querySelector('.site-species')) return;
      if (!items.length) { settled.add(site.id); return; }
      const template = document.createElement('template');
      template.innerHTML = sectionMarkup(index.source, items);
      const section = template.content.firstElementChild;
      section.dataset.siteSpeciesFor = site.id;
      place(current, section);
      window.DiveAtlasSiteDetailI18n?.renderSiteSpecies?.();
      localizeNames();
    } catch (_) {
      // Leave the page as it was; the section is a convenience.
      settled.add(site.id);
    } finally {
      if (rendering === site.id) rendering = '';
    }
  }

  function start() {
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      (window.requestIdleCallback || (callback => setTimeout(callback, 200)))(() => { scheduled = false; render(); });
    };
    const begin = () => {
      document.addEventListener('error', event => {
        if (event.target instanceof HTMLImageElement) dropBrokenPhoto(event.target);
      }, true);
      schedule();
      // dive-site.html renders the record after load, and later modules add sections after the facts.
      new MutationObserver(() => {
        const site = pageSite();
        if (!site) return;
        const section = site.main.querySelector('.site-species');
        if (section?.dataset.siteSpeciesFor && section.dataset.siteSpeciesFor !== site.id) section.remove();
        else if (section) { place(site, section); return; }
        if (!settled.has(site.id)) schedule();
      }).observe(document.body, { childList: true, subtree: true });
      const relocalize = () => window.DiveAtlasSiteDetailI18n?.renderSiteSpecies?.();
      window.addEventListener('diveatlas:language-change', () => setTimeout(relocalize, 0));
      new MutationObserver(localizeNames).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
  }

  return Object.freeze({ monthRanges, sectionItems, sectionMarkup, start });
});
