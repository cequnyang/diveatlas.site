// "Seen nearby": species photos in the map's dive-site and destination popups.
// A site's species are its own records from datasets/site-species/ (the same data
// as the dive site page); a destination's are the slugs in its index entry.
// Nothing is requested until a popup opens.
(function (root) {
  'use strict';
  const DATA_ROOT = '/datasets/site-species/';
  const DATA_VERSION = '?v=3';
  // Three fit; with more the row swipes. EAGER counts those and the one peeking in.
  const FIT = 3;
  const EAGER = 4;
  const THUMBNAILS = [120, 250, 330, 500]; // Wikimedia's standard widths up to the stored 500px
  const PHOTO_HEIGHT = 72;
  const copy = {
    en: { heading: 'Seen nearby', peak: 'Most in {month}' },
    zh: { heading: '附近有记录', peak: '{month}最多' },
    'zh-TW': { heading: '附近有紀錄', peak: '{month}最多' },
    ja: { heading: '周辺での記録', peak: '{month}に最多' },
    fr: { heading: 'Signalé à proximité', peak: 'Surtout en {month}' },
    de: { heading: 'In der Nähe erfasst', peak: 'Meist im {month}' },
    es: { heading: 'Visto cerca', peak: 'Más en {month}' },
    it: { heading: 'Segnalato nei dintorni', peak: 'Picco: {month}' },
    pt: { heading: 'Visto por perto', peak: 'Mais em {month}' },
    ru: { heading: 'Отмечены поблизости', peak: 'Пик: {month}' },
    ko: { heading: '주변 기록', peak: '{month}에 가장 많음' },
    nl: { heading: 'In de buurt waargenomen', peak: 'Meest in {month}' },
    sv: { heading: 'Noterade i närheten', peak: 'Mest i {month}' },
    no: { heading: 'Registrert i nærheten', peak: 'Mest i {month}' },
    id: { heading: 'Tercatat di sekitar', peak: 'Terbanyak: {month}' }
  };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const base = lang => String(lang || 'en').split('-')[0];
  const text = lang => copy[lang] || copy[base(lang)] || copy.en;

  let labels = 0;
  const files = new Map();  // name -> parsed JSON
  const requests = new Map();
  function loadJson(name) {
    if (!requests.has(name)) {
      requests.set(name, root.fetch(`${DATA_ROOT}${name}${DATA_VERSION}`)
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then(data => { files.set(name, data); return data; })
        .catch(error => { requests.delete(name); throw error; }));
    }
    return requests.get(name);
  }
  const shardName = siteId => `${String(siteId).slice(0, 2).toLowerCase()}.json`;

  // entries: [[slug, days, season?, months?]]; season is the list of busiest months.
  function items(index, entries) {
    return (entries || []).filter(entry => index.species[entry[0]])
      .map(([slug, , season]) => ({ slug, species: index.species[slug], season: Array.isArray(season) ? season : [] }));
  }

  // Row order: those in a busiest month come first, otherwise the recorded order.
  const shown = (list, month) => [...(list || [])].sort((a, b) => b.season.includes(month) - a.season.includes(month));
  // What is already loaded: an array (empty when the site has no species), or null when unknown.
  function peekSite(siteId) {
    const shard = files.get(shardName(siteId));
    const entries = shard?.sites?.[String(siteId).toLowerCase()];
    if (shard && !entries) return [];
    const index = files.get('index.json');
    return shard && index ? items(index, entries) : null;
  }
  // A failed load answers "no species", and is tried again the next time.
  function loadSite(siteId) {
    return Promise.all([loadJson(shardName(siteId)), loadJson('index.json')])
      .then(([shard, index]) => items(index, shard.sites?.[String(siteId).toLowerCase()]))
      .catch(() => []);
  }
  function peekSlugs(slugs) {
    const index = files.get('index.json');
    return index ? items(index, (slugs || []).map(slug => [slug])) : null;
  }
  function loadSlugs(slugs) {
    return loadJson('index.json').then(index => items(index, (slugs || []).map(slug => [slug]))).catch(() => []);
  }

  // Accessible names of the row's two arrows.
  const arrowNames = {
    en: ['Previous species', 'Next species'],
    zh: ['上一组物种', '下一组物种'],
    'zh-TW': ['上一組物種', '下一組物種'],
    ja: ['前の生き物', '次の生き物'],
    fr: ['Espèces précédentes', 'Espèces suivantes'],
    de: ['Vorherige Arten', 'Nächste Arten'],
    es: ['Especies anteriores', 'Especies siguientes'],
    it: ['Specie precedenti', 'Specie successive'],
    pt: ['Espécies anteriores', 'Próximas espécies'],
    ru: ['Предыдущие виды', 'Следующие виды'],
    ko: ['이전 생물', '다음 생물'],
    nl: ['Vorige soorten', 'Volgende soorten'],
    sv: ['Föregående arter', 'Nästa arter'],
    no: ['Forrige arter', 'Neste arter'],
    id: ['Spesies sebelumnya', 'Spesies berikutnya']
  };

  // The smallest standard thumbnail that stays sharp at 2x in a box this wide, cropped to cover.
  function thumbnail(photo, boxWidth) {
    const src = String(photo?.src || '');
    if (!src.includes('/500px-')) return src;
    const aspect = photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1.5;
    const needed = Math.max(2 * boxWidth, 2 * PHOTO_HEIGHT * aspect);
    const width = THUMBNAILS.find(size => size >= needed) || 500;
    return src.replace('/500px-', `/${width}px-`);
  }

  function localName(species, lang) {
    if (base(lang) === 'en') return { name: species.name, fallback: false };
    const name = species.names?.[lang] || (lang !== 'zh-TW' && species.names?.[base(lang)]);
    return name ? { name, fallback: false } : { name: species.name, fallback: true };
  }

  // The block's inside. month is 1-12; a single species is laid out as one row.
  function markup(list, { lang, month, action = 'species_from_popup' }) {
    if (!list?.length) return '';
    const t = text(lang);
    const single = list.length === 1;
    // The line shows the short month, as the rating row does; screen readers get the full one.
    const monthName = width => new Intl.DateTimeFormat(lang || 'en', { month: width, timeZone: 'UTC' }).format(Date.UTC(2024, month - 1, 1));
    const shortPeak = t.peak.replace('{month}', monthName('short'));
    const fullPeak = t.peak.replace('{month}', monthName('long'));
    const peakLine = shortPeak === fullPeak
      ? `<span class="dive-popup-species__peak">${escapeHtml(shortPeak)}</span>`
      : `<span class="dive-popup-species__peak" aria-hidden="true">${escapeHtml(shortPeak)}</span><span class="dive-popup-species__spoken">${escapeHtml(fullPeak)}</span>`;
    const scrolls = list.length > FIT;
    const cards = list.map(({ slug, species, season }, position) => {
      const { name, fallback } = localName(species, lang);
      const image = species.photo
        // A photo out of sight keeps its address aside until the row is first used.
        ? `<img ${position < EAGER ? 'src' : 'data-src'}="${escapeHtml(thumbnail(species.photo, single ? 90 : 120))}" alt="" loading="lazy" decoding="async">`
        : '';
      const peak = season.includes(month) ? peakLine : '';
      return `<li><a class="dive-popup-species__link" href="/species/${escapeHtml(slug)}/" data-ui-action="${escapeHtml(action)}">`
        + `<span class="dive-popup-species__photo">${image}</span><span class="dive-popup-species__text">`
        + `<span class="dive-popup-species__name"${fallback ? ' lang="en"' : ''}>${escapeHtml(name)}</span>${peak}</span></a></li>`;
    }).join('');
    // A divider that names the list; it stays put while the photos scroll.
    const labelId = `dive-popup-species-label-${++labels}`;
    const heading = `<div class="dive-popup-species__heading" id="${labelId}">${escapeHtml(t.heading)}</div>`;
    const [previous, next] = arrowNames[lang] || arrowNames[base(lang)] || arrowNames.en;
    const arrow = (step, name) => `<button type="button" class="dive-popup-species__arrow glass-surface" data-species-step="${step}" aria-label="${escapeHtml(name)}" hidden></button>`;
    const variant = single ? ' dive-popup-species__list--single' : scrolls ? ' dive-popup-species__list--scroll' : '';
    const row = `<ul class="dive-popup-species__list${variant}" aria-labelledby="${labelId}">${cards}</ul>`;
    // The buttons lie over the photos; they come first so Tab reaches them before the cards.
    return heading + (scrolls ? `<div class="dive-popup-species__row">${arrow(-1, previous)}${arrow(1, next)}${row}</div>` : row);
  }

  // What makes the row usable once it is in the page: arrows, keyboard focus, held-back
  // photos and remembering the position while this popup stays open.
  function bindRow(popup, slot) {
    const row = slot.querySelector('.dive-popup-species__list--scroll');
    if (!row) return;
    const arrows = [...slot.querySelectorAll('.dive-popup-species__arrow')];
    const items = [...row.children];
    const direction = () => root.getComputedStyle(row).direction === 'rtl' ? -1 : 1;
    const stride = () => Math.abs(items[1].offsetLeft - items[0].offsetLeft);
    const signature = items.map(item => item.firstElementChild.getAttribute('href')).join();
    const hydrate = () => row.querySelectorAll('img[data-src]').forEach(image => {
      image.src = image.dataset.src;
      delete image.dataset.src;
    });
    const mark = () => {
      const position = Math.abs(row.scrollLeft);
      const end = row.scrollWidth - row.clientWidth;
      // An end that is reached has no button. Show before hiding, so focus has somewhere to go.
      const spent = button => Number(button.dataset.speciesStep) < 0 ? position <= 1 : position >= end - 1;
      arrows.filter(button => !spent(button)).forEach(button => { button.hidden = false; });
      arrows.filter(spent).forEach(button => {
        if (root.document.activeElement === button) {
          (arrows.find(other => other !== button && !other.hidden) || items[0].firstElementChild).focus({ preventScroll: true });
        }
        button.hidden = true;
      });
    };
    const saved = popup._diveAtlasSpeciesPosition;
    popup._diveAtlasSpeciesRow = { row, signature };
    if (saved?.signature === signature && saved.left) row.scrollLeft = saved.left;
    row.addEventListener('scroll', () => {
      // A row the popup has just detached reports zero; that is not the reader moving it.
      if (!row.isConnected || !row.clientWidth) return;
      if (row.scrollLeft) hydrate();
      popup._diveAtlasSpeciesPosition = { signature, left: row.scrollLeft };
      mark();
    }, { passive: true });
    row.addEventListener('focusin', event => {
      hydrate();
      const item = event.target.closest('li');
      const box = item.getBoundingClientRect(), view = row.getBoundingClientRect();
      const inset = parseFloat(root.getComputedStyle(row).paddingInlineEnd) || 0;
      const rtl = direction() < 0;
      if (box.left >= view.left + (rtl ? inset : 0) - 1 && box.right <= view.right - (rtl ? 0 : inset) + 1) return;
      // Land on a snap position that shows the whole card.
      const index = items.indexOf(item);
      const before = rtl ? box.right > view.right : box.left < view.left;
      row.scrollLeft = direction() * stride() * (before ? index : Math.max(0, index - (FIT - 1)));
    });
    arrows.forEach(button => button.addEventListener('click', () => {
      hydrate();
      row.scrollBy({
        left: Number(button.dataset.speciesStep) * direction() * stride() * FIT,
        behavior: root.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      });
    }));
    mark();
    if (root.ResizeObserver) new root.ResizeObserver(mark).observe(row);
  }
  // Content the popup re-attaches comes back scrolled to the start.
  function restore(popup) {
    const current = popup._diveAtlasSpeciesRow, saved = popup._diveAtlasSpeciesPosition;
    if (current?.row.isConnected && saved?.signature === current.signature) current.row.scrollLeft = saved.left;
  }

  function credits(list, lang) {
    const link = (url, label) => url
      ? `<a class="bio-popup-source-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
      : escapeHtml(label);
    const lines = (list || []).filter(item => item.species.photo).map(({ species }) => {
      const photo = species.photo;
      return `<div>${escapeHtml(localName(species, lang).name)}: ${[
        link(photo.source_page, photo.title || 'Wikimedia Commons'),
        escapeHtml(photo.creator || ''),
        link(photo.license_url, photo.license || '')
      ].filter(Boolean).join(' · ')}</div>`;
    });
    return list?.length ? `${lines.join('')}<div>${link('https://www.gbif.org/', 'GBIF.org')}</div>` : '';
  }

  // A photo that fails leaves the neutral placeholder behind it.
  root.document?.addEventListener('error', event => {
    if (event.target?.matches?.('.dive-popup-species__photo img')) event.target.remove();
  }, true);

  // Puts the credits in the popup's "Source" disclosure, making one where the popup has none.
  function placeCredits(popupElement, html, sourceLabel) {
    popupElement.querySelector('.dive-popup-species-credits')?.remove();
    if (!html) return;
    let tooltip = popupElement.querySelector('.dive-popup-sources__tooltip');
    if (!tooltip) {
      const holder = popupElement.querySelector('.dive-popup-body') || popupElement.querySelector('.bio-popup');
      if (!holder) return;
      let footer = popupElement.querySelector('.dive-popup-footer');
      if (!footer) {
        footer = root.document.createElement('div');
        footer.className = 'dive-popup-footer';
        holder.append(footer);
      }
      footer.insertAdjacentHTML('beforeend', '<details class="bio-popup-source dive-popup-source--compact dive-popup-sources">'
        + `<summary>${escapeHtml(sourceLabel)}</summary><div class="dive-popup-sources__tooltip"></div></details>`);
      tooltip = footer.querySelector('.dive-popup-sources__tooltip');
    }
    tooltip.insertAdjacentHTML('beforeend', `<div class="dive-popup-species-credits">${html}</div>`);
  }

  // A destination popup's dive sites use the same cards in a list of their own.
  const SLOT = '.dive-popup-species:not(.destination-popup-sites)';
  // Keeps a popup's `.dive-popup-species` slot filled, also after its content is replaced.
  // options: key (changes when the block must be drawn again), peek(), load(), lang, month, action, sourceLabel.
  // Call it after the popup is open; calling again replaces the options.
  function mount(popup, options) {
    popup._diveAtlasSpecies = options;
    if (!popup._diveAtlasSpeciesBound) {
      popup._diveAtlasSpeciesBound = true;
      popup.on('contentupdate', () => { if (popup.isOpen()) { fill(popup); restore(popup); } });
      popup.on('remove', () => { popup._diveAtlasSpeciesPosition = null; popup._diveAtlasSpeciesRow = null; });
    }
    fill(popup);
  }
  function fill(popup) {
    const options = popup._diveAtlasSpecies;
    const slot = popup.getElement()?.querySelector(SLOT);
    if (!options || !slot || slot.dataset.key === options.key) return;
    const known = options.peek();
    if (known) render(popup, options, known, false);
    else options.load().then(list => {
      if (popup._diveAtlasSpecies === options && popup.isOpen()) render(popup, options, list, true);
    });
  }
  function render(popup, options, list, late) {
    const element = popup.getElement();
    const slot = element?.querySelector(SLOT);
    if (!slot || slot.dataset.key === options.key) return;
    list = shown(list, options.month);
    slot.dataset.key = options.key;
    slot.dataset.count = String(list.length);
    slot.innerHTML = markup(list, options);
    slot.hidden = !list.length;
    placeCredits(element, credits(list, options.lang), options.sourceLabel);
    if (!list.length) return;
    // Re-measure only: update() sets a string content again, which would empty the slot.
    popup._updateLayout?.();
    popup._updatePosition?.();
    if (popup.getContent?.() instanceof root.Node) popup.update();
    bindRow(popup, slot);
    // Content that arrives after the popup is read grows into place instead of jumping.
    if (late && slot.animate && !root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const height = slot.offsetHeight;
      slot.style.overflow = 'hidden';
      slot.animate([{ height: '0px', marginBottom: '0px', opacity: 0 }, { height: `${height}px`, opacity: 1 }], { duration: 160, easing: 'ease-out' })
        .finished.catch(() => {}).then(() => { slot.style.overflow = ''; });
    }
  }

  const api = { text, items, shown, peekSite, loadSite, peekSlugs, loadSlugs, thumbnail, markup, credits, mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasPopupSpecies = api;
})(typeof window === 'object' ? window : globalThis);
