// Destination name labels on the main map. Between zoom 5 and 10, while dive
// sites are shown, the names of nearby destinations link to their guide pages
// (/regions/<p>/). js/map-app.js imports this file, and it fetches the
// destination index, only once the map first reaches zoom 5.
(function (root) {
  'use strict';
  const MIN_ZOOM = 5;
  // From zoom 10 single sites take over and the labels are hidden.
  const MAX_ZOOM = 10;
  const LABEL_HEIGHT = 24;
  // Pin glyph, its gap, the side padding and the pill border around the name.
  const LABEL_CHROME = 12 + 4 + 16 + 2;
  const PANE = 'destinationLabelPane';

  const visibleAtZoom = zoom => zoom >= MIN_ZOOM && zoom < MAX_ZOOM;
  const overlaps = (a, b, gap) =>
    a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

  // Places beside the destination centre to try, nearest first: under it, over
  // it, right, left, then the same a little further out, clear of a cluster bubble.
  function spots(item) {
    const { x, y, w, h } = item;
    const out = [];
    for (const d of [6, 22]) {
      out.push(
        { left: x - w / 2, top: y + d },
        { left: x - w / 2, top: y - d - h },
        { left: x + d + 2, top: y - h / 2 },
        { left: x - d - 2 - w, top: y - h / 2 }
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
        placed.push({ item, box });
        break;
      }
    }
    return placed.map(({ item, box }) => ({ id: item.id, item, left: box.left, top: box.top }));
  }

  function attach({ map, L, visible, lang, obstaclePanes = [] }) {
    const destinations = root.DiveAtlasDestinations;
    const pane = map.getPane(PANE) || map.createPane(PANE);
    // Under every point-marker pane (610+), so markers stay on top and keep their taps.
    pane.style.zIndex = '605';
    const layer = L.layerGroup().addTo(map);
    const context = root.document.createElement('canvas').getContext('2d');
    let entries = null;
    let loading = false;
    let shown = '';
    let settleTimer = null;

    function displayName(entry, language) {
      const search = root.DiveAtlasAreaSearch;
      return shortName((search?.placeDisplayName && search.placeDisplayName(entry.n, entry.country, language)) || entry.n);
    }
    const measure = text => context ? context.measureText(text).width : text.length * 6.5;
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
    function labelIcon(item, left, top) {
      const copy = destinations.text(lang());
      const name = destinations.escapeHtml(item.name);
      const label = destinations.escapeHtml(copy.open.replace('{name}', item.name));
      return L.divIcon({
        className: 'destination-map-label',
        html: `<a href="/regions/${destinations.escapeHtml(item.entry.p)}/" data-ui-action="destination_from_label" data-destination="${destinations.escapeHtml(item.entry.p)}" aria-label="${label}" title="${label}">${destinations.pin}<span>${name}</span></a>`,
        iconSize: [item.w, item.h],
        iconAnchor: [item.x - left, item.y - top]
      });
    }
    function wire(element) {
      const link = element?.querySelector('a');
      if (!link) return;
      let down = null;
      link.addEventListener('pointerdown', event => { down = [event.clientX, event.clientY]; });
      // The map would treat the click as its own (placing a location pin), and a
      // drag that starts on a label must pan the map without opening the guide.
      link.addEventListener('click', event => {
        event.stopPropagation();
        if (down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6) event.preventDefault();
        down = null;
      });
      link.addEventListener('dblclick', event => event.stopPropagation());
    }

    function hide() {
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
      if (context) context.font = `600 12px ${root.getComputedStyle(map.getContainer()).fontFamily || 'sans-serif'}`;
      const items = [];
      for (const entry of entries) {
        // Use the world copy nearest the view centre.
        const lng = entry.x + 360 * Math.round((centerLng - entry.x) / 360);
        if (!bounds.contains([entry.y, lng])) continue;
        const point = map.latLngToContainerPoint([entry.y, lng]);
        const name = displayName(entry, language);
        items.push({ id: entry.key, entry, name, lat: entry.y, lng, x: point.x, y: point.y, w: Math.ceil(measure(name) + LABEL_CHROME), h: LABEL_HEIGHT, rank: entry.s });
      }
      const placed = placeLabels(items, { width: size.x, height: size.y, obstacles: obstacles() });
      // Panning keeps each label beside its destination: redraw only when the set changes.
      const signature = `${language}|${placed.map(({ item, left, top }) => `${item.id}:${item.lng}:${Math.round(item.x - left)}:${Math.round(item.y - top)}`).join(',')}`;
      if (signature === shown) return;
      layer.clearLayers();
      shown = signature;
      for (const { item, left, top } of placed) {
        const marker = L.marker([item.lat, item.lng], { pane: PANE, icon: labelIcon(item, left, top), interactive: false, keyboard: false });
        marker.addTo(layer);
        wire(marker.getElement());
      }
    }

    // Labels are placed around the markers of one zoom level: hide them while
    // zooming and place them again once the markers have settled.
    map.on('zoomstart', hide);
    map.on('zoomend', () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(sync, 480);
    });

    return { sync, hide };
  }

  const api = { attach, placeLabels, shortName, visibleAtZoom, MIN_ZOOM, MAX_ZOOM };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationLabels = api;
})(typeof window === 'object' ? window : globalThis);
