// Dive career on the dive log page: the marine life list against the species catalog, species
// likely at the logged sites, and a footprint summary of where the diver has dived.
// The catalog is datasets/species-sightings.json, the data behind /species/ and the
// destination pages' "Marine life recorded here"; it is fetched only when the page needs it.
(function attachDiveCareer(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDiveCareer = api;
})(typeof window === 'undefined' ? globalThis : window, function buildDiveCareer(root) {
  'use strict';
  const CATALOG_URL = '/datasets/species-sightings.json';
  const SUGGESTIONS = 8;

  // The destination slug rule of tools/generate_seo_pages.py (slug_base, region_path).
  const slugBase = value => String(value || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function destinationPath(entry) {
    const region = slugBase(entry?.region), country = slugBase(entry?.country);
    if (!region) return '';
    return country ? `/regions/${country}/${region}/` : `/regions/${region}/`;
  }

  // [{slug, name, places: Map(destination path -> days with a sighting)}]
  function catalogFrom(json) {
    return (Array.isArray(json?.species) ? json.species : [])
      .filter(item => typeof item?.slug === 'string' && /^[a-z0-9-]{1,80}$/.test(item.slug) && item.name)
      .map(item => ({
        slug: item.slug, name: String(item.name),
        places: new Map((item.destinations || []).filter(place => typeof place?.path === 'string')
          .map(place => [place.path, Number(place.days) || 0]))
      }));
  }

  // The catalog species recorded at a logged site's destination, most recorded first.
  function speciesAt(catalog, entry) {
    const path = destinationPath(entry);
    if (!path) return [];
    return catalog.filter(item => item.places.has(path))
      .map(item => ({slug: item.slug, name: item.name, days: item.places.get(path)}))
      .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  }

  // Unseen species recorded at the logged sites' destinations, ranked by recorded days,
  // each with the logged site where it is most recorded.
  function suggestions(catalog, entries, seen, limit = SUGGESTIONS) {
    const seenSet = new Set(seen);
    const best = new Map();
    for (const entry of entries || []) {
      const path = destinationPath(entry);
      for (const item of speciesAt(catalog, entry)) {
        if (seenSet.has(item.slug)) continue;
        const current = best.get(item.slug) || {slug: item.slug, name: item.name, days: -1, score: 0, paths: new Set(), site: entry};
        // Each destination counts once, however many of its sites are logged.
        if (!current.paths.has(path)) { current.paths.add(path); current.score += item.days; }
        if (item.days > current.days) Object.assign(current, {days: item.days, site: entry});
        best.set(item.slug, current);
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit)
      .map(({paths, ...item}) => item);
  }

  // Countries with their site counts, regions, and the span of dated dives.
  function footprint(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const countries = new Map();
    for (const entry of list) if (entry.country) countries.set(entry.country, (countries.get(entry.country) || 0) + 1);
    const regions = new Set(list.filter(entry => entry.country || entry.region).map(entry => `${entry.country}|${entry.region}`));
    const years = list.map(entry => /^\d{4}/.test(entry.date || '') ? Number(entry.date.slice(0, 4)) : null).filter(Boolean);
    return {
      sites: list.length,
      countries: [...countries].map(([name, sites]) => ({name, sites})).sort((a, b) => b.sites - a.sites || a.name.localeCompare(b.name)),
      regions: regions.size,
      years: years.length ? [Math.min(...years), Math.max(...years)] : null
    };
  }

  const api = {slugBase, destinationPath, catalogFrom, speciesAt, suggestions, footprint};
  if (typeof root.document === 'undefined') return Object.freeze(api);

  const doc = root.document;
  const page = root.DiveAtlasDiveLogPage;
  const lifeList = root.DiveAtlasLifeList;
  if (!page || !lifeList) return Object.freeze(api);
  const lang = () => doc.documentElement.lang || 'en';
  const t = (key, values) => lifeList.text(lang(), key, values);
  const element = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const speciesLink = (slug, name) => {
    const link = element('a', 'dive-career__species', name);
    link.href = `/species/${slug}/`;
    return link;
  };
  const toggle = (slug, surface, site, labelKey) => {
    const button = element('button', 'life-list-toggle');
    button.type = 'button';
    button.dataset.lifeListSpecies = slug;
    button.dataset.lifeListSurface = surface;
    if (site) button.dataset.lifeListSite = site;
    if (labelKey) button.dataset.lifeListLabel = labelKey;
    lifeList.paint(button);
    return button;
  };

  let catalog = null, catalogLoading = null, state = page.state();
  const nameOf = slug => catalog?.find(item => item.slug === slug)?.name
    || slug.replace(/-/g, ' ').replace(/^./, char => char.toUpperCase());
  function loadCatalog() {
    catalogLoading ||= root.fetch(CATALOG_URL, {credentials: 'same-origin'})
      .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
      .then(json => { catalog = catalogFrom(json); })
      .catch(() => { catalog = []; });
    return catalogLoading;
  }

  // Footprint: after the map, the countries and diving years.
  const mapNode = doc.getElementById('diveLogMap');
  const footprintNode = element('section', 'dive-career__footprint');
  footprintNode.dataset.diveCareerFootprint = '';
  footprintNode.hidden = true;
  mapNode?.after(footprintNode);
  let footprintSeen = false;
  if ('IntersectionObserver' in root) {
    new root.IntersectionObserver((records, observer) => {
      if (!records.some(record => record.isIntersecting) || footprintNode.hidden || footprintSeen) return;
      footprintSeen = true;
      observer.disconnect();
      root.DiveAtlasAnalytics?.track('ui_action', {kind: 'footprint', action: state.shared ? 'open-shared' : 'open'});
    }).observe(footprintNode);
  }
  function renderFootprint() {
    const summary = footprint(state.entries);
    footprintNode.hidden = !summary.sites;
    if (!summary.sites) return footprintNode.replaceChildren();
    const format = new Intl.NumberFormat(lang());
    const heading = element('h2', 'dive-career__heading', t('footprint'));
    const chips = element('ul', 'dive-career__countries');
    chips.append(...summary.countries.map(country => {
      const li = element('li', '', country.name);
      li.append(element('span', '', format.format(country.sites)));
      return li;
    }));
    const parts = [heading, chips];
    if (summary.years) {
      const [first, last] = summary.years;
      parts.push(element('p', 'dive-career__years', `${t('years')}: ${first === last ? first : `${first}–${last}`}`));
    }
    footprintNode.replaceChildren(...parts);
  }

  // Life list: before the logged sites.
  const listRoot = state.listRoot;
  const lifeNode = element('section', 'dive-career__life');
  lifeNode.id = 'life-list';
  lifeNode.hidden = true;
  listRoot.before(lifeNode);

  function renderLife() {
    const seen = state.shared ? state.species.map(slug => ({slug, sites: []})) : lifeList.all();
    const active = state.shared ? seen.length > 0 : (seen.length > 0 || state.entries.length > 0);
    lifeNode.hidden = !active;
    if (!active) return lifeNode.replaceChildren();
    if (!catalog) { void loadCatalog().then(render); return; }
    const format = new Intl.NumberFormat(lang());
    const known = seen.filter(item => !catalog.length || catalog.some(entry => entry.slug === item.slug));
    const total = catalog.length;
    const heading = element('h2', 'dive-career__heading', t(state.shared ? 'sharedTitle' : 'title'));
    const count = element('p', 'dive-career__count', total
      ? t('count', {seen: format.format(known.length), total: format.format(total)}) : format.format(known.length));
    count.dataset.diveCareerCount = `${known.length}/${total}`;
    const parts = [heading, count];
    if (total) {
      const bar = element('div', 'dive-career__progress');
      bar.setAttribute('aria-hidden', 'true');
      bar.style.setProperty('--progress', `${Math.round(100 * known.length / total)}%`);
      parts.push(bar);
    }
    if (known.length) {
      const list = element('ul', 'dive-career__seen');
      list.dataset.diveCareerSeen = '';
      const collator = new Intl.Collator(lang());
      list.append(...known.map(item => ({...item, name: nameOf(item.slug)}))
        .sort((a, b) => collator.compare(a.name, b.name)).map(item => {
          const li = element('li');
          li.append(speciesLink(item.slug, item.name));
          if (!state.shared) {
            const remove = element('button', 'dive-career__remove', '×');
            remove.type = 'button';
            remove.setAttribute('aria-label', `${t('remove')}: ${item.name}`);
            remove.addEventListener('click', () => lifeList.unmark(item.slug));
            li.append(remove);
          }
          return li;
        }));
      parts.push(list);
    } else if (!state.shared) parts.push(element('p', 'dive-career__empty', t('empty')));

    if (!state.shared) {
      const likely = suggestions(catalog, state.entries, known.map(item => item.slug));
      if (likely.length) {
        const box = element('div', 'dive-career__likely');
        box.dataset.diveCareerLikely = '';
        const list = element('ul');
        list.append(...likely.map(item => {
          const li = element('li');
          const text = element('div');
          text.append(speciesLink(item.slug, item.name), element('small', '', t('likelyAt', {place: item.site.region || item.site.country || item.site.name})));
          li.append(text, toggle(item.slug, 'suggestion', item.site.id, 'mark'));
          return li;
        }));
        box.append(element('h3', '', t('likely')), list);
        parts.push(box);
      }
      if (catalog.length) {
        const all = element('details', 'dive-career__all');
        all.append(element('summary', '', t('all')));
        const grid = element('ul');
        grid.append(...[...catalog].sort((a, b) => a.name.localeCompare(b.name)).map(item => {
          const li = element('li');
          li.append(speciesLink(item.slug, item.name), toggle(item.slug, 'catalog', null, 'mark'));
          return li;
        }));
        all.append(grid);
        parts.push(all);
      }
    }
    // Rebuilding keeps the catalog open and the focus on the button just pressed.
    const open = lifeNode.querySelector('.dive-career__all')?.open;
    const focused = lifeNode.contains(doc.activeElement) ? doc.activeElement.dataset : null;
    lifeNode.replaceChildren(...parts);
    if (open) lifeNode.querySelector('.dive-career__all').open = true;
    if (focused?.lifeListSpecies) {
      lifeNode.querySelector(`[data-life-list-species="${focused.lifeListSpecies}"][data-life-list-surface="${focused.lifeListSurface}"]`)?.focus();
    }
  }

  // Each logged dive: the catalog species recorded near it, to mark as seen on that dive.
  function renderDives() {
    if (state.shared || !catalog?.length) return;
    const byId = new Map(state.entries.map(entry => [entry.id, entry]));
    listRoot.querySelectorAll('[data-dive-log-entry]').forEach(li => {
      if (li.querySelector('.dive-career__dive')) return;
      const entry = byId.get(li.dataset.diveLogEntry);
      const nearby = entry ? speciesAt(catalog, entry) : [];
      if (!nearby.length) return;
      const details = element('details', 'dive-career__dive');
      details.append(element('summary', '', `${t('atDive')} (${nearby.length})`));
      const list = element('div', 'dive-career__dive-list');
      list.append(...nearby.map(item => {
        const row = element('span', 'dive-career__dive-species');
        row.append(speciesLink(item.slug, item.name), toggle(item.slug, 'dive', entry.id, 'mark'));
        return row;
      }));
      details.append(list);
      li.append(details);
    });
  }

  function render() {
    renderFootprint();
    renderLife();
    renderDives();
  }

  root.addEventListener('diveatlas:dive-log-render', event => { state = event.detail; render(); });
  lifeList.subscribe(() => renderLife());
  root.addEventListener('diveatlas:language-change', () => render());
  render();
  // A species page's "View list" link lands on the life list once it has its content.
  if (root.location.hash === '#life-list') void loadCatalog().then(() => lifeNode.scrollIntoView?.());
  return Object.freeze(api);
});
