// Trip share card: a 1200×630 JPEG with the trip's dive sites as numbered pins
// on the map and the trip name beside them. The creator's browser draws and
// uploads it when a share link is created; if that fails, the share-preview
// Worker draws the same card from this file in Browser Run.
(() => {
  'use strict';
  const WIDTH = 1200, HEIGHT = 630, MAP_WIDTH = 690, PADDING = 48, LIST_LIMIT = 5;
  const STYLE = 'https://tiles.openfreemap.org/styles/positron';
  const MAP_TIMEOUT_MS = 12000;
  const ACCENT = '#0b63ce', INK = '#132433', MUTED = '#5b6b78', LINE = '#e3e8ee';
  const FONT = '"Outfit", "Segoe UI", "Noto Sans", "Noto Sans CJK SC", "PingFang SC", "Hiragino Sans", "Malgun Gothic", system-ui, sans-serif';
  const ATTRIBUTION = '© OpenFreeMap © OpenMapTiles © OpenStreetMap';
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  const validSites = sites => (Array.isArray(sites) ? sites : []).filter(site =>
    site && Number.isFinite(site.lat) && Number.isFinite(site.lng) && Math.abs(site.lat) <= 85 && Math.abs(site.lng) <= 180);

  // Draw the trip area with the site's own basemap in an offscreen MapLibre
  // map. Any failure (no MapLibre, blocked tiles, timeout) returns null and
  // the card falls back to a plain sea background with the same pins.
  async function renderMap(sites, width = MAP_WIDTH, height = HEIGHT, padding = 80) {
    const maplibre = window.maplibregl;
    if (!maplibre?.Map || !sites.length) return null;
    const container = document.createElement('div');
    container.setAttribute('aria-hidden', 'true');
    container.style.cssText = `position:fixed;left:-${width * 3}px;top:0;width:${width}px;height:${height}px;pointer-events:none;`;
    document.body.append(container);
    let map;
    try {
      const lngs = sites.map(site => site.lng), lats = sites.map(site => site.lat);
      const view = sites.length === 1 || (Math.max(...lngs) - Math.min(...lngs) < 0.02 && Math.max(...lats) - Math.min(...lats) < 0.02)
        ? { center: [sites[0].lng, sites[0].lat], zoom: 8 }
        : { bounds: [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], fitBoundsOptions: { padding, maxZoom: 10 } };
      map = new maplibre.Map({
        container, style: STYLE, interactive: false, attributionControl: false, pixelRatio: 1, fadeDuration: 0,
        canvasContextAttributes: { preserveDrawingBuffer: true }, preserveDrawingBuffer: true, ...view
      });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Map timed out')), MAP_TIMEOUT_MS);
        map.once('idle', () => { clearTimeout(timer); resolve(); });
        // A missing tile after the style loads still leaves a usable map.
        map.on('error', event => { if (!map.isStyleLoaded()) { clearTimeout(timer); reject(event?.error || new Error('Map failed')); } });
      });
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(map.getCanvas(), 0, 0, width, height);
      return { canvas, points: sites.map(site => map.project([site.lng, site.lat])) };
    } finally {
      try { map?.remove(); } catch (_) { /* Removing a half-built map must not hide the card. */ }
      container.remove();
    }
  }

  // Web Mercator fit used when the basemap is unavailable.
  function projectPlain(sites, width = MAP_WIDTH, height = HEIGHT) {
    const mercator = site => {
      const sin = Math.sin(site.lat * Math.PI / 180);
      return { x: (site.lng + 180) / 360, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
    };
    const raw = sites.map(mercator);
    const xs = raw.map(point => point.x), ys = raw.map(point => point.y);
    const spanX = Math.max(...xs) - Math.min(...xs), spanY = Math.max(...ys) - Math.min(...ys);
    const scale = Math.min((width - 160) / (spanX || 1e-9), (height - 160) / (spanY || 1e-9), 1e6);
    const midX = (Math.max(...xs) + Math.min(...xs)) / 2, midY = (Math.max(...ys) + Math.min(...ys)) / 2;
    return raw.map(point => ({ x: width / 2 + (point.x - midX) * scale, y: height / 2 + (point.y - midY) * scale }));
  }

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let end = text.length;
    while (end > 0 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
    return `${text.slice(0, end).trimEnd()}…`;
  }

  // Wrap on spaces where the language uses them, otherwise per character.
  function wrapText(ctx, text, maxWidth, maxLines) {
    const units = /\s/.test(text) ? text.split(/(\s+)/) : Array.from(text);
    const lines = [];
    let line = '';
    for (const unit of units) {
      const next = line + unit;
      if (!line || ctx.measureText(next).width <= maxWidth) { line = next; continue; }
      lines.push(line.trim());
      line = unit.trimStart();
      if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines && line) lines.push(line.trim());
    const consumed = lines.join('').replace(/\s/g, '').length;
    if (consumed < text.replace(/\s/g, '').length) lines[lines.length - 1] = fitText(ctx, `${lines[lines.length - 1]}…`, maxWidth);
    return lines;
  }

  function drawPin(ctx, point, number) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 15, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${number > 99 ? 11 : 14}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(number), point.x, point.y + 1);
  }

  async function draw(trip, labels = {}) {
    const sites = validSites(trip?.sites);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH; canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.ready; } catch (_) { /* System fonts still draw. */ }

    let mapped = null;
    try { mapped = await renderMap(sites); } catch (_) { mapped = null; }
    if (mapped) ctx.drawImage(mapped.canvas, 0, 0);
    else {
      const sea = ctx.createLinearGradient(0, 0, MAP_WIDTH, HEIGHT);
      sea.addColorStop(0, '#dcecf5'); sea.addColorStop(1, '#b8d5e6');
      ctx.fillStyle = sea; ctx.fillRect(0, 0, MAP_WIDTH, HEIGHT);
    }
    const points = mapped?.points || (sites.length ? projectPlain(sites) : []);
    for (let index = points.length - 1; index >= 0; index -= 1) {
      const point = points[index];
      if (point.x >= -20 && point.x <= MAP_WIDTH + 20 && point.y >= -20 && point.y <= HEIGHT + 20) drawPin(ctx, point, index + 1);
    }
    if (mapped) {
      ctx.font = `400 12px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const width = ctx.measureText(ATTRIBUTION).width + 16;
      ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.fillRect(0, HEIGHT - 24, width, 24);
      ctx.fillStyle = MUTED; ctx.fillText(ATTRIBUTION, 8, HEIGHT - 8);
    }

    ctx.fillStyle = '#fff'; ctx.fillRect(MAP_WIDTH, 0, WIDTH - MAP_WIDTH, HEIGHT);
    ctx.fillStyle = LINE; ctx.fillRect(MAP_WIDTH, 0, 1, HEIGHT);
    const x = MAP_WIDTH + PADDING, maxWidth = WIDTH - MAP_WIDTH - PADDING * 2;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ACCENT; ctx.font = `700 22px ${FONT}`;
    ctx.fillText('DiveAtlas', x, 72);

    ctx.fillStyle = INK; ctx.font = `600 38px ${FONT}`;
    const nameLines = wrapText(ctx, String(trip?.name || ''), maxWidth, 2);
    let y = 128;
    for (const line of nameLines) { ctx.fillText(line, x, y); y += 46; }

    const count = labels.count || `${sites.length} dive site${sites.length === 1 ? '' : 's'}`;
    const month = labels.month || (Number.isInteger(trip?.month) && trip.month >= 1 && trip.month <= 12 ? MONTHS[trip.month - 1] : '');
    ctx.fillStyle = MUTED; ctx.font = `500 20px ${FONT}`;
    ctx.fillText(fitText(ctx, month ? `${month} · ${count}` : count, maxWidth), x, y + 4);
    y += 34;
    ctx.fillStyle = LINE; ctx.fillRect(x, y, maxWidth, 1);
    y += 42;

    for (const [index, site] of sites.slice(0, LIST_LIMIT).entries()) {
      ctx.beginPath(); ctx.arc(x + 12, y - 7, 12, 0, Math.PI * 2); ctx.fillStyle = ACCENT; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1), x + 12, y - 6);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = INK; ctx.font = `600 20px ${FONT}`;
      ctx.fillText(fitText(ctx, String(site.name || ''), maxWidth - 36), x + 36, y);
      if (site.location) {
        ctx.fillStyle = MUTED; ctx.font = `400 15px ${FONT}`;
        ctx.fillText(fitText(ctx, String(site.location), maxWidth - 36), x + 36, y + 21);
      }
      y += 62;
    }
    if (sites.length > LIST_LIMIT) {
      ctx.fillStyle = MUTED; ctx.font = `500 17px ${FONT}`;
      ctx.fillText(labels.more || `+${sites.length - LIST_LIMIT}`, x + 36, y - 8);
    }
    return canvas;
  }

  const toJpeg = canvas => new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('JPEG encoding failed')), 'image/jpeg', 0.86);
  });

  // Store the card for a new /trip/<id>/ link: device first, Worker fallback.
  async function upload(link, trip, labels = {}) {
    const linkUrl = new URL(link.url);
    if (!/^\/trip\/[A-Za-z0-9_-]{11}\/?$/.test(linkUrl.pathname)) return 'skipped';
    const endpoint = new URL(`/trip-preview-upload/${link.id}`, linkUrl.origin);
    try {
      const body = await toJpeg(await draw(trip, labels));
      const response = await fetch(endpoint, { method: 'POST', mode: 'cors', credentials: 'omit', headers: { 'Content-Type': 'image/jpeg' }, body });
      if (response.status === 201 || response.status === 204) return 'device';
      throw new Error(`Upload returned ${response.status}`);
    } catch (error) {
      console.debug('Trip card upload failed; requesting the Worker fallback.', String(error).slice(0, 180));
    }
    endpoint.searchParams.set('render', '1');
    endpoint.searchParams.set('labels', JSON.stringify(labels));
    const rendered = await fetch(endpoint, { mode: 'cors', credentials: 'omit' });
    if (rendered.status === 201 || rendered.status === 204) return 'worker';
    throw new Error(`Worker card returned ${rendered.status}`);
  }

  // The vertical share poster (share-poster.js) reuses the map and text helpers.
  const parts = { renderMap, projectPlain, drawPin, fitText, wrapText, validSites, FONT, ACCENT, INK, MUTED, LINE, ATTRIBUTION };
  window.DiveAtlasTripCard = { draw, toJpeg, upload, parts, size: { width: WIDTH, height: HEIGHT } };
})();
