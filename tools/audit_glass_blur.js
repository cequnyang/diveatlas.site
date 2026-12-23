#!/usr/bin/env node
// Audit: every visible translucent surface must blur what is behind it.
//
//   node tools/audit_glass_blur.js --port=8765 --out=<dir> [--shots] [--label=after]
//
// For each scenario (map, popups, menus, pages; desktop and phone; light and
// dark) and with the OS "reduce transparency" preference emulated both ON and
// OFF, it walks every visible element and its ::before/::after, keeps those
// with a translucent background, and records the computed backdrop-filter of
// the surface itself or of the nearest ancestor (or ancestor pseudo-element
// layer) that provides one. Surfaces that sit on an opaque ancestor do not
// float over anything and are skipped. A surface with no blur anywhere is
// reported and the script exits 1. Device scale factor is pinned to 1:
// Chromium's headless shell does not apply backdrop blur at other factors. --shots also saves screenshots of the main
// surfaces (reduce ON).
const { chromium, devices } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const arg = (name, fallback) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const PORT = arg('port', '8765');
const OUT = path.resolve(arg('out', 'glass-audit'));
const LABEL = arg('label', 'after');
const SHOTS = process.argv.includes('--shots');
const SHOTS_ONLY = process.argv.includes('--shots-only');
const BASE = `http://127.0.0.1:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });

// Yenkoranu Jetty, Raja Ampat.
const SITE = { lat: -0.55716, lng: 130.6721 };

// Runs in the page: returns the translucent surfaces with their blur owner.
function collect() {
  const hasBlur = s => /blur\(/.test(s.backdropFilter || s.webkitBackdropFilter || '');
  const alphaOf = color => {
    if (!color || color === 'transparent') return 0;
    const m = color.match(/\(([^)]+)\)/);
    if (!m) return 1;
    const slash = m[1].split('/');
    if (slash.length > 1) {
      const a = slash[1].trim();
      return Number(a.replace('%', '')) / (a.endsWith('%') ? 100 : 1);
    }
    // Legacy rgba(r, g, b, a); rgb(r g b) and color(srgb r g b) carry no alpha.
    const parts = m[1].split(',');
    return parts.length > 3 ? Number(parts[3]) : 1;
  };
  const describe = el => {
    let out = el.tagName.toLowerCase();
    if (el.id) out += `#${el.id}`;
    const cls = [...el.classList].slice(0, 3).join('.');
    if (cls) out += `.${cls}`;
    return out;
  };
  const rows = [];
  const seen = new Set();
  const visit = (el, pseudo) => {
    const style = getComputedStyle(el, pseudo);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return;
    if (pseudo && (style.content === 'none' || style.content === 'normal')) return;
    const alpha = alphaOf(style.backgroundColor);
    const gradient = /gradient\(/.test(style.backgroundImage) && /rgba?\([^)]*,\s*0?\.\d+\)|\/\s*\d+%?\s*\)/.test(style.backgroundImage);
    if (!((alpha > 0 && alpha < 1) || gradient)) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 24 || rect.height < 16) return;
    if (rect.right < 0 || rect.bottom < 0 || rect.left > innerWidth || rect.top > innerHeight) return;
    const cx = (rect.left + rect.right) / 2;
    const cy = (rect.top + rect.bottom) / 2;
    let owner = null;
    let filter = style.backdropFilter;
    if (hasBlur(style)) owner = describe(el) + (pseudo || '');
    for (let p = pseudo ? el : el.parentElement; p && !owner; p = p.parentElement) {
      if (p !== el && hasBlur(getComputedStyle(p))) { owner = describe(p); filter = getComputedStyle(p).backdropFilter; break; }
      // A glass layer drawn on an ancestor's ::before/::after under this surface.
      for (const ps of ['::before', '::after']) {
        if (pseudo === ps && p === el) continue;
        const layer = getComputedStyle(p, ps);
        if (!owner && hasBlur(layer) && alphaOf(layer.backgroundColor) < 1) {
          const r = p.getBoundingClientRect();
          if (r.left <= cx && r.top <= cy && r.right >= cx && r.bottom >= cy) { owner = describe(p) + ps; filter = layer.backdropFilter; }
        }
      }
    }
    if (!owner) {
      // Over an opaque ancestor nothing shows through, so nothing needs blurring.
      for (let p = pseudo ? el : el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (alphaOf(getComputedStyle(p).backgroundColor) >= 1) return;
      }
    }
    const key = describe(el) + (pseudo || '') + `@${Math.round(rect.left)},${Math.round(rect.top)}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      surface: describe(el) + (pseudo || ''),
      owner,
      backdrop: owner ? filter : (style.backdropFilter || 'none'),
      alpha: Math.round(alpha * 100) / 100,
      size: `${Math.round(rect.width)}x${Math.round(rect.height)}`
    });
  };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    visit(el, null);
    visit(el, '::before');
    visit(el, '::after');
  }
  return rows;
}

async function emulate(page, value) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value }] });
}

async function openMap(page, query = '') {
  await page.route(/https:\/\/(ipwho\.is|ipinfo\.io)\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('global-coral-map-welcome-suppressed-v1', '1'));
  await page.goto(`${BASE}/?__diveatlas_test=1${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__?.map);
  await page.waitForTimeout(3000);
}

// Opens the real Yenkoranu Jetty popup (a bottom sheet on a phone) through
// search, so real map dots stay visible behind it.
async function openSite(page, tap) {
  await page.evaluate(({ lat, lng }) => window.__DIVEATLAS_TEST__.map.setView([lat, lng], 13, { animate: false }), SITE);
  await page.waitForTimeout(4000);
  if (tap) await page.tap('#diveSearchToggle').catch(() => {});
  await page.fill('#diveSearchInput', 'Yenkoranu Jetty');
  await page.waitForTimeout(2500);
  const first = page.locator('#diveSearchResults .dive-search-result').first();
  if (tap) await first.tap(); else await first.click();
  await page.waitForSelector('.leaflet-popup.dive-site-popup', { timeout: 15000 });
  // Drop dive-site dots along the popup edge (left edge; top edge for a phone
  // sheet): half of each dot is outside the glass and stays crisp, half is under it.
  await page.evaluate(tap => {
    const api = window.__DIVEATLAS_TEST__;
    const wrap = document.querySelector(tap ? '.leaflet-popup.dive-site-popup' : '.leaflet-popup .leaflet-popup-content-wrapper').getBoundingClientRect();
    const mapBox = document.getElementById('map').getBoundingClientRect();
    const points = tap
      ? [.15, .3, .45, .6, .75, .9].map(f => [wrap.width * f, 0])
      : [.46, .54, .62, .7, .78, .86].map(f => [0, wrap.height * f]);
    points.forEach(([dx, dy], i) => {
      const ll = api.map.containerPointToLatLng([wrap.left - mapBox.left + dx, wrap.top - mapBox.top + dy]);
      api.addDiveSite(ll.lat, ll.lng, `audit-dot-${i}`);
    });
  }, tap);
  await page.waitForTimeout(3500);
}

async function openDestinationList(page, tap) {
  await openMap(page, '&lat=20.5&lng=-78&z=5');
  const more = page.locator('.destination-map-label__more').first();
  await more.waitFor({ timeout: 20000 });
  const box = await more.boundingBox();
  if (tap) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('.destination-popup-container .destination-popup-row', { timeout: 10000 });
  await page.waitForTimeout(1500);
}

const scenarios = [
  { name: 'map', run: async page => { await openMap(page); } },
  { name: 'site-popup', shot: true, run: async page => { await openMap(page); await openSite(page, false); } },
  { name: 'destination-list-popup', shot: true, run: page => openDestinationList(page, false) },
  { name: 'layers-panel', shot: true, run: async page => { await openMap(page); await page.waitForSelector('#bioLegend'); } },
  { name: 'top-menu', run: async page => {
    await openMap(page);
    await page.click('#topMenuToggle, [aria-controls="topMenuDropdown"]').catch(() => {});
    await page.waitForTimeout(800);
  } },
  { name: 'search-results', run: async page => {
    await openMap(page);
    await page.fill('#diveSearchInput', 'bali').catch(() => {});
    await page.waitForTimeout(2000);
  } },
  { name: 'dive-site-page', page: '/dive-sites/yenkoranu-jetty/' },
  { name: 'region-page', page: '/regions/indonesia/raja-ampat/' },
  { name: 'compare-page', page: '/compare/' },
  { name: 'map-mobile', mobile: true, run: async page => { await openMap(page); } },
  { name: 'site-sheet-mobile', mobile: true, shot: true, run: async page => { await openMap(page); await openSite(page, true); } },
  { name: 'destination-list-sheet-mobile', mobile: true, shot: true, run: page => openDestinationList(page, true) },
  { name: 'layers-panel-mobile', mobile: true, shot: true, run: async page => { await openMap(page); await page.waitForSelector('#bioLegend'); } }
];

(async () => {
  const browser = await chromium.launch();
  const report = [];
  for (const theme of ['light', 'dark']) {
    for (const scenario of scenarios) {
      for (const reduce of SHOTS_ONLY ? ['reduce'] : ['reduce', 'no-preference']) {
        if (SHOTS_ONLY && !scenario.shot) continue;
        const context = await browser.newContext(scenario.mobile
          ? { ...devices['Pixel 7'], deviceScaleFactor: 1, colorScheme: theme, serviceWorkers: 'block' }
          : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: theme, serviceWorkers: 'block' });
        const page = await context.newPage();
        await emulate(page, reduce);
        try {
          if (scenario.page) {
            await page.goto(`${BASE}${scenario.page}`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(3000);
          } else {
            await scenario.run(page);
          }
          await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
          await page.waitForTimeout(500);
          const rows = await page.evaluate(collect);
          report.push({ scenario: scenario.name, theme, reduce, rows });
          if (SHOTS && scenario.shot && reduce === 'reduce') {
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${scenario.name}-${theme}.png`) });
            // Zoom crop: the top-left 360x300 of the popup or panel, so blurred dots are visible.
            const box = await page.evaluate(() => {
              const el = document.querySelector('.leaflet-popup .leaflet-popup-content-wrapper') || document.querySelector('#bioLegend');
              const r = el.getBoundingClientRect();
              const phone = innerWidth <= 720;
              return { x: Math.max(0, r.left - (phone ? 10 : 60)), y: Math.max(0, phone ? r.top - 50 : r.top + r.height * 0.4) };
            });
            const view = page.viewportSize();
            await page.screenshot({ path: path.join(OUT, `${LABEL}-${scenario.name}-${theme}-zoom.png`), clip: { x: box.x, y: box.y, width: Math.min(300, view.width - box.x), height: Math.min(240, view.height - box.y) } });
          }
        } catch (error) {
          report.push({ scenario: scenario.name, theme, reduce, error: String(error).split('\n')[0], rows: [] });
        }
        await context.close();
      }
    }
  }
  await browser.close();
  if (SHOTS_ONLY) { report.filter(r => r.error).forEach(e => console.log('ERR', e.scenario, e.theme, e.error)); return; }
  fs.writeFileSync(path.join(OUT, `${LABEL}-audit.json`), JSON.stringify(report, null, 2));
  // One row per distinct surface; both emulations side by side.
  const table = new Map();
  for (const entry of report) {
    for (const row of entry.rows) {
      const key = `${entry.scenario}|${row.surface}`;
      const cur = table.get(key) || { scenario: entry.scenario, surface: row.surface, owner: row.owner, reduce: new Set(), normal: new Set() };
      (entry.reduce === 'reduce' ? cur.reduce : cur.normal).add(row.owner ? row.backdrop : 'none');
      if (!row.owner) cur.owner = null;
      table.set(key, cur);
    }
  }
  const lines = ['| Scenario | Surface | Blur owner | backdrop-filter, reduce ON | backdrop-filter, reduce OFF |', '|---|---|---|---|---|'];
  for (const r of table.values()) {
    lines.push(`| ${r.scenario} | \`${r.surface}\` | ${r.owner ? `\`${r.owner}\`` : '**none**'} | ${[...r.reduce].join(' / ')} | ${[...r.normal].join(' / ')} |`);
  }
  fs.writeFileSync(path.join(OUT, `${LABEL}-audit.md`), lines.join('\n') + '\n');
  const errors = report.filter(r => r.error);
  const bad = [...table.values()].filter(r => !r.owner);
  console.log(`${table.size} surfaces, ${bad.length} without blur, ${errors.length} scenario errors`);
  for (const e of errors) console.log('ERR', e.scenario, e.theme, e.reduce, e.error);
  for (const r of bad) console.log('NO BLUR', r.scenario, r.surface);
  process.exit(bad.length || errors.length ? 1 : 0);
})();
