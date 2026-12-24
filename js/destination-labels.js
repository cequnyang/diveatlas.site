// Destination name labels on the main map. At every zoom, while dive sites are
// shown, the names of nearby destinations link to their guide pages
// (/regions/<p>/). Where they are too dense, a label gathers its unplaced
// neighbours as "+N". Hovering or focusing a label outlines the area the
// destination covers; clicking or tapping it opens a map popup (a bottom sheet
// on phones) with the destination, or the list of gathered ones. A row of that
// list opens its destination's popup in the list's place, with a way back. The
// popup holds the link to the guide; the label's own href serves modified clicks.
// js/map-app.js imports this file, and it fetches the destination index, lazily
// once the dive-site layer is on, at an idle moment after the first map data.
(function (root) {
  'use strict';
  // Keep in step with the .destination-map-label CSS in index.html: the name is
  // 11px on phones and 12px otherwise (line-height 1, weight 600, 0.01em
  // tracking), "+N" 11px / 600 in the name's colour (tabular figures) after a 3px gap, and a 7px dot with a 1.5px ring.
  const NAME_SIZE = 12;
  const NAME_SIZE_COMPACT = 11;
  const NAME_WEIGHT = 600;
  const NAME_TRACKING = 0.01;
  const MORE_FONT = '600 11px';
  const MORE_GAP = 3;
  const DOT = 7;
  // The dot's box includes its ring.
  const DOT_BOX = DOT + 3;
  const DOT_TEXT_GAP = 5;
  const DOT_STACK_GAP = 4;
  // A name anchored to a marker or cluster stands this far outside its edge.
  const ANCHOR_GAP = 4;
  // A destination's centre within this of a marker's box is under that marker.
  const ANCHOR_SLACK = 2;
  // Space kept between two labels, and from markers, the basemap's own text and the page chrome.
  const LABEL_GAP = 8;
  const MARKER_GAP = 6;
  const CHROME_GAP = 8;
  const BASEMAP_GAP = 3;
  // At most this many labels in view, on a phone-sized map and otherwise.
  const MAX_LABELS_COMPACT = 5;
  const MAX_LABELS = 10;
  // Phones: a coarse pointer or a map narrower than this.
  const COMPACT_WIDTH = 768;
  // An unplaced destination joins the nearest label within this distance...
  const ATTACH_DISTANCE = 120;
  // ...and only if its centre is also within this many kilometres of that label's.
  const ATTACH_KM = 150;
  const PANE = 'destinationLabelPane';
  const AREA_PANE = 'destinationAreaPane';
  // Outlines smaller than this on screen are drawn as a circle of this size instead.
  const MIN_AREA_PX = 28;
  // Page chrome that floats over the map, measured at every placement.
  const CHROME_SELECTORS = ['#topMenuBar', '#bioLegend', '.leaflet-control-container .leaflet-control', '.attribution-pill__toggle', '.leaflet-popup.diveatlas-mobile-sheet'];

  const overlaps = (a, b, gap) =>
    a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

  // The four places for the name around the fixed dot, in the order tried: right
  // of it (the text starts next to the point, like a map place name), left,
  // above, below. item.w x item.h is the text (name and "+N"); the dot never moves.
  const SIDES = ['right', 'left', 'above', 'below'];
  function textRect(item, side) {
    const { x, y, w, h, anchor } = item;
    if (anchor) {
      // Under a marker or cluster: no dot of its own, the name stands against its edge.
      const cx = (anchor.left + anchor.right) / 2;
      const cy = (anchor.top + anchor.bottom) / 2;
      let left = cx - w / 2;
      let top = cy - h / 2;
      if (side === 'right') left = anchor.right + ANCHOR_GAP;
      else if (side === 'left') left = anchor.left - ANCHOR_GAP - w;
      else top = side === 'above' ? anchor.top - ANCHOR_GAP - h : anchor.bottom + ANCHOR_GAP;
      return { left, top, right: left + w, bottom: top + h };
    }
    const reach = DOT / 2 + DOT_TEXT_GAP;
    const stack = DOT / 2 + DOT_STACK_GAP;
    let left;
    let top = y - h / 2;
    if (side === 'right') left = x + reach;
    else if (side === 'left') left = x - reach - w;
    else {
      left = x - w / 2;
      top = side === 'above' ? y - stack - h : y + stack;
    }
    return { left, top, right: left + w, bottom: top + h };
  }
  // The label's box: the dot and the text together.
  function labelBox(item, side) {
    const text = textRect(item, side);
    if (item.anchor) return text;
    const r = DOT_BOX / 2;
    return {
      left: Math.min(text.left, item.x - r), top: Math.min(text.top, item.y - r),
      right: Math.max(text.right, item.x + r), bottom: Math.max(text.bottom, item.y + r)
    };
  }

  // The label text: a combined name such as "Gili Islands | Lombok" shows its first part.
  const shortName = name => String(name || '').split(' | ')[0].trim() || String(name || '');

  // Greedy placement, largest destinations (most sites) first, up to maxLabels.
  // A label is left out when its dot and text, in each of the four places, would come
  // too close to a placed label or an obstacle (a marker, the basemap's text, page chrome:
  // each with its own pad), or leave the map, or when a bigger destination of the same name
  // is already labelled nearby (some places have one guide per spelling of their country).
  function placeLabels(items, { width, height, obstacles = [], gap = LABEL_GAP, markerGap = MARKER_GAP, edge = 2,
    sameNameDistance = 320, maxLabels = Infinity }) {
    const placed = [];
    const sorted = [...items].sort((a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id)));
    for (const item of sorted) {
      if (placed.length >= maxLabels) break;
      if (item.name && placed.some(({ item: other }) => other.name === item.name && Math.hypot(other.x - item.x, other.y - item.y) < sameNameDistance)) continue;
      for (const side of SIDES) {
        const box = labelBox(item, side);
        if (box.left < edge || box.top < edge || box.right > width - edge || box.bottom > height - edge) continue;
        // Its own marker or cluster (the one it stands against) is not an obstacle.
        if (obstacles.some(other => other !== item.anchor && overlaps(box, other, other.pad ?? markerGap))) continue;
        if (placed.some(other => overlaps(box, other.box, gap))) continue;
        placed.push({ item, box, side });
        break;
      }
    }
    return placed.map(({ item, box, side }) => ({ id: item.id, item, side, box, ...textRect(item, side) }));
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
        const d = Math.min(distanceToBox(item.x, item.y, entry.box), Math.hypot(item.x - entry.item.x, item.y - entry.item.y));
        if (d <= distance && (!best || d < best.d)) best = { d, entry };
      }
      if (best) groups.get(best.entry.id).push(item);
    }
    for (const list of groups.values()) list.sort((a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id)));
    return groups;
  }

  // Placement with gathering: a label that gathers others shows "+N", which
  // makes it wider, so place again with the wider boxes until the layout holds.
  // widthFor(item, n) gives an item's text width with n gathered (0: none).
  function layoutLabels(items, { width, height, obstacles = [], maxLabels = Infinity, widthFor = item => item.w, distance = ATTACH_DISTANCE, maxKm = ATTACH_KM }) {
    // Destinations under one marker or cluster share a single name: the one with the most
    // sites, with the others gathered behind it as "+N".
    const byAnchor = new Map();
    const alone = [];
    for (const item of items) {
      if (!item.anchor) alone.push(item);
      else byAnchor.set(item.anchor, [...(byAnchor.get(item.anchor) || []), item]);
    }
    const byRank = (a, b) => b.rank - a.rank || String(a.id).localeCompare(String(b.id));
    items = [...alone, ...[...byAnchor.values()].map(list => {
      const [lead, ...members] = list.sort(byRank);
      return { ...lead, members };
    })];
    const extra = new Map(items.map(item => [item.id, item.members?.length || 0]));
    let placed = [];
    let groups = new Map();
    for (let round = 0; round < 4; round += 1) {
      const sized = items.map(item => ({ ...item, w: widthFor(item, extra.get(item.id) || 0) }));
      placed = placeLabels(sized, { width, height, obstacles, maxLabels });
      groups = attachUnplaced(sized, placed, { width, height, distance, maxKm });
      for (const entry of placed) groups.set(entry.id, [...(entry.item.members || []), ...groups.get(entry.id)].sort(byRank));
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
      const item = { ...entry.item, w };
      const box = labelBox(item, entry.side);
      if (w > entry.item.w && (box.left < 2 || box.right > width - 2 || box.top < 2 || box.bottom > height - 2
        || obstacles.some(other => other !== item.anchor && overlaps(box, other, other.pad ?? MARKER_GAP))
        || out.some(other => overlaps(box, other.box, LABEL_GAP)))) continue;
      out.push({ ...entry, ...textRect(item, entry.side), item, group, box });
    }
    return out;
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

  function attach({ map, L, visible, lang, obstaclePanes = [], basemap, createPopup, openPopup, sourceLabel = () => 'Source',
    sitesLabel = () => 'Dive sites', photoLabel = () => 'Photo', openSite = () => false, rating }) {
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

    // One popup at a time, and one outline: of the label pointed at or focused from the
    // keyboard, else of the destination the open popup shows.
    let active = null; // the open popup: { key, item, group, touch, selected, language }
    let pointed = null;
    let focused = null;
    let linked = null; // the destination a site popup's link points at
    let outline = null;
    let popup = null;
    const previewed = new Set();
    let siteLists = 0;

    function displayName(entry, language) {
      const search = root.DiveAtlasAreaSearch;
      // Translations are filed under the recorded region name, which the index key keeps; the
      // name shown (entry.n) has no repeated country.
      const recorded = entry.key.slice(entry.key.indexOf('|') + 1);
      return shortName((search?.placeTranslation && search.placeTranslation(recorded, entry.country, language)) || entry.n);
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
    // "+N" is set with tabular figures: every digit is as wide as the widest one.
    const moreWidth = text => [...text].reduce((sum, ch) => sum + (/\d/.test(ch)
      ? Math.max(...'0123456789'.split('').map(digit => measure(digit, MORE_FONT))) : measure(ch, MORE_FONT)), 0);
    // Phones: a coarse pointer or a narrow map. Their names are a point smaller.
    let nameSize = NAME_SIZE;
    const isCompact = () => map.getSize().x < COMPACT_WIDTH || Boolean(root.matchMedia?.('(pointer: coarse)').matches);
    // Rounded to the nearest half pixel, so the collision box is within a quarter pixel of the rendered text.
    const textWidth = (item, more) => Math.round(2 * (measure(item.name, `${NAME_WEIGHT} ${nameSize}px`, nameSize * NAME_TRACKING)
      + (more ? MORE_GAP + moreWidth(moreText(more)) : 0))) / 2;

    // ----- Obstacles: everything a label's dot and text must keep clear of -----
    const relativeBox = (rect, origin, pad, kind) => ({ left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top, pad, kind });
    function markerObstacles(origin) {
      const boxes = [];
      for (const name of obstaclePanes) {
        const markerPane = map.getPane(name);
        if (!markerPane) continue;
        for (const element of markerPane.querySelectorAll('.leaflet-marker-icon, .leaflet-interactive')) {
          const rect = element.getBoundingClientRect();
          if (!rect.width && !rect.height) continue;
          boxes.push({ ...relativeBox(rect, origin, MARKER_GAP, 'marker'), icon: element.classList.contains('leaflet-marker-icon') });
        }
      }
      return boxes;
    }
    // Floating page chrome, measured afresh each time: it changes with the screen size and open panels.
    function chromeObstacles(origin, selectors = CHROME_SELECTORS) {
      const boxes = [];
      for (const selector of selectors) {
        for (const element of document.querySelectorAll(selector)) {
          const rect = element.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) continue;
          boxes.push(relativeBox(rect, origin, CHROME_GAP, 'chrome'));
        }
      }
      return boxes;
    }
    // The basemap's own place names. The basemap is a MapLibre map behind the Leaflet layer
    // (basemap() returns it). It does not expose the boxes of its rendered text, so each
    // rendered point label that queryRenderedFeatures reports (MapLibre returns only symbols
    // that survived its own collision pass) is boxed from its text size: the layer's
    // text-size at this zoom, ~0.55em per character (0.68em for upper case), wrapped at the
    // layer's text-max-width. Anything unreadable leaves the box out; a basemap that is not
    // ready or throws gives no boxes.
    const textLayerCache = new WeakMap();
    const boundBasemaps = new WeakSet();
    let resyncTimer = null;
    function textLayers(gl) {
      if (textLayerCache.has(gl)) return textLayerCache.get(gl);
      const layers = (gl.getStyle?.().layers || []).filter(layer => layer.type === 'symbol' && layer.layout && layer.layout['text-field']);
      if (layers.length) textLayerCache.set(gl, layers);
      return layers;
    }
    function basemapObstacles(origin) {
      let gl;
      try { gl = basemap?.(); } catch (error) { return []; }
      if (!gl || typeof gl.queryRenderedFeatures !== 'function') return [];
      if (!boundBasemaps.has(gl) && typeof gl.on === 'function') {
        boundBasemaps.add(gl);
        // The basemap draws its text after its tiles arrive: place the labels again then.
        gl.on('idle', () => { clearTimeout(resyncTimer); resyncTimer = setTimeout(sync, 250); });
      }
      try {
        if (gl.isStyleLoaded && !gl.isStyleLoaded()) return [];
        const layers = textLayers(gl);
        if (!layers.length) return [];
        const byId = new Map(layers.map(layer => [layer.id, layer]));
        const zoom = gl.getZoom();
        const boxes = [];
        const seen = new Set();
        for (const feature of gl.queryRenderedFeatures({ layers: [...byId.keys()] })) {
          if (feature.geometry?.type !== 'Point') continue;
          const props = feature.properties || {};
          const text = props['name:latin'] || props.name_en || props.name;
          if (!text) continue;
          const [lng, lat] = feature.geometry.coordinates;
          const point = map.latLngToContainerPoint([lat, lng]);
          const key = `${text}|${Math.round(point.x)}|${Math.round(point.y)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const box = basemapTextBox(byId.get(feature.layer.id) || feature.layer, String(text), point, zoom);
          if (box) boxes.push({ ...box, pad: BASEMAP_GAP, kind: 'basemap', text: String(text) });
        }
        return boxes;
      } catch (error) {
        return [];
      }
    }
    function basemapTextBox(layer, text, point, zoom) {
      const layout = layer.layout || {};
      const size = styleNumber(layout['text-size'], zoom, 13);
      const maxWidth = styleNumber(layout['text-max-width'], zoom, 10);
      const upper = layout['text-transform'] === 'uppercase';
      const full = [...text].length * size * (upper ? 0.68 : 0.55);
      const width = Math.min(full, maxWidth * size);
      const height = Math.ceil(full / (maxWidth * size) || 1) * size * 1.2;
      const offset = Array.isArray(layout['text-offset']) && layout['text-offset'].every(n => typeof n === 'number') ? layout['text-offset'] : [0, 0];
      let cx = point.x + offset[0] * size;
      let cy = point.y + offset[1] * size;
      const anchor = typeof layout['text-anchor'] === 'string' ? layout['text-anchor'] : 'center';
      if (anchor.includes('left')) cx += width / 2;
      else if (anchor.includes('right')) cx -= width / 2;
      if (anchor.startsWith('top')) cy += height / 2;
      else if (anchor.startsWith('bottom')) cy -= height / 2;
      return { left: cx - width / 2, top: cy - height / 2, right: cx + width / 2, bottom: cy + height / 2 };
    }
    // A number, or the value at the zoom of a zoom interpolate/step expression or legacy stops.
    function styleNumber(value, zoom, fallback) {
      if (typeof value === 'number') return value;
      const stops = Array.isArray(value?.stops) ? value.stops
        : Array.isArray(value) && value[0] === 'interpolate' ? value.slice(3).reduce((out, item, index, all) => (index % 2 ? out : [...out, [item, all[index + 1]]]), [])
          : Array.isArray(value) && value[0] === 'step' ? [[-Infinity, value[2]], ...value.slice(3).reduce((out, item, index, all) => (index % 2 ? out : [...out, [item, all[index + 1]]]), [])]
            : null;
      if (!stops?.length || !stops.every(([z, v]) => typeof z === 'number' && typeof v === 'number')) return fallback;
      if (Array.isArray(value) && value[0] === 'step') {
        let result = stops[0][1];
        for (const [z, v] of stops) if (zoom >= z) result = v;
        return result;
      }
      if (zoom <= stops[0][0]) return stops[0][1];
      for (let i = 1; i < stops.length; i += 1) {
        if (zoom <= stops[i][0]) {
          const [z0, v0] = stops[i - 1];
          const [z1, v1] = stops[i];
          return v0 + (v1 - v0) * (zoom - z0) / (z1 - z0);
        }
      }
      return stops[stops.length - 1][1];
    }
    // The basemap's symbols settle over a few hundred milliseconds after a move, and
    // not always before its 'idle': while its boxes keep changing, look again soon.
    let basemapHash = '';
    let basemapLooks = 0;
    function obstacles() {
      const origin = map.getContainer().getBoundingClientRect();
      const basemapBoxes = basemapObstacles(origin);
      const hash = basemapBoxes.map(box => `${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.right)}`).join(';');
      if (hash !== basemapHash && basemapLooks < 8) {
        basemapLooks += 1;
        clearTimeout(resyncTimer);
        resyncTimer = setTimeout(sync, 500);
      } else if (hash === basemapHash) {
        basemapLooks = 0;
      }
      basemapHash = hash;
      return [...markerObstacles(origin), ...chromeObstacles(origin), ...basemapBoxes];
    }
    // The icon is a point at the destination: the dot sits on it and never moves; the
    // text is placed beside it by CSS from the side class. The text's link has a
    // transparent hit area of at least 24px, the dot a round one.
    function labelIcon(item, group, side) {
      const esc = destinations.escapeHtml;
      const more = group.length ? `<span class="destination-map-label__more" aria-hidden="true">${esc(moreText(group.length))}</span>` : '';
      // No data-ui-action: a plain click only opens the popup, so it is not a visit to the guide.
      const link = `href="/regions/${esc(item.entry.p)}/" data-destination="${esc(item.entry.p)}"`;
      // Under a marker or cluster the name stands against that marker's edge instead of a dot's.
      const anchor = item.anchor;
      const dot = anchor ? '' : `<a class="destination-map-label__dot" ${link} tabindex="-1" aria-hidden="true"></a>`;
      const reach = anchor ? ` style="--dl-reach:${(anchor.right - anchor.left) / 2 + ANCHOR_GAP}px;--dl-stack:${(anchor.bottom - anchor.top) / 2 + ANCHOR_GAP}px"` : '';
      return L.divIcon({
        className: `destination-map-label destination-map-label--${side}${anchor ? ' destination-map-label--anchored' : ''}${nameSize < NAME_SIZE ? ' destination-map-label--compact' : ''}`,
        html: `${dot}<a class="destination-map-label__text" ${link} aria-haspopup="dialog"${reach}>`
          + `<span class="destination-map-label__name">${esc(item.name)}</span>${more}</a>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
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
    // The destination's own popup, in the dive-site popup's structure and classes: the
    // guide page's photo, the name, the month's rating, three of its sites, its species
    // and the credits. Photo, sites and scores come from the destination's own small file
    // (js/destination-popups.js); if that cannot be read, the popup is the name and best
    // months alone. Opened from a list, it has the way back above the name.
    const data = () => root.DiveAtlasDestinationPopups;
    const dataOf = entry => (data() ? data().peek(entry.p) : null);
    function detailMarkup(item, listTitle = '') {
      const language = lang();
      const copy = destinations.text(language);
      const esc = destinations.escapeHtml;
      const entry = item.entry;
      const href = `/regions/${esc(entry.p)}/`;
      const meta = [countryName(entry, language), count(copy.count, entry.s, language)].filter(Boolean).join(' · ');
      const header = root.DiveAtlasPopupHeader;
      const own = dataOf(entry);
      const back = listTitle
        ? `<button type="button" class="destination-popup-back" aria-label="${esc(copy.back.replace('{title}', listTitle))}">`
          + `<i class="dive-popup-chevron" aria-hidden="true"></i>${esc(listTitle)}</button>`
        : '';
      // The name's link covers the head; "Details" says so at the end of the meta line.
      const title = `<div class="bio-popup-title"><a class="dive-popup-detail-link dive-popup-title-link" href="${href}" data-ui-action="destination_from_label">${esc(item.name)}</a></div>`
        + `<div class="dive-popup-location dive-popup-location--more"><span>${esc(meta)}</span>`
        + `<span class="dive-popup-more" aria-hidden="true">${header.moreMarkup(header.moreText(language).details)}</span></div>`;
      const species = entry.sp?.length ? `<div class="dive-popup-species" hidden></div>` : '';
      if (own === null) {
        const best = entry.m ? destinations.bestLine(entry, { lang: language, short: header.bestText(destinations.monthRanges(entry.m, language), language) }) : '';
        return `<div class="bio-popup destination-popup">${back}<div class="dive-popup-head">${title}${best}</div>${species}</div>`;
      }
      // A species row below makes the photo lower, so the popup stays within a short window.
      const photo = `<div class="dive-popup-photo-frame is-landscape${entry.sp?.length ? ' destination-popup-photo--wide' : ''}">`
        + (own?.hero ? `<img class="dive-popup-photo" src="${esc(own.hero.src)}" alt="${esc(own.hero.alt)}" width="640" height="360" decoding="async">` : '')
        + `</div>`;
      return `<div class="bio-popup destination-popup destination-popup--full"${own ? '' : ' aria-busy="true"'}>`
        + `<div class="dive-popup-head">${photo}<div class="dive-popup-body">${back}${title}</div></div>`
        + `<div class="dive-popup-body dive-popup-rest">${ratingMarkup(entry, own)}${sitesMarkup(own)}${species}`
        + `<div class="dive-popup-footer"><details class="bio-popup-source dive-popup-source--compact dive-popup-sources">`
        + `<summary>${esc(sourceLabel())}</summary><div class="dive-popup-sources__tooltip">${creditsMarkup(own)}</div></details></div>`
        + `</div></div>`;
    }
    // The dive-site popup's rating block, but nothing to open: no score yet while the file
    // is on its way, and no block for a destination without enough rated sites.
    function ratingMarkup(entry, own) {
      const months = root.DiveAtlasSiteMonths;
      if (!months || (own && !own.scores)) return '';
      const language = lang();
      const esc = destinations.escapeHtml;
      const header = root.DiveAtlasPopupHeader;
      const month = rating.month();
      const scores = own?.scores;
      const score = scores?.[month - 1];
      const level = score == null ? '' : score >= own.thresholds.excellent ? 'Excellent'
        : score >= own.thresholds.good ? 'Good' : score >= own.thresholds.fair ? 'Fair' : 'Challenging';
      const words = scores ? header.ratingText(rating.levelText(level), month, language) : rating.loadingText();
      const best = scores ? months.bestMonths(scores) : 0;
      const shades = scores && months.shades(scores);
      const initials = months.initials(language);
      const cells = initials.map((initial, index) => `<span class="season-month season-month--${shades?.[index] || 'none'} dive-popup-month"${index + 1 === month ? ' data-current' : ''}>`
        + `<span class="season-month__name">${esc(initial)}</span></span>`).join('');
      return `<div class="dive-popup-rating" data-status="${scores ? 'ready' : 'loading'}">`
        + `<span class="dive-popup-rating__label" aria-label="${esc(rating.name)}"></span>`
        + `<span class="dive-popup-rating__line"><span class="dive-popup-rating__score"${scores ? '' : ' hidden'}>${scores ? esc(score) : ''}</span>`
        + `<span class="dive-popup-rating__words"><span class="dive-popup-rating__first"><span class="dive-popup-rating__value" data-status="${scores ? 'ready' : 'loading'}">${esc(words)}</span></span>`
        + `<span class="dive-popup-rating__conditions">${best ? esc(header.bestText(destinations.monthRanges(best, language), language)) : ''}</span></span></span>`
        + `<span class="season-months dive-popup-months" aria-hidden="true">${cells}</span></div>`;
    }
    // The guide page's three sites as the species row's cards; a click opens the site on the map.
    function sitesMarkup(own) {
      const esc = destinations.escapeHtml;
      if (own && !own.sites.length) return '';
      const cards = (own ? own.sites : [null, null, null]).map(site => site
        ? `<li><a class="dive-popup-species__link" href="/dive-sites/${esc(site.slug)}/" data-site-id="${esc(site.id)}" data-ui-action="site_from_destination">`
          + `<span class="dive-popup-species__photo"><img src="${esc(site.src)}" alt="" decoding="async"></span>`
          + `<span class="dive-popup-species__text"><span class="dive-popup-species__name">${esc(site.name)}</span></span></a></li>`
        : '<li><span class="dive-popup-species__photo"></span><span class="dive-popup-species__name">&nbsp;</span></li>').join('');
      const label = `destination-popup-sites-${++siteLists}`;
      return `<div class="dive-popup-species destination-popup-sites"><div class="dive-popup-species__heading" id="${label}">${esc(sitesLabel())}</div>`
        + `<ul class="dive-popup-species__list" aria-labelledby="${label}">${cards}</ul></div>`;
    }
    // Every photo shown is credited; species add their own lines (js/popup-species.js).
    function creditsMarkup(own) {
      if (!own) return '';
      const esc = destinations.escapeHtml;
      const part = ([text, url]) => url
        ? `<a class="bio-popup-source-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`
        : esc(text);
      const hero = own.hero ? `<div class="dive-popup-photo-attribution">${esc(photoLabel())}: ${own.hero.credit.map(part).join(' · ')}</div>` : '';
      return hero + own.sites.map(site => `<div>${esc(site.name)}: ${[[site.credit], ...(site.links || [])].map(part).join(' · ')}</div>`).join('');
    }
    const rowsOf = preview => (preview.item ? [preview.item, ...preview.group] : []);
    const listTitle = preview => count(destinations.text(lang()).places, rowsOf(preview).length, lang());
    // A label that gathers others: its own destination first, then the gathered ones.
    // A country they all share stands once, beside the title.
    function listMarkup(preview) {
      const language = lang();
      const copy = destinations.text(language);
      const esc = destinations.escapeHtml;
      const header = root.DiveAtlasPopupHeader;
      const rows = rowsOf(preview);
      const countries = rows.map(row => countryName(row.entry, language));
      const shared = countries.every(country => country === countries[0]) ? countries[0] : '';
      const items = rows.map((row, index) => {
        const meta = [shared ? '' : countries[index], count(copy.count, row.entry.s, language),
          row.entry.m ? header.bestText(destinations.monthRanges(row.entry.m, language), language) : ''].filter(Boolean).join(' · ');
        return `<li class="destination-popup-row" data-destination-key="${esc(row.id)}">`
          + `<a class="destination-popup-row__link" href="/regions/${esc(row.entry.p)}/" aria-haspopup="dialog">`
          + `<span class="destination-popup-row__text"><span class="destination-popup-row__name">${esc(row.name)}</span>`
          + `<span class="destination-popup-row__meta">${esc(meta)}</span></span>`
          + `<i class="dive-popup-chevron" aria-hidden="true"></i></a></li>`;
      }).join('');
      return `<div class="bio-popup destination-popup destination-popup--list">`
        + `<div class="bio-popup-title">${esc(listTitle(preview))}`
        + (shared ? `<span class="destination-popup-country"> · ${esc(shared)}</span>` : '') + `</div>`
        + `<ul class="destination-popup-list">${items}</ul></div>`;
    }
    const openedRow = preview => rowsOf(preview).find(row => row.id === preview.opened);
    function popupContent(preview) {
      if (!preview.group.length) return detailMarkup(preview.item);
      const row = openedRow(preview);
      return row ? detailMarkup(row, listTitle(preview)) : listMarkup(preview);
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
        active = null;
        refreshOutline();
      }, 0));
      popup.on('add', bindPopupElement);
      return popup;
    }
    function bindPopupElement() {
      const element = popup?.getElement();
      if (!element || element._diveAtlasDestinationBound) return;
      element._diveAtlasDestinationBound = true;
      // Pointing at or focusing a list row outlines that destination; leaving it, the label's own.
      const rowOf = target => target instanceof root.Element ? target.closest('.destination-popup-row') : null;
      element.addEventListener('pointerover', event => {
        if (event.pointerType !== 'touch') selectRow(rowOf(event.target)?.dataset.destinationKey || focusedRow());
      });
      element.addEventListener('pointerleave', () => selectRow(focusedRow()));
      // A row pointed at or focused is likely next: have its file ready.
      const prefetch = event => {
        const row = rowOf(event.target) && rowsOf(active || {}).find(other => other?.id === rowOf(event.target).dataset.destinationKey);
        if (row) data()?.load(row.entry.p);
      };
      element.addEventListener('pointerover', prefetch);
      element.addEventListener('focusin', prefetch);
      element.addEventListener('focusin', event => {
        if (event.target.matches?.(':focus-visible')) selectRow(rowOf(event.target)?.dataset.destinationKey);
      });
      element.addEventListener('focusout', event => { if (rowOf(event.target)) selectRow(); });
      element.addEventListener('click', event => {
        const target = event.target instanceof root.Element ? event.target : null;
        const link = target?.closest('.destination-popup-row__link');
        const back = target?.closest('.destination-popup-back');
        const site = target?.closest('.destination-popup-sites a');
        // A plain click on a site opens it on the map; a modified one is the browser's.
        if (site && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
          event.preventDefault();
          event.stopPropagation();
          const id = site.dataset.siteId;
          hidePreview();
          if (!openSite(id)) root.location.assign(site.href);
          return;
        }
        if (!link && !back) return;
        // A modified click is the browser's: the guide in a new tab or window.
        if (link && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) { trackGuide(); return; }
        event.preventDefault();
        event.stopPropagation();
        if (link) openRow(link.closest('.destination-popup-row').dataset.destinationKey);
        else closeRow();
      });
      element.addEventListener('auxclick', event => {
        if (event.button === 1 && event.target.closest?.('.destination-popup-row__link')) trackGuide();
      });
    }
    function focusedRow() {
      const row = root.document.activeElement?.closest?.('.destination-popup-row');
      return row?.querySelector(':focus-visible') ? row.dataset.destinationKey : undefined;
    }
    function trackPreview(id, touch) {
      if (previewed.has(id)) return;
      previewed.add(id);
      root.DiveAtlasAnalytics?.track('ui_action', { kind: 'destination_label_preview', surface: touch ? 'touch' : 'click' });
    }
    // The same popup at the same point, showing one of the list's destinations or the list again.
    function redraw() {
      setContent(popup, active);
      pointed = focused = null;
      active.selected = active.key;
      refreshOutline();
      mountSpecies(active);
      brand();
      settle();
    }
    function openRow(key) {
      if (!active) return;
      active.scroll = popup.getElement()?.querySelector('.destination-popup-list')?.scrollTop || 0;
      active.opened = key;
      redraw();
      popup.getElement()?.querySelector('.destination-popup .dive-popup-title-link')?.focus({ preventScroll: true });
      trackPreview(key, active.touch);
      fetchData(active);
    }
    function closeRow() {
      if (!active) return;
      const left = active.opened;
      active.opened = null;
      redraw();
      const element = popup.getElement();
      const list = element?.querySelector('.destination-popup-list');
      if (list) list.scrollTop = active.scroll;
      [...(element?.querySelectorAll('.destination-popup-row') || [])].find(row => row.dataset.destinationKey === left)
        ?.querySelector('a').focus({ preventScroll: true });
    }
    // No zoom, and no more map movement than keeps the whole card in view.
    function keepInView() {
      const element = popup?.getElement();
      if (!element || !active || element.classList.contains('diveatlas-mobile-sheet')) return;
      const over = map.getContainer().getBoundingClientRect().top + CHROME_GAP - element.getBoundingClientRect().top;
      if (over > 0) map.panBy([0, -Math.ceil(over)]);
    }
    // Managed placement may still pan the map: place the card against the chrome now and again shortly.
    function settle() {
      root.requestAnimationFrame?.(clearChrome);
      setTimeout(() => { keepInView(); clearChrome(); }, 450);
    }
    // Desktop: the card keeps CHROME_GAP clear of the floating chrome (header, layers panel,
    // legend, controls). It is moved the shortest way, horizontally or vertically, to a place
    // that is clear and inside the map; the popup's own position is left alone (CSS translate).
    function clearChrome() {
      const element = popup?.getElement();
      if (!element || !active || element.classList.contains('diveatlas-mobile-sheet')) return;
      // On top of the shift that already keeps a tall card inside the map.
      const x = popup._diveAtlasHorizontalShiftX || 0, y = popup._diveAtlasVerticalShiftY || 0;
      element.style.translate = x || y ? `${x}px ${y}px` : '';
      const origin = map.getContainer().getBoundingClientRect();
      const box = relativeBox(element.getBoundingClientRect(), origin, 0, 'card');
      // The welcome card's buttons stay reachable too.
      const chrome = chromeObstacles(origin, [...CHROME_SELECTORS, '#mapWelcome:not([hidden])']);
      if (!chrome.some(other => overlaps(box, other, CHROME_GAP))) return;
      const size = map.getSize();
      const dxs = [0];
      const dys = [0];
      for (const other of chrome) {
        dxs.push(other.right + CHROME_GAP - box.left, other.left - CHROME_GAP - box.right);
        dys.push(other.bottom + CHROME_GAP - box.top, other.top - CHROME_GAP - box.bottom);
      }
      let best = null;
      for (const dx of dxs) for (const dy of dys) {
        const moved = { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
        if (moved.left < 4 || moved.top < 4 || moved.right > size.x - 4 || moved.bottom > size.y - 4) continue;
        if (chrome.some(other => overlaps(moved, other, CHROME_GAP))) continue;
        const cost = Math.abs(dx) + Math.abs(dy) * 1.2;
        if (!best || cost < best.cost) best = { dx, dy, cost };
      }
      if (best && (best.dx || best.dy)) element.style.translate = `${x + best.dx}px ${y + best.dy}px`;
    }
    // Which row's destination is outlined; without one, the label's own.
    function selectRow(key) {
      if (!active || !active.group.length || active.opened) return;
      const selected = rowsOf(active).some(candidate => candidate.id === key) ? key : active.key;
      if (selected === active.selected) return;
      active.selected = selected;
      pointed = focused = null;
      refreshOutline();
    }
    function markActive() {
      const keys = [active?.key, pointed?.id, focused?.id];
      for (const icon of pane.querySelectorAll('.destination-map-label')) {
        icon.classList.toggle('is-active', keys.includes(icon.dataset.destinationKey));
      }
    }
    function refreshOutline() {
      const item = pointed || focused || linked || (active && (openedRow(active) || rowsOf(active).find(row => row.id === active.selected)));
      if (item) drawOutline(item);
      else clearOutline();
      markActive();
    }
    // A dive-site popup's destination link outlines that destination while pointed at or focused.
    function showArea(entry, lng) {
      const shift = 360 * Math.round((lng - entry.x) / 360);
      linked = { entry, lat: entry.y, lng: entry.x + shift };
      refreshOutline();
    }
    function hideArea() {
      if (!linked) return;
      linked = null;
      refreshOutline();
    }
    function showPopup(item, group, touch) {
      // The same label again leaves its popup as it is, as a dive-site marker does.
      if (active?.key === item.id && popup && map.hasLayer(popup)) return;
      const preview = { key: item.id, item, group, touch, selected: item.id, opened: null, scroll: 0, language: lang() };
      const target = ensurePopup();
      setContent(target, preview);
      const latlng = L.latLng(item.lat, item.lng);
      if (openPopup) openPopup(`destination:${item.id}`, target, latlng);
      else target.setLatLng(latlng).openOn(map);
      // Opening closes any other popup or sheet (its remove handler clears the old preview first).
      active = preview;
      pointed = focused = null;
      refreshOutline();
      bindPopupElement();
      mountSpecies(preview);
      brand();
      settle();
      trackPreview(item.id, touch);
      fetchData(preview);
    }
    const shownRow = preview => (preview.group.length ? openedRow(preview) : preview.item);
    // A popup with a photo is laid out as a dive site's with one.
    function setContent(target, preview) {
      const row = shownRow(preview);
      const framed = Boolean(row) && dataOf(row.entry) !== null;
      target.options.className = `dive-site-popup destination-popup-container${framed ? ' dive-site-popup--with-photo' : ''}`;
      target.getElement()?.classList.toggle('dive-site-popup--with-photo', framed);
      target.setContent(popupContent(preview));
    }
    function brand() {
      const label = popup?.getElement()?.querySelector('.dive-popup-rating__label');
      if (label && !label.firstElementChild) rating.brand(label);
    }
    // Draws again once the shown destination's file has arrived, keeping the keyboard's place.
    function fetchData(preview) {
      const row = shownRow(preview);
      if (!row || !data() || data().peek(row.entry.p) !== undefined) return;
      data().load(row.entry.p).then(() => {
        if (active !== preview || shownRow(active) !== row) return;
        const focused = root.document.activeElement;
        const again = popup.getElement()?.contains(focused)
          && ['.destination-popup-back', '.dive-popup-title-link'].find(selector => focused.matches(selector));
        redraw();
        if (again) popup.getElement()?.querySelector(again)?.focus({ preventScroll: true });
      });
    }
    // The rating follows the map's month.
    function refresh() {
      const row = active && shownRow(active);
      const block = popup?.getElement()?.querySelector('.destination-popup .dive-popup-rating');
      const own = row && dataOf(row.entry);
      if (!block || !own) return;
      block.outerHTML = ratingMarkup(row.entry, own);
      brand();
    }
    // The destination's species as the same photo block a dive site has, without a month line.
    function mountSpecies(preview) {
      const species = root.DiveAtlasPopupSpecies;
      const row = shownRow(preview);
      const slugs = row?.entry.sp;
      if (!species) return;
      if (!slugs?.length) { popup._diveAtlasSpecies = null; return; }
      const language = lang();
      species.mount(popup, {
        key: `${row.id}|${language}`,
        peek: () => species.peekSlugs(slugs),
        load: () => species.loadSlugs(slugs),
        lang: language,
        month: new Date().getMonth() + 1,
        action: 'species_from_label',
        sourceLabel: sourceLabel()
      });
    }
    function hidePreview() {
      if (popup && map.hasLayer(popup)) map.closePopup(popup);
      active = null;
      refreshOutline();
    }

    // The dot and the text are both links to the guide and behave alike.
    function wire(element, item, group) {
      const main = element?.querySelector('.destination-map-label__text');
      if (!main) return;
      element.dataset.destinationKey = item.id;
      for (const link of element.querySelectorAll('a')) bindLink(link, link === main, item, group);
    }
    // Opening the guide straight from a label (a modified or middle click) is counted here.
    const trackGuide = () => root.DiveAtlasAnalytics?.track('ui_action', { kind: 'destination_from_label' });
    function bindLink(link, isMain, item, group) {
      let down = null;
      let pointerType = 'mouse';
      link.addEventListener('pointerdown', event => {
        down = [event.clientX, event.clientY];
        pointerType = event.pointerType || 'mouse';
      });
      // The map would treat the click as its own (placing a location pin), and a
      // drag that starts on a label must pan the map without opening anything.
      link.addEventListener('click', event => {
        event.stopPropagation();
        const dragged = down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6;
        const touch = pointerType === 'touch';
        down = null;
        pointerType = 'mouse';
        // A modified click is the browser's: a new tab or window.
        if (!dragged && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
          trackGuide();
          return;
        }
        event.preventDefault();
        if (!dragged) showPopup(item, group, touch);
      });
      link.addEventListener('auxclick', event => { if (event.button === 1) trackGuide(); });
      link.addEventListener('dblclick', event => event.stopPropagation());
      link.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        pointed = item;
        refreshOutline();
      });
      link.addEventListener('pointerleave', event => {
        if (event.pointerType === 'touch' || pointed !== item) return;
        pointed = null;
        refreshOutline();
      });
      if (!isMain) return;
      link.addEventListener('focus', () => {
        if (!link.matches(':focus-visible')) return;
        focused = item;
        refreshOutline();
      });
      link.addEventListener('blur', () => {
        if (focused !== item) return;
        focused = null;
        refreshOutline();
      });
    }

    // Labels go (and come back) with the zoom; the open popup and its outline stay.
    function clearLabels() {
      layer.clearLayers();
      shown = '';
      pointed = focused = null;
      refreshOutline();
    }
    function hide() {
      clearLabels();
      hidePreview();
    }
    function sync() {
      clearTimeout(settleTimer);
      if (!visible()) {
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
      // An open popup follows the page language.
      if (active && active.language !== language) {
        active.language = language;
        for (const row of rowsOf(active)) row.name = displayName(row.entry, language);
        setContent(popup, active);
        brand();
      }
      fontFamily = root.getComputedStyle(map.getContainer()).fontFamily || 'sans-serif';
      const compact = isCompact();
      nameSize = compact ? NAME_SIZE_COMPACT : NAME_SIZE;
      const blockers = obstacles();
      const markers = blockers.filter(box => box.icon);
      const items = [];
      for (const entry of entries) {
        // Use the world copy nearest the view centre.
        const lng = entry.x + 360 * Math.round((centerLng - entry.x) / 360);
        if (!bounds.contains([entry.y, lng])) continue;
        const point = map.latLngToContainerPoint([entry.y, lng]);
        const name = displayName(entry, language);
        const item = { id: entry.key, entry, name, lat: entry.y, lng, x: point.x, y: point.y, h: nameSize, rank: active?.key === entry.key ? 1e9 : entry.s };
        item.w = textWidth(item, 0);
        // A destination whose centre lies under a visible marker or cluster is represented by it.
        let nearest = Infinity;
        for (const box of markers) {
          if (point.x < box.left - ANCHOR_SLACK || point.x > box.right + ANCHOR_SLACK || point.y < box.top - ANCHOR_SLACK || point.y > box.bottom + ANCHOR_SLACK) continue;
          const d = Math.hypot(point.x - (box.left + box.right) / 2, point.y - (box.top + box.bottom) / 2);
          if (d < nearest) { nearest = d; item.anchor = box; }
        }
        items.push(item);
      }
      const placed = layoutLabels(items, {
        width: size.x, height: size.y, obstacles: blockers,
        maxLabels: compact ? MAX_LABELS_COMPACT : MAX_LABELS,
        widthFor: (item, more) => textWidth(item, more)
      });
      // Panning keeps each label beside its destination: redraw only when the set changes.
      const signature = `${language}|${nameSize}|${placed.map(({ item, group, side }) => `${item.id}:${item.lng}:${side}:${item.anchor ? `${Math.round((item.anchor.left + item.anchor.right) / 2 - item.x)},${Math.round((item.anchor.top + item.anchor.bottom) / 2 - item.y)},${Math.round(item.anchor.right - item.anchor.left)}` : ''}:${group.map(other => other.id).join('+')}`).join(',')}`;
      if (signature === shown) return;
      layer.clearLayers();
      shown = signature;
      // A removed label sends no pointerleave or blur.
      pointed = focused = null;
      for (const { item, group, side } of placed) {
        // The icon's origin is the destination's point, or the centre of the marker it is anchored to.
        const origin = item.anchor ? map.containerPointToLatLng([(item.anchor.left + item.anchor.right) / 2, (item.anchor.top + item.anchor.bottom) / 2]) : [item.lat, item.lng];
        const marker = L.marker(origin, { pane: PANE, icon: labelIcon(item, group, side), interactive: false, keyboard: false });
        marker.addTo(layer);
        wire(marker.getElement(), item, group);
      }
      // A destination's popup stays open when the layout changes under it (a sheet
      // centring its point moves the map and can drop its label): the popup and outline are its own.
      refreshOutline();
    }

    // Labels are placed around the markers of one zoom level: hide them while
    // zooming and place them again once the markers have settled.
    map.on('zoomstart', () => {
      clearTimeout(settleTimer);
      clearLabels();
    });
    map.on('zoomend', () => {
      // Whether an area is large enough to outline depends on the zoom.
      refreshOutline();
      clearTimeout(settleTimer);
      settleTimer = setTimeout(sync, 480);
    });
    // Tapping the map dismisses the popup (another popup closes it by itself). Dragging
    // and zooming leave it to the map's rules for every popup.
    map.on('click', () => { if (active) hidePreview(); });
    map.on('moveend', () => { if (active) clearChrome(); });
    // On touch, a tap on open map only dismisses the sheet: it does not also drop a
    // location pin. Taps on markers, popups and controls go through as usual.
    map.getContainer().addEventListener('click', event => {
      if (!active?.touch) return;
      const target = event.target instanceof root.Element ? event.target : null;
      if (target?.closest('.leaflet-marker-icon, .leaflet-interactive, .leaflet-popup, .leaflet-control-container, .destination-map-label')) return;
      event.stopPropagation();
      hidePreview();
    }, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && active) hidePreview(); });

    return { sync, hide, hidePreview, obstacles, showArea, hideArea, refresh };
  }

  const api = { attach, placeLabels, attachUnplaced, layoutLabels, decodeHull, smooth, kmBetween, shortName, titleCase,
    ATTACH_KM, ANCHOR_GAP, DOT_BOX, LABEL_GAP, MARKER_GAP, CHROME_GAP, BASEMAP_GAP, MAX_LABELS, MAX_LABELS_COMPACT, textRect, labelBox, SIDES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationLabels = api;
})(typeof window === 'object' ? window : globalThis);
