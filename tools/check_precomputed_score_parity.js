#!/usr/bin/env node
// Fail the build when a page's precomputed score differs from what the browser works out from the grid.
//
// The pages in the built artifact (default _site) show a site's score from scores computed at build
// time. A stratified sample of sites is opened in Chromium on both page types:
//   - the site's own built page (/dive-sites/<slug>/), which carries its twelve months on the rating card, and
//   - the shared page (/dive-site.html?id=), whose card reads the site's shard through js/site-months.js
//     and the versioned script the card itself names (nothing is injected by this check).
// Each is opened as deployed and again with the precomputed scores switched off
// (window.DIVEATLAS_PRECOMPUTED_RATING = false), where the card samples the outlook grid as it did before.
// The words shown must be equal, and the deployed run must really have used the precomputed scores.
//
// The shared page needs the site's detail record. The check answers that request itself, with the
// coordinates the built page carries, so that the result does not depend on the record in the
// release and the page is checked at the coordinates the scores were computed for. (Records that moved
// are covered by tests/e2e/precomputed-score.spec.js.) The check also fails when it checked too little:
// every group of the sample and both page types must reach a minimum, and most built pages must carry scores.
//
//   node tools/check_precomputed_score_parity.js --site=_site --data-url=https://host/releases/x/
//   node tools/check_precomputed_score_parity.js --site=_site --data-dir=<local data/ directory>
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { R2_REQUEST_HEADERS } = require('./r2_request_headers.js');
const argument = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.gz': 'application/gzip' };
const CARD = /<section class="site-photo-gallery-rating" data-rating-lat="([^"]+)" data-rating-lng="([^"]+)" data-rating-months="([^"]*)"/;

// The fewest sites each part of the sample may have, and of built pages that must carry scores.
const MINIMUMS = { 'no score': 5, 'north east': 5, 'north west': 5, 'south east': 5, 'south west': 5,
  'furthest north': 3, 'furthest south': 3, 'near the date line': 2 };
const MINIMUM_SITES = 40;
const MINIMUM_COVERAGE = 0.99;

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

// { pages with their coordinates and whether they have a score, and how many built pages there were }.
function scanPages(site) {
  const directory = path.join(site, 'dive-sites');
  const pages = [];
  let built = 0;
  for (const slug of fs.readdirSync(directory).sort()) {
    const file = path.join(directory, slug, 'index.html');
    if (!fs.existsSync(file)) continue;
    built += 1;
    const html = head(file);
    const match = CARD.exec(html);
    const id = /<main\s[^>]*data-site-id="([0-9a-f-]{36})"/.exec(html)?.[1];
    if (!match || !id) continue;
    pages.push({ slug, id, lat: Number(match[1]), lng: Number(match[2]), rated: match[3].split(',').some(value => value !== ''),
      name: /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1] || slug });
  }
  return { pages, built };
}

function groupsOf(pages, perGroup) {
  const rated = pages.filter(page => page.rated);
  const groups = {
    'no score': spread(pages.filter(page => !page.rated), perGroup),
    'north east': spread(rated.filter(page => page.lat >= 0 && page.lng >= 0), perGroup),
    'north west': spread(rated.filter(page => page.lat >= 0 && page.lng < 0), perGroup),
    'south east': spread(rated.filter(page => page.lat < 0 && page.lng >= 0), perGroup),
    'south west': spread(rated.filter(page => page.lat < 0 && page.lng < 0), perGroup),
    'furthest north': [...rated].sort((a, b) => b.lat - a.lat).slice(0, 3),
    'furthest south': [...rated].sort((a, b) => a.lat - b.lat).slice(0, 3),
    'near the date line': rated.filter(page => Math.abs(Math.abs(page.lng) - 180) < 3).slice(0, 3)
  };
  return groups;
}

// The sample, or an error saying what was too small to check anything.
function samplePages(site, perGroup = 7) {
  const { pages, built } = scanPages(site);
  if (!built) throw new Error(`${site} has no dive-site pages.`);
  if (pages.length < built * MINIMUM_COVERAGE) {
    throw new Error(`Only ${pages.length} of ${built} built dive-site pages carry precomputed scores on a rating card; `
      + 'the page structure may have changed.');
  }
  const groups = groupsOf(pages, perGroup);
  const chosen = new Map();
  const counts = {};
  for (const [group, list] of Object.entries(groups)) {
    counts[group] = list.length;
    if (list.length < MINIMUMS[group]) throw new Error(`Sample group "${group}" has ${list.length} sites; at least ${MINIMUMS[group]} are needed.`);
    for (const page of list) if (!chosen.has(page.slug)) chosen.set(page.slug, { ...page, group });
  }
  if (chosen.size < MINIMUM_SITES) throw new Error(`The sample has ${chosen.size} sites; at least ${MINIMUM_SITES} are needed.`);
  return { sample: [...chosen.values()], counts, built, carrying: pages.length };
}

// What a run checked must reach the minimum too: a page type that was skipped is not a pass.
function assertChecked(rows, failures, sample) {
  for (const shared of [false, true]) {
    const count = rows.filter(row => row.shared === shared).length + failures.filter(failure => failure.shared === shared).length;
    if (count < Math.min(sample.length, MINIMUM_SITES)) {
      throw new Error(`Only ${count} ${shared ? 'shared-page' : 'built-page'} comparisons were made; at least ${Math.min(sample.length, MINIMUM_SITES)} are needed.`);
    }
  }
  for (const [group, minimum] of Object.entries(MINIMUMS)) {
    for (const shared of [false, true]) {
      const count = rows.filter(row => row.group === group && row.shared === shared).length;
      if (count < minimum) throw new Error(`Only ${count} ${shared ? 'shared-page' : 'built-page'} comparisons in "${group}"; at least ${minimum} are needed.`);
    }
  }
}

function serve(site) {
  return new Promise(resolve => {
    const server = http.createServer((request, response) => {
      const url = decodeURIComponent(request.url.split('?')[0]);
      const file = path.join(site, url.endsWith('/') ? `${url}index.html` : url);
      if (!file.startsWith(site) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(response);
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

// The outlook data comes from the release being deployed, fetched here so the page is not subject to CORS.
async function routeData(context, { dataUrl, dataDir }) {
  const outlook = /\/data\/dive-experience-outlook\/v3\/(.+)$/;
  await context.route(() => true, async route => {
    const url = route.request().url();
    const match = outlook.exec(url.split('?')[0]);
    if (match && (dataDir || url.startsWith(dataUrl))) {
      if (dataDir) {
        const file = path.join(dataDir, 'dive-experience-outlook', 'v3', match[1]);
        return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file) }) : route.fulfill({ status: 404 });
      }
      // Fetched from here, with the headers the data host accepts from a runner, not by the page.
      return route.fulfill({ response: await route.fetch({ headers: { ...route.request().headers(), ...R2_REQUEST_HEADERS } }) });
    }
    // The page's own files, and nothing else: no map tiles, photos or analytics.
    return url.startsWith('http://127.0.0.1') ? route.continue() : route.abort();
  });
}

// The score as soon as the card has one, reported from inside the page: what the page does afterwards
// (and a page that stops responding after showing its score) cannot take the answer away.
async function watchScore(page, timeoutMs = 45000) {
  let report;
  const settled = new Promise(resolve => { report = resolve; });
  await page.exposeFunction('__reportScore', (text, source) => report({ text, source }));
  await page.addInitScript(() => {
    let sent = false;
    const look = () => {
      const score = document.querySelector('.site-photo-gallery-rating__score');
      if (sent || !score || !score.dataset.status || score.dataset.status === 'loading') return;
      sent = true;
      window.__reportScore(score.innerText.replace(/\s+/g, ' ').trim(),
        document.querySelector('.site-photo-gallery-rating').getAttribute('data-rating-source'));
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    setInterval(look, 250);
  });
  return () => Promise.race([settled, new Promise((_, reject) => setTimeout(() => reject(new Error(`No score within ${timeoutMs / 1000} s`)), timeoutMs))]);
}

async function openOnce(browser, base, entry, mode, options) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await routeData(context, options);
    if (mode.grid) await context.addInitScript(() => { window.DIVEATLAS_PRECOMPUTED_RATING = false; });
    if (mode.shared) {
      // The record the shared page asks for: this site, at the coordinates its built page has.
      await context.route(new RegExp(`/dive-site-details/v\\d+/${entry.id}\\.json$`), route => route.fulfill({ json: {
        schema: 'dive-site-detail-v1', site_id: entry.id, name: entry.name, lat: entry.lat, lon: entry.lng, country: '', region: '',
        difficulty: '', categories: { setting: 'marine', access: '', features: '' }, sources: [], related: [], photo: null } }));
    }
    const page = await context.newPage();
    const nextScore = await watchScore(page);
    const debug = process.env.PARITY_DEBUG ? await context.newCDPSession(page) : null;
    if (debug) await debug.send('Debugger.enable');
    const consoleLines = [];
    page.on('console', message => consoleLines.push(`${message.type()}: ${message.text().slice(0, 120)}`));
    page.on('pageerror', error => consoleLines.push(`pageerror: ${error.message.slice(0, 120)}`));
    await page.goto(mode.shared ? `${base}/dive-site.html?id=${entry.id}` : `${base}/dive-sites/${entry.slug}/`, { waitUntil: 'domcontentloaded' });
    try { return await nextScore(); }
    catch (error) {
      if (debug) {
        const paused = new Promise(resolve => debug.on('Debugger.paused', event => resolve(event)));
        debug.send('Debugger.pause').catch(() => {});
        const event = await Promise.race([paused, new Promise(resolve => setTimeout(() => resolve(null), 8000))]);
        console.error('STUCK AT', event ? event.callFrames.slice(0, 8).map(frame => `${frame.functionName || '(anonymous)'} ${frame.url.split('/').pop().split('?')[0]}:${frame.location.lineNumber}`).join(' <- ') : 'no pause: not in JavaScript');
      }
      const state = await Promise.race([
        page.evaluate(() => `busy=${document.querySelector('main')?.getAttribute('aria-busy')} `
          + `score=${document.querySelector('.site-photo-gallery-rating__score')?.outerHTML}`),
        new Promise(resolve => setTimeout(() => resolve('page unresponsive'), 10000))
      ]).catch(() => 'page unresponsive');
      throw new Error(`${error.message} (${state}; console: ${consoleLines.slice(-4).join(' | ')})`);
    }
  } finally {
    await Promise.race([context.close(), new Promise(resolve => setTimeout(resolve, 15000))]).catch(() => {});
  }
}

// A page that does not settle is tried once more: a stuck load is not a score difference.
async function read(browser, base, entry, mode, options, retries) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await openOnce(browser, base, entry, mode, options); }
    catch (error) {
      if (attempt >= 1) throw error;
      retries.push(`${entry.slug} ${mode.shared ? 'shared' : 'built'} ${mode.grid ? 'grid' : 'precomputed'}: ${String(error.message).slice(0, 300)}`);
    }
  }
}

async function main() {
  const { chromium } = require('@playwright/test');
  const site = path.resolve(ROOT, argument('site', '_site'));
  const dataUrl = argument('data-url') ? argument('data-url').replace(/\/?$/, '/') : undefined;
  const dataDir = argument('data-dir');
  if (!dataUrl && !dataDir) throw new Error('Give --data-url=<release root> or --data-dir=<data directory>.');
  const { sample, counts, built, carrying } = samplePages(site, Number(argument('per-group', 7)));
  const server = await serve(site);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const rows = [];
  const retries = [];
  const started = Date.now();
  // PARITY_LIMIT=n runs only the first n jobs, to look at a problem; it never passes the check.
  const limit = Number(process.env.PARITY_LIMIT || 0);
  const all = sample.flatMap(entry => [{ entry, shared: false }, { entry, shared: true }]);
  const wanted = process.env.PARITY_GROUP;
  const jobs = limit ? all.filter(job => job.shared && (!wanted || job.entry.group === wanted || job.entry.slug === wanted)).slice(0, limit) : all;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { entry, shared } = jobs[next++];
      try {
        const options = { dataUrl, dataDir };
        const precomputed = await read(browser, base, entry, { shared, grid: false }, options, retries);
        const grid = await read(browser, base, entry, { shared, grid: true }, options, retries);
        rows.push({ page: entry.slug, shared, group: entry.group, precomputed: precomputed.text, grid: grid.text });
        if (precomputed.text !== grid.text || precomputed.source !== 'precomputed' || grid.source !== 'grid') {
          failures.push({ page: entry.slug, shared, group: entry.group, precomputed, grid });
        }
      } catch (error) {
        failures.push({ page: entry.slug, shared, group: entry.group, error: String(error.message || error) });
      }
    }
  };
  try { await Promise.all(Array.from({ length: Number(argument('workers', 4)) }, worker)); }
  finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 15000))]).catch(() => {}); server.close(); }
  if (retries.length) console.error(`Retried after a page did not settle:\n${retries.join('\n')}`);
  if (failures.length) console.error(JSON.stringify(failures, null, 1));
  if (limit) { console.log(JSON.stringify({ limit, comparisons: rows.length, failures: failures.length })); process.exit(1); }
  assertChecked(rows, failures, sample);
  console.log(JSON.stringify({ builtPages: built, pagesWithScores: carrying, sites: sample.length, comparisons: rows.length,
    failures: failures.length, retried: retries.length, seconds: Math.round((Date.now() - started) / 100) / 10, groups: counts }));
  if (process.argv.includes('--list')) for (const row of rows.sort((a, b) => a.page.localeCompare(b.page))) console.log(JSON.stringify(row));
  if (failures.length) process.exit(1);
}

module.exports = { samplePages, assertChecked, scanPages, MINIMUMS, MINIMUM_SITES };
if (require.main === module) main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
