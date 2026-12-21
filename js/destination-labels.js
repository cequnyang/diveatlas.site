// Destination name labels on the main map. Between zoom 5 and 10, while dive
// sites are shown, the names of nearby destinations link to their guide pages
// (/regions/<p>/). Where they are too dense, a label gathers its unplaced
// neighbours as "+N". Hovering or focusing a label (or a first tap on a touch
// screen) outlines the area the destination covers and opens a map popup (a
// bottom sheet on phones) with the destination, or the list of gathered ones.
// js/map-app.js imports this file, and it fetches the destination index, only
// once the map first reaches zoom 5.
(function (root) {
  'use strict';
  const MIN_ZOOM = 5;
  // From zoom 10 single sites take over and the labels are hidden.
  const MAX_ZOOM = 10;
  // Keep in step with the .destination-map-label CSS in index.html: one line
  // (name 12px / line-height 15px, "+N" 11px), 1px + 3px of padding, and a 6px dot
  // with a 4px gap before the name.
  const NAME_FONT = '600 12px';
  const NAME_LETTER_SPACING = 0.1;
  const MORE_FONT = '600 11px';
  const MORE_GAP = 4;
  const LABEL_HEIGHT = 15 + 2;
  const DOT = 6;
  const LABEL_CHROME = 6 + DOT + 4;
  // Space kept between two labels, and between a label and a marker.
  const LABEL_GAP = 10;
  const MARKER_GAP = 6;
  // At most this many labels in view, on a phone-sized map and otherwise.
  const MAX_LABELS_COMPACT = 6;
  const MAX_LABELS = 12;
  const COMPACT_WIDTH = 720;
  // An unplaced destination joins the nearest label within this distance.
  const ATTACH_DISTANCE = 120;
  // ...and only if its centre is also within this many kilometres of that label's.
  const ATTACH_KM = 150;
  const PANE = 'destinationLabelPane';
  const AREA_PANE = 'destinationAreaPane';
  // Outlines smaller than this on screen are drawn as a circle of this size instead.
  const MIN_AREA_PX = 28;
  const HOVER_DELAY = 90;
  const HIDE_DELAY = 300;

  const visibleAtZoom = zoom => zoom >= MIN_ZOOM && zoom < MAX_ZOOM;
  const overlaps = (a, b, gap) =>
    a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

  // Places beside the destination centre to try, nearest first: right of it (the
  // text then starts next to the point, like a map place name), left, under,
  // over, then the same further out, clear of a cluster bubble and its 6px margin.
  function spots(item) {
    const { x, y, w, h } = item;
    const out = [];
    for (const d of [6, 22, 32]) {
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

  // Greedy placement, largest destinations (most sites) first, up to maxLabels.
  // A label is left out when every spot would come too close to a placed label
  // or a marker, or leave the map, or when a bigger destination of the same name
  // is already labelled nearby (some places have one guide per spelling of their country).
  function placeLabels(items, { width, height, obstacles = [], gap = LABEL_GAP, markerGap = MARKER_GAP, edge = 2,
    sameNameDistance = 320, maxLabels = Infinity }) {
    const placed = [];
    const sorted = [...items].sort((a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id)));
    for (const item of sorted) {
      if (placed.length >= maxLabels) break;
      if (item.name && placed.some(({ item: other }) => other.name === item.name && Math.hypot(other.x - item.x, other.y - item.y) < sameNameDistance)) continue;
      for (const spot of spots(item)) {
        const box = { left: spot.left, top: spot.top, right: spot.left + item.w, bottom: spot.top + item.h };
        if (box.left < edge || box.top < edge || box.right > width - edge || box.bottom > height - edge) continue;
        if (obstacles.some(other => overlaps(box, other, markerGap))) continue;
        if (placed.some(other => overlaps(box, other.box, gap))) continue;
        placed.push({ item, box, side: spot.side });
        break;
      }
    }
    return placed.map(({ item, box, side }) => ({ id: item.id, item, left: box.left, top: box.top, side }));
  }

  // Distance from a point to a box (0 inside it).
  const distanceToBox = (x, y, box) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));

  // Great-circle distance in kilometres between two {lat, lng} centres.
  function kmBetween(a, b) {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
      + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Each destination in view that got no label joins the nearest label within
  // ATTACH_DISTANCE on screen and maxKm on the ground (largest first within a
  // label); the rest stay hidden: two places that merely look close at a low zoom
  // are not neighbours.
  function attachUnplaced(items, placed, { width, height, distance = ATTACH_DISTANCE, maxKm = ATTACH_KM }) {
    const groups = new Map(placed.map(entry => [entry.id, []]));
    const taken = new Set(placed.map(entry => entry.id));
    for (const item of items) {
      if (taken.has(item.id) || item.x < 0 || item.y < 0 || item.x > width || item.y > height) continue;
      let best = null;
      for (const entry of placed) {
        if (Number.isFinite(item.lat) && Number.isFinite(entry.item.lat) && kmBetween(item, entry.item) > maxKm) continue;
        const box = { left: entry.left, top: entry.top, right: entry.left + entry.item.w, bottom: entry.top + entry.item.h };
        const d = Math.min(distanceToBox(item.x, item.y, box), Math.hypot(item.x - entry.item.x, item.y - entry.item.y));
        if (d <= distance && (!best || d < best.d)) best = { d, entry };
      }
      if (best) groups.get(best.entry.id).push(item);
    }
    for (const list of groups.values()) list.sort((a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id)));
    return groups;
  }

  // Placement with gathering: a label that gathers others shows "+N", which
  // makes it wider, so place again with the wider boxes until the layout holds.
  // widthFor(item, n) gives an item's label width with n gathered (0: none).
  function layoutLabels(items, { width, height, obstacles = [], maxLabels = Infinity, widthFor = item => item.w, distance = ATTACH_DISTANCE, maxKm = ATTACH_KM }) {
    const extra = new Map();
    let placed = [];
    let groups = new Map();
    for (let round = 0; round < 4; round += 1) {
      const sized = items.map(item => ({ ...item, w: widthFor(item, extra.get(item.id) || 0) }));
      placed = placeLabels(sized, { width, height, obstacles, maxLabels });
      groups = attachUnplaced(sized, placed, { width, height, distance, maxKm });
      // Done once no placed label needs another width for its count.
      const stable = placed.every(entry => entry.item.w === widthFor(entry.item, groups.get(entry.id).length));
      for (const entry of placed) extra.set(entry.id, groups.get(entry.id).length);
      if (stable) break;
    }
    // Size each label for its final count; a label that would now touch another drops out.
    const out = [];
    for (const entry of placed) {
      const group = groups.get(entry.id);
      const w = widthFor(entry.item, group.length);
      const box = { left: entry.left, top: entry.top, right: entry.left + w, bottom: entry.top + entry.item.h };
      if (w > entry.item.w && (box.right > width - 2 || obstacles.some(other => overlaps(box, other, MARKER_GAP))
        || out.some(other => overlaps(box, other.box, LABEL_GAP)))) continue;
      out.push({ ...entry, item: { ...entry.item, w }, group, box });
    }
    return out.map(({ box, ...entry }) => entry);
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

  // "saudi arabia" (a lookup key) -> "Saudi Arabia", for English and as a fallback.
  const SMALL_WORDS = new Set(['and', 'of', 'the', 'da', 'de', 'del', 'dos', 'la', 'le']);
  const titleCase = text => String(text || '').split(' ')
    .map((word, index) => (index && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(' ');

  function attach({ map, L, visible, lang, obstaclePanes = [], createPopup, openPopup }) {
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

    // The preview: one outline and one popup at a time.
    let active = null; // { key, item, group, mode: 'hover' | 'touch', selected }
    let outline = null;
    let popup = null;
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
      if (!context) return text.length * 7;
      context.font = `${font} ${fontFamily}`;
      return context.measureText(text).width + letterSpacing * [...text].length;
    }
    const moreText = n => `+${n}`;
    const labelWidth = (item, more) => Math.ceil(measure(item.name, NAME_FONT, NAME_LETTER_SPACING)
      + (more ? MORE_GAP + measure(moreText(more), MORE_FONT) : 0) + LABEL_CHROME);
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
    function labelIcon(item, group, left, top, side) {
      const copy = destinations.text(lang());
      const esc = destinations.escapeHtml;
      const label = esc(copy.open.replace('{name}', item.name));
      const more = group.length ? `<span class="destination-map-label__more" aria-hidden="true">${esc(moreText(group.length))}</span>` : '';
      return L.divIcon({
        className: `destination-map-label destination-map-label--${side}`,
        html: `<a href="/regions/${esc(item.entry.p)}/" data-ui-action="destination_from_label" data-destination="${esc(item.entry.p)}" aria-label="${label}">`
          + `<span class="destination-map-label__name">${esc(item.name)}</span>${more}</a>`,
        iconSize: [item.w, item.h],
        iconAnchor: [item.x - left, item.y - top]
      });
    }

    // ----- Preview: outline and popup -----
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
    // The destination's own popup, in the dive-site popup's structure and classes.
    function detailMarkup(item) {
      const language = lang();
      const copy = destinations.text(language);
      const esc = destinations.escapeHtml;
      const entry = item.entry;
      const href = `/regions/${esc(entry.p)}/`;
      const meta = [countryName(entry, language), count(copy.count, entry.s, language)].filter(Boolean).join(' · ');
      const species = (entry.sp || []).slice(0, 2).map(slug =>
        `<a class="dive-popup-destination__chip" href="/species/${esc(slug)}/" data-ui-action="species_from_label">${esc(destinations.speciesName(slug))}</a>`).join('');
      const life = [
        entry.m ? `<span class="dive-popup-destination__months">${esc(copy.best)}: ${esc(destinations.monthRanges(entry.m, language))}</span>` : '',
        species ? `<span class="dive-popup-destination__label">${esc(copy.nearby)}</span><span class="dive-popup-destination__chips">${species}</span>` : ''
      ].join('');
      return `<div class="bio-popup destination-popup">`
        + `<div class="bio-popup-title"><a class="dive-popup-detail-link" href="${href}" data-ui-action="destination_from_label">${esc(item.name)}</a></div>`
        + `<div class="dive-popup-location">${esc(meta)}</div>`
        + (life ? `<div class="dive-popup-destination"><div class="dive-popup-destination__life">${life}</div></div>` : '')
        + `<a class="destination-popup-open" href="${href}" data-ui-action="destination_from_label" data-destination="${esc(entry.p)}">${esc(copy.openGuide)}</a>`
        + `</div>`;
    }
    // A label that gathers others: its own destination first, then the gathered ones.
    function listMarkup(rows, selected, touch) {
      const language = lang();
      const copy = destinations.text(language);
      const esc = destinations.escapeHtml;
      const items = rows.map(row => {
        const href = `/regions/${esc(row.entry.p)}/`;
        const meta = [countryName(row.entry, language), count(copy.count, row.entry.s, language)].filter(Boolean).join(' · ');
        const isSelected = row.id === selected;
        // On touch, a row's first tap only selects it: it carries no analytics action until then.
        const action = !touch || isSelected ? ' data-ui-action="destination_from_label"' : '';
        return `<li class="destination-popup-row${isSelected ? ' is-selected' : ''}" data-destination-key="${esc(row.id)}">`
          + `<a class="destination-popup-row__main" href="${href}"${action}>`
          + `<span class="destination-popup-row__name">${esc(row.name)}</span>`
          + `<span class="destination-popup-row__meta">${esc(meta)}</span></a>`
          + `<a class="destination-popup-row__guide" href="${href}" data-ui-action="destination_from_label" aria-label="${esc(copy.open.replace('{name}', row.name))}">${esc(copy.guide)}</a>`
          + `</li>`;
      }).join('');
      return `<div class="bio-popup destination-popup destination-popup--list">`
        + `<div class="bio-popup-title">${esc(count(copy.places, rows.length, language))}</div>`
        + `<ul class="destination-popup-list">${items}</ul></div>`;
    }
    const rowsOf = preview => [preview.item, ...preview.group];
    function popupContent(preview) {
      return preview.group.length ? listMarkup(rowsOf(preview), preview.selected, preview.mode === 'touch') : detailMarkup(preview.item);
    }
    function ensurePopup() {
      if (popup) return popup;
      const options = { maxWidth: 280, minWidth: 210, closeButton: true, autoPan: false, className: 'dive-site-popup destination-popup-container' };
      popup = createPopup ? createPopup(options) : L.popup(options);
      popup._diveAtlasLayerKey = 'destination';
      // Closed by its button, by another popup or sheet opening, or by a swipe.
      // Switching sheets closes and reopens it in one go: clear only if it stays closed.
      popup.on('remove', () => setTimeout(() => {
        if (map.hasLayer(popup)) return;
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
        active = null;
        clearOutline();
        markActive();
      }, 0));
      popup.on('add', bindPopupElement);
      return popup;
    }
    function bindPopupElement() {
      const element = popup?.getElement();
      if (!element || element._diveAtlasDestinationBound) return;
      element._diveAtlasDestinationBound = true;
      element.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') clearTimeout(hideTimer); });
      element.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch' && active?.mode === 'hover') scheduleHide(); });
      // Hovering a list row (or focusing it) outlines that destination instead.
      element.addEventListener('pointerover', event => {
        if (event.pointerType === 'touch') return;
        const row = event.target instanceof root.Element ? event.target.closest('.destination-popup-row') : null;
        if (row) selectRow(row.dataset.destinationKey);
      });
      element.addEventListener('focusin', event => {
        // Keyboard focus only: a tap focuses the link too, and must stay a first tap.
        if (!event.target.matches?.(':focus-visible')) return;
        const row = event.target.closest?.('.destination-popup-row');
        if (row) selectRow(row.dataset.destinationKey);
      });
      // On touch, the first tap on a row selects it; a second tap, or its guide link, opens the guide.
      element.addEventListener('click', event => {
        const main = event.target instanceof root.Element ? event.target.closest('.destination-popup-row__main') : null;
        if (!main || active?.mode !== 'touch') return;
        const key = main.closest('.destination-popup-row').dataset.destinationKey;
        if (key === active.selected) return;
        event.preventDefault();
        selectRow(key);
      });
    }
    function selectRow(key) {
      if (!active || !active.group.length || key === active.selected) return;
      const row = rowsOf(active).find(candidate => candidate.id === key);
      if (!row) return;
      active.selected = key;
      drawOutline(row);
      applySelection();
    }
    function applySelection() {
      const element = popup?.getElement();
      if (!element || !active) return;
      for (const row of element.querySelectorAll('.destination-popup-row')) {
        const selected = row.dataset.destinationKey === active.selected;
        row.classList.toggle('is-selected', selected);
        const main = row.querySelector('.destination-popup-row__main');
        if (selected || active.mode !== 'touch') main?.setAttribute('data-ui-action', 'destination_from_label');
        else main?.removeAttribute('data-ui-action');
      }
      // Managed placement may set the content again: keep the selection in it.
      const content = element.querySelector('.leaflet-popup-content');
      if (content) popup._content = content.innerHTML;
    }
    function markActive() {
      for (const icon of pane.querySelectorAll('.destination-map-label')) {
        icon.classList.toggle('is-active', Boolean(active) && icon.dataset.destinationKey === active.key);
      }
    }
    function showPreview(item, group, mode) {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      if (active?.key === item.id && active.mode === mode && popup && map.hasLayer(popup)) return;
      const preview = { key: item.id, item, group, mode, selected: item.id };
      const target = ensurePopup();
      target.setContent(popupContent(preview));
      const latlng = L.latLng(item.lat, item.lng);
      if (openPopup) openPopup(`destination:${item.id}`, target, latlng);
      else target.setLatLng(latlng).openOn(map);
      // Opening closes any other popup or sheet (its remove handler clears the old preview first).
      active = preview;
      drawOutline(item);
      bindPopupElement();
      markActive();
      if (!previewed.has(item.id)) {
        previewed.add(item.id);
        root.DiveAtlasAnalytics?.track('ui_action', { kind: 'destination_label_preview', surface: mode });
      }
    }
    function hidePreview() {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      if (popup && map.hasLayer(popup)) map.closePopup(popup);
      active = null;
      clearOutline();
      markActive();
    }
    function scheduleHide() {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hidePreview, HIDE_DELAY);
    }

    function wire(element, item, group) {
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
          showPreview(item, group, 'touch');
        }
        pointerType = 'mouse';
      });
      link.addEventListener('dblclick', event => event.stopPropagation());
      link.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(hideTimer);
        if (active?.key === item.id) return;
        clearTimeout(showTimer);
        showTimer = setTimeout(() => showPreview(item, group, 'hover'), HOVER_DELAY);
      });
      link.addEventListener('pointerleave', event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(showTimer);
        if (active?.key === item.id && active.mode === 'hover') scheduleHide();
      });
      link.addEventListener('focus', () => {
        if (link.matches(':focus-visible')) showPreview(item, group, 'hover');
      });
      link.addEventListener('blur', event => {
        if (active?.key === item.id && active.mode === 'hover' && !popup?.getElement()?.contains(event.relatedTarget)) scheduleHide();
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
      fontFamily = root.getComputedStyle(map.getContainer()).fontFamily || 'sans-serif';
      const items = [];
      for (const entry of entries) {
        // Use the world copy nearest the view centre.
        const lng = entry.x + 360 * Math.round((centerLng - entry.x) / 360);
        if (!bounds.contains([entry.y, lng])) continue;
        const point = map.latLngToContainerPoint([entry.y, lng]);
        const name = displayName(entry, language);
        const item = { id: entry.key, entry, name, lat: entry.y, lng, x: point.x, y: point.y, h: LABEL_HEIGHT, rank: entry.s };
        item.w = labelWidth(item, 0);
        items.push(item);
      }
      const placed = layoutLabels(items, {
        width: size.x, height: size.y, obstacles: obstacles(),
        maxLabels: size.x <= COMPACT_WIDTH ? MAX_LABELS_COMPACT : MAX_LABELS,
        widthFor: (item, more) => labelWidth(item, more)
      });
      // Panning keeps each label beside its destination: redraw only when the set changes.
      const signature = `${language}|${placed.map(({ item, group, left, top }) => `${item.id}:${item.lng}:${Math.round(item.x - left)}:${Math.round(item.y - top)}:${group.map(other => other.id).join('+')}`).join(',')}`;
      if (signature === shown) return;
      layer.clearLayers();
      shown = signature;
      for (const { item, group, left, top, side } of placed) {
        const marker = L.marker([item.lat, item.lng], { pane: PANE, icon: labelIcon(item, group, left, top, side), interactive: false, keyboard: false });
        marker.addTo(layer);
        wire(marker.getElement(), item, group);
      }
      // A previewed destination stays open when the layout changes under it (a sheet
      // centring its point moves the map and can drop its label): the popup and outline are its own.
      markActive();
    }

    // Labels are placed around the markers of one zoom level: hide them while
    // zooming and place them again once the markers have settled.
    map.on('zoomstart', hide);
    map.on('zoomend', () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(sync, 480);
    });
    // Dragging or tapping the map dismisses the preview (zooming does through hide(),
    // and another popup closes it by itself). Programmatic moves, such as a sheet
    // centring its point, do not.
    map.on('dragstart click', () => { if (active) hidePreview(); });
    // On touch, a tap on open map only dismisses the preview sheet: it does not
    // also drop a location pin. Taps on markers, popups and controls go through as usual.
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

  const api = { attach, placeLabels, attachUnplaced, layoutLabels, decodeHull, smooth, kmBetween, shortName, titleCase, visibleAtZoom,
    MIN_ZOOM, MAX_ZOOM, ATTACH_KM, LABEL_HEIGHT, LABEL_GAP, MARKER_GAP, MAX_LABELS, MAX_LABELS_COMPACT };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationLabels = api;
})(typeof window === 'object' ? window : globalThis);
