// Destination name labels on the main map. Between zoom 5 and 10, while dive
// sites are shown, the names of nearby destinations link to their guide pages
// (/regions/<p>/). Hovering or focusing a label (or a first tap on a touch
// screen) outlines the area the destination covers and shows a small preview
// card. js/map-app.js imports this file, and it fetches the destination index,
// only once the map first reaches zoom 5.
(function (root) {
  'use strict';
  const MIN_ZOOM = 5;
  // From zoom 10 single sites take over and the labels are hidden.
  const MAX_ZOOM = 10;
  // Keep in step with the .destination-map-label CSS in index.html: two lines
  // (name 14px / line-height 17px, meta 11px / 14px) and 1px + 3px of padding.
  const NAME_FONT = '600 14px';
  const NAME_LETTER_SPACING = 0.2;
  const META_FONT = '600 11px';
  const LABEL_HEIGHT = 17 + 14 + 2;
  const LABEL_CHROME = 6;
  const PANE = 'destinationLabelPane';
  const AREA_PANE = 'destinationAreaPane';
  // Outlines smaller than this on screen are drawn as a circle of this size instead.
  const MIN_AREA_PX = 28;
  const HOVER_DELAY = 90;
  const HIDE_DELAY = 260;

  const visibleAtZoom = zoom => zoom >= MIN_ZOOM && zoom < MAX_ZOOM;
  const overlaps = (a, b, gap) =>
    a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

  // Places beside the destination centre to try, nearest first: right of it (the
  // text then starts next to the point, like a map place name), left, under,
  // over, then the same a little further out, clear of a cluster bubble.
  function spots(item) {
    const { x, y, w, h } = item;
    const out = [];
    for (const d of [6, 22]) {
      out.push(
        { left: x + d + 2, top: y - h / 2, side: 'right' },
        { left: x - d - 2 - w, top: y - h / 2, side: 'left' },
        { left: x - w / 2, top: y + d, side: 'below' },
        { left: x - w / 2, top: y - d - h, side: 'above' }
      );
    }
    return out;
  }

  // The label text: a combined name such as "Gili Islands | Lombok" shows its first part.
  const shortName = name => String(name || '').split(' | ')[0].trim() || String(name || '');

  // Greedy placement, largest destinations (most sites) first. A label is left
  // out when every spot would overlap a placed label or a marker, or leave the
  // map, or when a bigger destination of the same name is already labelled
  // nearby (some places have one guide per spelling of their country).
  function placeLabels(items, { width, height, obstacles = [], gap = 3, edge = 2, sameNameDistance = 320 }) {
    const placed = [];
    const sorted = [...items].sort((a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id)));
    for (const item of sorted) {
      if (item.name && placed.some(({ item: other }) => other.name === item.name && Math.hypot(other.x - item.x, other.y - item.y) < sameNameDistance)) continue;
      for (const spot of spots(item)) {
        const box = { left: spot.left, top: spot.top, right: spot.left + item.w, bottom: spot.top + item.h };
        if (box.left < edge || box.top < edge || box.right > width - edge || box.bottom > height - edge) continue;
        if (obstacles.some(other => overlaps(box, other, gap))) continue;
        if (placed.some(other => overlaps(box, other.box, gap))) continue;
        placed.push({ item, box, side: spot.side });
        break;
      }
    }
    return placed.map(({ item, box, side }) => ({ id: item.id, item, left: box.left, top: box.top, side }));
  }

  // The outline in index field h (see tools/destination_index.py): corner
  // offsets in hundredths of a degree, the first from the centre, then each
  // from the one before. Returns [lat, lng] corners, or null without an outline.
  function decodeHull(entry, lngShift = 0) {
    const h = entry?.h;
    if (!Array.isArray(h) || h.length < 6) return null;
    let lat = Math.round(entry.y * 100);
    let lng = Math.round(entry.x * 100);
    const points = [];
    for (let i = 0; i + 1 < h.length; i += 2) {
      lat += h[i];
      lng += h[i + 1];
      points.push([lat / 100, lng / 100 + lngShift]);
    }
    return points;
  }

  // Rounded corners: two rounds of Chaikin corner cutting on the closed outline.
  function smooth(points, rounds = 2) {
    let out = points;
    for (let round = 0; round < rounds; round += 1) {
      const next = [];
      out.forEach((a, index) => {
        const b = out[(index + 1) % out.length];
        next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      });
      out = next;
    }
    return out;
  }

  // The first spot beside the anchor box where the card fits on the map and
  // covers no marker and no other label; else the spot that covers the fewest
  // (a marker counts for more than a label).
  function placeCard(anchor, card, { width, height, obstacles = [], labels = [], gap = 8, edge = 8 }) {
    const midY = (anchor.top + anchor.bottom) / 2 - card.h / 2;
    const midX = (anchor.left + anchor.right) / 2 - card.w / 2;
    const options = [
      { left: anchor.right + gap, top: midY },
      { left: anchor.left - gap - card.w, top: midY },
      { left: midX, top: anchor.bottom + gap },
      { left: midX, top: anchor.top - gap - card.h }
    ].map(spot => ({
      left: Math.min(Math.max(spot.left, edge), width - edge - card.w),
      top: Math.min(Math.max(spot.top, edge), height - edge - card.h)
    }));
    let best = null;
    for (const spot of options) {
      const box = { left: spot.left, top: spot.top, right: spot.left + card.w, bottom: spot.top + card.h };
      if (overlaps(box, anchor, 0)) continue;
      const covered = 10 * obstacles.filter(other => overlaps(box, other, 0)).length + labels.filter(other => overlaps(box, other, 0)).length;
      if (!covered) return spot;
      if (!best || covered < best.covered) best = { ...spot, covered };
    }
    return best ? { left: best.left, top: best.top } : options[0];
  }

  // "saudi arabia" (a lookup key) -> "Saudi Arabia", for English and as a fallback.
  const SMALL_WORDS = new Set(['and', 'of', 'the', 'da', 'de', 'del', 'dos', 'la', 'le']);
  const titleCase = text => String(text || '').split(' ')
    .map((word, index) => (index && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(' ');

  function attach({ map, L, visible, lang, obstaclePanes = [] }) {
    const destinations = root.DiveAtlasDestinations;
    const document = root.document;
    const pane = map.getPane(PANE) || map.createPane(PANE);
    // Under every point-marker pane (610+), so markers stay on top and keep their taps.
    pane.style.zIndex = '605';
    const areaPane = map.getPane(AREA_PANE) || map.createPane(AREA_PANE);
    // The outline sits under the labels and markers and never takes a tap.
    areaPane.style.zIndex = '604';
    areaPane.style.pointerEvents = 'none';
    const areaRenderer = L.svg({ pane: AREA_PANE });
    const layer = L.layerGroup().addTo(map);
    const context = document.createElement('canvas').getContext('2d');
    let entries = null;
    let loading = false;
    let shown = '';
    let settleTimer = null;
    let fontFamily = 'sans-serif';

    // The preview: one outline and one card at a time.
    let active = null; // { key, item, mode: 'hover' | 'touch' }
    let outline = null;
    let card = null;
    let showTimer = null;
    let hideTimer = null;
    const previewed = new Set();

    function displayName(entry, language) {
      const search = root.DiveAtlasAreaSearch;
      return shortName((search?.placeDisplayName && search.placeDisplayName(entry.n, entry.country, language)) || entry.n);
    }
    function countryName(entry, language) {
      if (!entry.country) return '';
      const search = root.DiveAtlasAreaSearch;
      const localized = search?.countryDisplayName ? search.countryDisplayName(entry.country, language) : '';
      return localized && localized !== entry.country ? localized : titleCase(entry.country);
    }
    const count = (template, value, language) => template.replace('{count}', new Intl.NumberFormat(language || 'en').format(value));
    function measure(text, font, letterSpacing = 0) {
      if (!context) return text.length * (font === NAME_FONT ? 8 : 6.5);
      context.font = `${font} ${fontFamily}`;
      return context.measureText(text).width + letterSpacing * [...text].length;
    }
    function obstacles() {
      const container = map.getContainer();
      const origin = container.getBoundingClientRect();
      const boxes = [];
      for (const name of obstaclePanes) {
        const markerPane = map.getPane(name);
        if (!markerPane) continue;
        for (const element of markerPane.querySelectorAll('.leaflet-marker-icon, .leaflet-interactive')) {
          const rect = element.getBoundingClientRect();
          if (!rect.width && !rect.height) continue;
          boxes.push({ left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top });
        }
      }
      return boxes;
    }
    function labelIcon(item, left, top, side) {
      const copy = destinations.text(lang());
      const esc = destinations.escapeHtml;
      const label = esc(copy.open.replace('{name}', item.name));
      return L.divIcon({
        className: `destination-map-label destination-map-label--${side}`,
        html: `<a href="/regions/${esc(item.entry.p)}/" data-ui-action="destination_from_label" data-destination="${esc(item.entry.p)}" aria-label="${label}">`
          + `<span class="destination-map-label__name">${esc(item.name)}</span>`
          + `<span class="destination-map-label__meta">${esc(item.meta)}</span></a>`,
        iconSize: [item.w, item.h],
        iconAnchor: [item.x - left, item.y - top]
      });
    }

    // ----- Preview: outline and card -----
    function clearOutline() {
      if (outline) outline.remove();
      outline = null;
    }
    function drawOutline(item) {
      clearOutline();
      const style = { pane: AREA_PANE, renderer: areaRenderer, interactive: false, className: 'destination-area-outline', weight: 2, dashArray: '6 5', lineJoin: 'round', lineCap: 'round', fillOpacity: 0.1 };
      const hull = decodeHull(item.entry, item.lng - item.entry.x);
      if (hull) {
        const pixels = hull.map(point => map.latLngToContainerPoint(point));
        const xs = pixels.map(point => point.x);
        const ys = pixels.map(point => point.y);
        if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= MIN_AREA_PX) {
          outline = L.polygon(smooth(hull), { ...style, smoothFactor: 0.5 }).addTo(map);
          return;
        }
      }
      // A destination whose sites share one or two spots, or too small to see at this zoom.
      outline = L.circleMarker([item.lat, item.lng], { ...style, radius: MIN_AREA_PX / 2 }).addTo(map);
    }
    function cardMarkup(item) {
      const language = lang();
      const copy = destinations.text(language);
      const esc = destinations.escapeHtml;
      const entry = item.entry;
      const href = `/regions/${esc(entry.p)}/`;
      const country = countryName(entry, language);
      const facts = [`<span>${esc(count(copy.count, entry.s, language))}</span>`];
      if (entry.m) facts.push(`<span>${esc(copy.best)}: ${esc(destinations.monthRanges(entry.m, language))}</span>`);
      const species = (entry.sp || []).slice(0, 2).map(slug =>
        `<a class="destination-preview__chip" href="/species/${esc(slug)}/" data-ui-action="species_from_label">${esc(destinations.speciesName(slug))}</a>`).join('');
      return `<div class="destination-preview__head"><div class="destination-preview__title">${esc(item.name)}</div>`
        + (country ? `<div class="destination-preview__country">${esc(country)}</div>` : '') + '</div>'
        + `<div class="destination-preview__facts">${facts.join('')}</div>`
        + (species ? `<div class="destination-preview__life"><span class="destination-preview__label">${esc(copy.nearby)}</span><span class="destination-preview__chips">${species}</span></div>` : '')
        + `<a class="destination-preview__open" href="${href}" data-ui-action="destination_from_label" data-destination="${esc(entry.p)}">${esc(copy.openGuide)}</a>`;
    }
    function ensureCard() {
      if (card) return card;
      card = document.createElement('div');
      card.className = 'destination-preview';
      card.setAttribute('role', 'dialog');
      card.hidden = true;
      card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
      card.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch' && active?.mode === 'hover') scheduleHide(); });
      card.addEventListener('focusout', event => { if (active?.mode === 'hover' && !card.contains(event.relatedTarget)) scheduleHide(); });
      // Taps on the card are its own: they must not reach the map below.
      for (const type of ['click', 'dblclick', 'pointerdown', 'touchstart', 'wheel']) {
        card.addEventListener(type, event => event.stopPropagation());
      }
      document.body.appendChild(card);
      return card;
    }
    function labelElement(key) {
      for (const link of pane.querySelectorAll('.destination-map-label a')) {
        if (link.closest('.leaflet-marker-icon')?.dataset.destinationKey === key) return link;
      }
      return null;
    }
    function markActive() {
      for (const icon of pane.querySelectorAll('.destination-map-label')) {
        icon.classList.toggle('is-active', Boolean(active) && icon.dataset.destinationKey === active.key);
      }
    }
    function showPreview(item, mode) {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      // The card and a site popup or sheet never show together.
      map.closePopup();
      const same = active?.key === item.id;
      active = { key: item.id, item, mode };
      if (!same || !outline) drawOutline(item);
      const element = ensureCard();
      element.innerHTML = cardMarkup(item);
      element.setAttribute('aria-label', item.name);
      element.classList.toggle('destination-preview--sheet', mode === 'touch');
      element.classList.toggle('destination-preview--anchored', mode !== 'touch');
      element.style.left = '';
      element.style.top = '';
      element.hidden = false;
      if (mode !== 'touch') positionCard(item);
      markActive();
      if (!previewed.has(item.id)) {
        previewed.add(item.id);
        root.DiveAtlasAnalytics?.track('ui_action', { kind: 'destination_label_preview', surface: mode });
      }
    }
    function positionCard(item) {
      const link = labelElement(item.id);
      if (!link || !card) return;
      const container = map.getContainer().getBoundingClientRect();
      const rect = link.getBoundingClientRect();
      const anchor = { left: rect.left - container.left, top: rect.top - container.top, right: rect.right - container.left, bottom: rect.bottom - container.top };
      const relative = rect => ({ left: rect.left - container.left, top: rect.top - container.top, right: rect.right - container.left, bottom: rect.bottom - container.top });
      const labels = [...pane.querySelectorAll('.destination-map-label a')].filter(other => other !== link).map(other => relative(other.getBoundingClientRect()));
      const spot = placeCard(anchor, { w: card.offsetWidth, h: card.offsetHeight }, { width: container.width, height: container.height, obstacles: obstacles(), labels });
      card.style.left = `${Math.round(container.left + spot.left)}px`;
      card.style.top = `${Math.round(container.top + spot.top)}px`;
    }
    function hidePreview() {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      if (!active && !outline) return;
      active = null;
      clearOutline();
      if (card) card.hidden = true;
      markActive();
    }
    function scheduleHide() {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hidePreview, HIDE_DELAY);
    }

    function wire(element, item) {
      const link = element?.querySelector('a');
      if (!link) return;
      element.dataset.destinationKey = item.id;
      let down = null;
      let pointerType = 'mouse';
      link.addEventListener('pointerdown', event => {
        down = [event.clientX, event.clientY];
        pointerType = event.pointerType || 'mouse';
        // A first tap only previews: it must not count as opening the guide.
        if (pointerType === 'touch' && active?.key !== item.id) link.removeAttribute('data-ui-action');
      });
      // The map would treat the click as its own (placing a location pin), and a
      // drag that starts on a label must pan the map without opening the guide.
      link.addEventListener('click', event => {
        event.stopPropagation();
        const dragged = down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6;
        down = null;
        const wasArmed = link.hasAttribute('data-ui-action');
        link.setAttribute('data-ui-action', 'destination_from_label');
        if (dragged) {
          event.preventDefault();
          return;
        }
        if (pointerType === 'touch' && (!wasArmed || active?.key !== item.id)) {
          event.preventDefault();
          showPreview(item, 'touch');
        }
        pointerType = 'mouse';
      });
      link.addEventListener('dblclick', event => event.stopPropagation());
      link.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(hideTimer);
        if (active?.key === item.id) return;
        clearTimeout(showTimer);
        showTimer = setTimeout(() => showPreview(item, 'hover'), HOVER_DELAY);
      });
      link.addEventListener('pointerleave', event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(showTimer);
        if (active?.key === item.id && active.mode === 'hover') scheduleHide();
      });
      link.addEventListener('focus', () => {
        if (link.matches(':focus-visible')) showPreview(item, 'hover');
      });
      link.addEventListener('blur', event => {
        if (active?.key === item.id && active.mode === 'hover' && !card?.contains(event.relatedTarget)) scheduleHide();
      });
    }

    function hide() {
      hidePreview();
      layer.clearLayers();
      shown = '';
    }
    function sync() {
      clearTimeout(settleTimer);
      if (!visible() || !visibleAtZoom(map.getZoom())) {
        hide();
        return;
      }
      if (!entries) {
        if (loading) return;
        loading = true;
        destinations.load().then(index => {
          entries = Object.entries(index || {}).map(([key, entry]) => ({ ...entry, key, country: key.split('|')[0] }));
          sync();
        }, () => { loading = false; });
        return;
      }
      const size = map.getSize();
      const bounds = map.getBounds().pad(0.05);
      const centerLng = map.getCenter().lng;
      const language = lang();
      const copy = destinations.text(language);
      fontFamily = root.getComputedStyle(map.getContainer()).fontFamily || 'sans-serif';
      const items = [];
      for (const entry of entries) {
        // Use the world copy nearest the view centre.
        const lng = entry.x + 360 * Math.round((centerLng - entry.x) / 360);
        if (!bounds.contains([entry.y, lng])) continue;
        const point = map.latLngToContainerPoint([entry.y, lng]);
        const name = displayName(entry, language);
        const meta = count(copy.labelLine, entry.s, language);
        const w = Math.ceil(Math.max(measure(name, NAME_FONT, NAME_LETTER_SPACING), measure(meta, META_FONT)) + LABEL_CHROME);
        items.push({ id: entry.key, entry, name, meta, lat: entry.y, lng, x: point.x, y: point.y, w, h: LABEL_HEIGHT, rank: entry.s });
      }
      const placed = placeLabels(items, { width: size.x, height: size.y, obstacles: obstacles() });
      // Panning keeps each label beside its destination: redraw only when the set changes.
      const signature = `${language}|${placed.map(({ item, left, top }) => `${item.id}:${item.lng}:${Math.round(item.x - left)}:${Math.round(item.y - top)}`).join(',')}`;
      if (signature === shown) return;
      layer.clearLayers();
      shown = signature;
      for (const { item, left, top, side } of placed) {
        const marker = L.marker([item.lat, item.lng], { pane: PANE, icon: labelIcon(item, left, top, side), interactive: false, keyboard: false });
        marker.addTo(layer);
        wire(marker.getElement(), item);
      }
      // A previewed destination that lost its label loses its preview too.
      if (active && !placed.some(({ item }) => item.id === active.key)) hidePreview();
      else markActive();
    }

    // Labels are placed around the markers of one zoom level: hide them while
    // zooming and place them again once the markers have settled.
    map.on('zoomstart', hide);
    map.on('zoomend', () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(sync, 480);
    });
    // Moving the map, tapping it or opening a site popup or sheet dismisses the preview.
    map.on('movestart click popupopen', hidePreview);
    // On touch, a tap on open map only dismisses the preview sheet, like closing a
    // sheet: it does not also drop a location pin. Taps on markers, popups and
    // controls go through as usual.
    map.getContainer().addEventListener('click', event => {
      if (active?.mode !== 'touch') return;
      const target = event.target instanceof root.Element ? event.target : null;
      if (target?.closest('.leaflet-marker-icon, .leaflet-interactive, .leaflet-popup, .leaflet-control-container, .destination-map-label')) return;
      event.stopPropagation();
      hidePreview();
    }, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && active) hidePreview(); });

    return { sync, hide, hidePreview };
  }

  const api = { attach, placeLabels, placeCard, decodeHull, smooth, shortName, titleCase, visibleAtZoom, MIN_ZOOM, MAX_ZOOM, LABEL_HEIGHT };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationLabels = api;
})(typeof window === 'object' ? window : globalThis);
