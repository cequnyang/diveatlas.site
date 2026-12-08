// Vertical share poster: a 1080×1440 (3:4) image of a dive site or trip with a
// map, its key facts and a QR code for the share link, drawn on the user's
// device for apps that favour saved images (WeChat Moments, RedNote,
// Instagram). Nothing is uploaded. Map and text helpers come from trip-card.js.
(() => {
  'use strict';
  const WIDTH = 1080, HEIGHT = 1440, MAP_HEIGHT = 600, PAD = 72;
  const QR_SIZE = 184, CONTENT_BOTTOM = HEIGHT - PAD - QR_SIZE - 26;
  const MONTH_INITIALS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

  function drawQr(ctx, url, x, y, size) {
    if (typeof window.qrcode !== 'function') return false;
    const qr = window.qrcode(0, 'M');
    qr.addData(url, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    const cell = Math.floor(size / (count + 4));
    const offset = Math.floor((size - cell * count) / 2);
    ctx.fillStyle = '#fff'; ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#132433';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) ctx.fillRect(x + offset + col * cell, y + offset + row * cell, cell, cell);
      }
    }
    return true;
  }

  function shortUrl(url) {
    try {
      const parsed = new URL(url);
      return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}`;
    } catch (_) { return String(url || ''); }
  }

  function drawRatings(ctx, parts, ratings, title, x, y, width) {
    const { FONT, INK, MUTED } = parts;
    ctx.fillStyle = MUTED; ctx.font = `500 22px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(parts.fitText(ctx, title, width), x, y);
    const gap = 6, cellWidth = (width - gap * 11) / 12, top = y + 16, height = 84;
    ratings.forEach((score, index) => {
      const cellX = x + index * (cellWidth + gap);
      const valid = Number.isFinite(score);
      ctx.fillStyle = !valid ? '#f1f4f7' : score >= 85 ? 'rgba(55,104,213,.22)' : score >= 70 ? 'rgba(55,104,213,.10)' : '#f1f4f7';
      ctx.beginPath(); ctx.roundRect(cellX, top, cellWidth, height, 10); ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = MUTED; ctx.font = `500 18px ${FONT}`;
      ctx.fillText(MONTH_INITIALS[index], cellX + cellWidth / 2, top + 30);
      ctx.fillStyle = valid ? INK : MUTED; ctx.font = `700 24px ${FONT}`;
      ctx.fillText(valid ? String(Math.round(score)) : '–', cellX + cellWidth / 2, top + 66);
    });
    ctx.textAlign = 'left';
  }

  // spec: {title, subtitle, url, sites:[{name, location, lat, lng}], numbered,
  //        facts:[text], ratings:[12 scores], labels:{ratings, more}}
  async function draw(spec) {
    const parts = window.DiveAtlasTripCard?.parts;
    if (!parts) throw new Error('Trip card helpers are not loaded');
    const { FONT, ACCENT, INK, MUTED, LINE } = parts;
    const sites = parts.validSites(spec.sites);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH; canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.ready; } catch (_) { /* System fonts still draw. */ }
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, WIDTH, HEIGHT);

    let mapped = null;
    try { mapped = await parts.renderMap(sites, WIDTH, MAP_HEIGHT, 110); } catch (_) { mapped = null; }
    if (mapped) ctx.drawImage(mapped.canvas, 0, 0);
    else {
      const sea = ctx.createLinearGradient(0, 0, WIDTH, MAP_HEIGHT);
      sea.addColorStop(0, '#dcecf5'); sea.addColorStop(1, '#b8d5e6');
      ctx.fillStyle = sea; ctx.fillRect(0, 0, WIDTH, MAP_HEIGHT);
    }
    const points = mapped?.points || (sites.length ? parts.projectPlain(sites, WIDTH, MAP_HEIGHT) : []);
    for (let index = points.length - 1; index >= 0; index -= 1) {
      const point = points[index];
      if (point.x < -20 || point.x > WIDTH + 20 || point.y < -20 || point.y > MAP_HEIGHT + 20) continue;
      if (spec.numbered) parts.drawPin(ctx, point, index + 1);
      else {
        ctx.beginPath(); ctx.arc(point.x, point.y, 13, 0, Math.PI * 2);
        ctx.fillStyle = ACCENT; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
    }
    if (mapped) {
      ctx.font = `400 15px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const width = ctx.measureText(parts.ATTRIBUTION).width + 18;
      ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.fillRect(0, MAP_HEIGHT - 28, width, 28);
      ctx.fillStyle = MUTED; ctx.fillText(parts.ATTRIBUTION, 9, MAP_HEIGHT - 9);
    }

    const maxWidth = WIDTH - PAD * 2;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ACCENT; ctx.font = `700 30px ${FONT}`;
    ctx.fillText('DiveAtlas', PAD, MAP_HEIGHT + 74);
    ctx.fillStyle = INK; ctx.font = `600 60px ${FONT}`;
    let y = MAP_HEIGHT + 150;
    for (const line of parts.wrapText(ctx, String(spec.title || ''), maxWidth, 2)) { ctx.fillText(line, PAD, y); y += 70; }
    if (spec.subtitle) {
      ctx.fillStyle = MUTED; ctx.font = `500 30px ${FONT}`;
      ctx.fillText(parts.fitText(ctx, String(spec.subtitle), maxWidth), PAD, y - 12);
      y += 34;
    }
    ctx.fillStyle = LINE; ctx.fillRect(PAD, y, maxWidth, 2);
    y += 56;

    if (spec.numbered) {
      // Rows end where the footer begins; the "+N" line takes the last one.
      const rows = Math.max(1, Math.floor((CONTENT_BOTTOM + 20 - y) / 66) + 1);
      const shown = sites.length > rows ? rows - 1 : rows;
      for (const [index, site] of sites.slice(0, shown).entries()) {
        ctx.beginPath(); ctx.arc(PAD + 17, y - 10, 17, 0, Math.PI * 2); ctx.fillStyle = ACCENT; ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `700 18px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(index + 1), PAD + 17, y - 9);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = INK; ctx.font = `600 30px ${FONT}`;
        const name = parts.fitText(ctx, String(site.name || ''), maxWidth - 52);
        ctx.fillText(name, PAD + 52, y);
        if (site.location) {
          const used = ctx.measureText(name).width;
          ctx.fillStyle = MUTED; ctx.font = `400 24px ${FONT}`;
          const room = maxWidth - 52 - used - 16;
          if (room > 80) ctx.fillText(parts.fitText(ctx, String(site.location), room), PAD + 52 + used + 16, y);
        }
        y += 66;
      }
      if (sites.length > shown) {
        ctx.fillStyle = MUTED; ctx.font = `500 26px ${FONT}`;
        ctx.fillText(spec.labels?.more || `+${sites.length - shown}`, PAD + 52, y - 4);
      }
    } else {
      ctx.fillStyle = INK; ctx.font = `400 28px ${FONT}`;
      for (const fact of (spec.facts || []).filter(Boolean).slice(0, 2)) {
        ctx.fillText(parts.fitText(ctx, String(fact), maxWidth), PAD, y);
        y += 46;
      }
      const ratings = Array.isArray(spec.ratings) && spec.ratings.length === 12 && spec.ratings.some(Number.isFinite)
        ? spec.ratings : null;
      if (ratings && y + 106 <= CONTENT_BOTTOM + 40) {
        drawRatings(ctx, parts, ratings, spec.labels?.ratings || 'DiveAtlas Rating by month', PAD, y + 8, maxWidth);
      }
    }

    const qrX = WIDTH - PAD - QR_SIZE, qrY = HEIGHT - PAD - QR_SIZE;
    const hasQr = spec.url ? drawQr(ctx, spec.url, qrX, qrY, QR_SIZE) : false;
    const footerWidth = (hasQr ? qrX - 32 : WIDTH - PAD) - PAD;
    ctx.fillStyle = INK; ctx.font = `600 28px ${FONT}`;
    ctx.fillText('diveatlas.site', PAD, qrY + QR_SIZE / 2 - 6);
    if (spec.url) {
      ctx.fillStyle = MUTED; ctx.font = `400 22px ${FONT}`;
      ctx.fillText(parts.fitText(ctx, shortUrl(spec.url), footerWidth), PAD, qrY + QR_SIZE / 2 + 30);
    }
    return canvas;
  }

  const toBlob = canvas => new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image encoding failed')), 'image/jpeg', 0.92);
  });

  function fileName(title) {
    const slug = String(title || 'diveatlas').normalize('NFKD').replace(/[^\w\s-]/g, '').trim()
      .replace(/\s+/g, '-').toLowerCase().slice(0, 60);
    return `${slug || 'diveatlas'}-diveatlas.jpg`;
  }

  // Phones get the system share sheet (save to photos or send to an app);
  // desktops download the file. Returns 'shared', 'downloaded' or 'cancelled'.
  async function save(canvas, title) {
    const blob = await toBlob(canvas);
    const file = new File([blob], fileName(title), { type: 'image/jpeg' });
    const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `${title} | DiveAtlas` });
        return 'shared';
      } catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'downloaded';
  }

  // MapLibre, the trip card helpers and the QR encoder load on first use, so
  // pages that never save an image do not pay for them. A missing basemap or
  // QR encoder still leaves a usable poster.
  const DEPENDENCIES = [
    ['maplibregl', 'https://unpkg.com/maplibre-gl@5.24.1/dist/maplibre-gl.js', false],
    ['DiveAtlasTripCard', '/js/trip-card.js?v=2', true],
    ['qrcode', '/js/vendor/qrcode-generator-1.4.4.js', false]
  ];
  const loadScript = src => new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src, async: true });
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(script);
  });
  let ready;
  function load() {
    ready ||= Promise.allSettled(DEPENDENCIES.map(([global, src]) => window[global] ? null : loadScript(src)))
      .then(() => {
        const missing = DEPENDENCIES.filter(([global, , required]) => required && !window[global]);
        if (missing.length) { ready = null; throw new Error('Share poster helpers did not load'); }
      });
    return ready;
  }

  window.DiveAtlasSharePoster = { load, draw, save, size: { width: WIDTH, height: HEIGHT } };
})();
