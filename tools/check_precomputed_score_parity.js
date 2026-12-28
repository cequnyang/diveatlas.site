#!/usr/bin/env node
// Fail the build when a page's precomputed score differs from what the browser works out from the grid.
//
// The pages in the built artifact (default _site) show a site's score from the twelve scores written
// at build time. This opens a stratified sample of them in Chromium twice, once as deployed and once
// with the precomputed scores switched off (window.DIVEATLAS_PRECOMPUTED_RATING = false, so the
// rating card samples the outlook grid as it did before), and requires the same words both times and
// that the deployed run really used the precomputed scores. The sample has sites with no score, both
// hemispheres east and west, the most northern and southern and some at the date line. The shared
// dive-site.html page reads the same scores from the site's shard: each page's shard record is also read
// in the browser and must give the score the page shows (the build checks the page against the shard too).
//
//   node tools/check_precomputed_score_parity.js --site=_site --data-url=https://host/releases/x/
//   node tools/check_precomputed_score_parity.js --site=_site --data-dir=<local data/ directory>
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const argument = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const SITE = path.resolve(ROOT, argument('site', '_site'));
const DATA_URL = argument('data-url') ? argument('data-url').replace(/\/?$/, '/') : undefined;
const DATA_DIR = argument('data-dir');
const PER_GROUP = Number(argument('per-group', 7));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.gz': 'application/gzip' };
const CARD = /<section class="site-photo-gallery-rating" data-rating-lat="([^"]+)" data-rating-lng="([^"]+)" data-rating-months="([^"]*)"/;

// A deterministic spread: every n-th page of a sorted list, so a rerun checks the same sites.
const spread = (items, count) => items.length <= count ? items
  : Array.from({ length: count }, (_, index) => items[Math.floor(index * items.length / count)]);

// The card and the main element come early in a page; reading all of 16,000 pages would take minutes.
function head(file) {
  const descriptor = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(96 * 1024);
    return buffer.toString('utf8', 0, fs.readSync(descriptor, buffer, 0, buffer.length, 0));
  } finally { fs.closeSync(descriptor); }
}

function samplePages() {
  const directory = path.join(SITE, 'dive-sites');
  const pages = [];
  for (const slug of fs.readdirSync(directory).sort()) {
    const file = path.join(directory, slug, 'index.html');
    if (!fs.existsSync(file)) continue;
    const html = head(file);
    const match = CARD.exec(html);
    const id = /<main\s[^>]*data-site-id="([0-9a-f-]{36})"/.exec(html)?.[1];
    if (!match || !id) continue;
    const rated = match[3].split(',').some(value => value !== '');
    pages.push({ slug, id, lat: Number(match[1]), lng: Number(match[2]), rated });
  }
  const groups = {
    'no score': pages.filter(page => !page.rated),
    'north east': pages.filter(page => page.rated && page.lat >= 0 && page.lng >= 0),
    'north west': pages.filter(page => page.rated && page.lat >= 0 && page.lng < 0),
    'south east': pages.filter(page => page.rated && page.lat < 0 && page.lng >= 0),
    'south west': pages.filter(page => page.rated && page.lat < 0 && page.lng < 0),
    'furthest north': pages.filter(page => page.rated).sort((a, b) => b.lat - a.lat).slice(0, 3),
    'furthest south': pages.filter(page => page.rated).sort((a, b) => a.lat - b.lat).slice(0, 3),
    'near the date line': pages.filter(page => page.rated && Math.abs(Math.abs(page.lng) - 180) < 3).slice(0, 3)
  };
  const chosen = new Map();
  for (const [group, list] of Object.entries(groups)) {
    for (const page of group.startsWith('f') || group.startsWith('n') && group.includes('date') ? list : spread(list, PER_GROUP)) {
      if (!chosen.has(page.slug)) chosen.set(page.slug, { ...page, group });
    }
  }
  return [...chosen.values()];
}

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((request, response) => {
      const url = decodeURIComponent(request.url.split('?')[0]);
      let file = path.join(SITE, url.endsWith('/') ? `${url}index.html` : url);
      if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(response);
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

// The outlook data comes from the release being deployed, fetched here so the page is not subject to CORS.
async function routeData(context) {
  const outlook = /\/data\/dive-experience-outlook\/v3\/(.+)$/;
  await context.route(() => true, async route => {
    const url = route.request().url();
    const match = outlook.exec(url.split('?')[0]);
    if (match && (DATA_DIR || url.startsWith(DATA_URL))) {
      if (DATA_DIR) {
        const file = path.join(DATA_DIR, 'dive-experience-outlook', 'v3', match[1]);
        return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file) }) : route.fulfill({ status: 404 });
      }
      return route.fulfill({ response: await route.fetch() });
    }
    // The page's own files, and nothing else: no map tiles, photos or analytics.
    return url.startsWith('http://127.0.0.1') ? route.continue() : route.abort();
  });
}

async function shownScore(page) {
  const score = page.locator('.site-photo-gallery-rating__score');
  await page.waitForFunction(() => {
    const element = document.querySelector('.site-photo-gallery-rating__score');
    return element && element.dataset.status && element.dataset.status !== 'loading';
  }, null, { timeout: 45000 });
  return { text: (await score.innerText()).replace(/\s+/g, ' ').trim(),
    source: await page.locator('.site-photo-gallery-rating').getAttribute('data-rating-source') };
}

// What the site's shard record gives for this month, decided against the manifest as the card does.
async function shardText(page, entry) {
  await page.addScriptTag({ url: '/js/site-months.js' });
  return page.evaluate(async ({ id, lat, lng }) => {
    const manifest = await (await fetch(window.DiveAtlasDataAssets.url('data/dive-experience-outlook/v3/manifest.json'))).json();
    const record = await window.DiveAtlasSiteMonths.loadRecord(id);
    const decision = window.DiveAtlasPrecomputedScore.decide(record, manifest, { lat, lng }, new Date().getMonth() + 1);
    if (!decision) return 'no decision';
    if (decision.state === 'unavailable') return 'No score available';
    return `${decision.score}/100 ${{ Challenging: 'Not ideal', Fair: 'Okay', Good: 'Good', Excellent: 'Great' }[decision.label]}`;
  }, { id: entry.id, lat: entry.lat, lng: entry.lng });
}

async function read(browser, base, entry, mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await routeData(context);
    if (mode.grid) await context.addInitScript(() => { window.DIVEATLAS_PRECOMPUTED_RATING = false; });
    const page = await context.newPage();
    const consoleLines = [];
    page.on('console', message => consoleLines.push(`${message.type()}: ${message.text().slice(0, 120)}`));
    page.on('pageerror', error => consoleLines.push(`pageerror: ${error.message.slice(0, 120)}`));
    if (mode.shared) {
      // The shared page reads the score from its shard; its own record gives the coordinates.
      await context.route(new RegExp(`/dive-site-details/v\\d+/${entry.id}\\.json$`), route => route.fulfill({ json: {
        schema: 'dive-site-detail-v1', site_id: entry.id, name: `Site ${entry.slug}`, lat: entry.lat, lon: entry.lng, country: '', region: '',
        difficulty: '', categories: { setting: 'marine', access: '', features: '' }, sources: [], related: [], photo: null } }));
      await page.goto(`${base}/dive-site.html?id=${entry.id}`, { waitUntil: 'domcontentloaded' });
    } else {
      await page.goto(`${base}/dive-sites/${entry.slug}/`, { waitUntil: 'domcontentloaded' });
    }
    try {
      const shown = await shownScore(page);
      if (!mode.grid) shown.shard = await shardText(page, entry);
      return shown;
    }
    catch (error) {
      // Say what the page was doing, so a failure is not just a timeout.
      const state = await Promise.race([
        page.evaluate(() => `busy=${document.querySelector('main')?.getAttribute('aria-busy')} `
          + `score=${document.querySelector('.site-photo-gallery-rating__score')?.outerHTML} title=${document.title}`),
        new Promise(resolve => setTimeout(() => resolve('page unresponsive'), 10000))
      ]).catch(() => 'page unresponsive');
      throw new Error(`${error.message} (${state}; console: ${consoleLines.slice(-4).join(' | ')})`);
    }
  } finally {
    await context.close();
  }
}

async function main() {
  if (!DATA_URL && !DATA_DIR) throw new Error('Give --data-url=<release root> or --data-dir=<data directory>.');
  const sample = samplePages();
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const rows = [];
  const started = Date.now();
  const jobs = sample.map(entry => ({ entry, shared: false }));
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { entry, shared } = jobs[next++];
      if (process.env.PARITY_TRACE) process.stderr.write(`start ${entry.slug} ${shared ? 'shared' : 'static'}\n`);
      try {
        const [precomputed, grid] = [await read(browser, base, entry, { shared, grid: false }), await read(browser, base, entry, { shared, grid: true })];
        const same = precomputed.text === grid.text && precomputed.shard === grid.text;
        const used = precomputed.source === 'precomputed' && grid.source === 'grid';
        rows.push({ page: entry.slug, group: entry.group, precomputed: precomputed.text, shard: precomputed.shard, grid: grid.text });
        if (!same || !used) failures.push({ page: entry.slug, group: entry.group, precomputed, grid });
      } catch (error) {
        failures.push({ page: entry.slug, group: entry.group, error: String(error.message || error) });
      }
    }
  };
  await Promise.all(Array.from({ length: Number(argument('workers', 4)) }, worker));
  await browser.close();
  server.close();
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  console.log(JSON.stringify({ sites: sample.length, comparisons: rows.length, failures: failures.length, seconds,
    groups: Object.fromEntries([...new Set(sample.map(entry => entry.group))].map(group => [group, sample.filter(entry => entry.group === group).length])) }));
  if (process.argv.includes('--list')) for (const row of rows.sort((a, b) => a.page.localeCompare(b.page))) console.log(JSON.stringify(row));
  if (failures.length) {
    console.error(JSON.stringify(failures, null, 1));
    process.exit(1);
  }
}

main().catch(error => { console.error(error); process.exit(1); });
