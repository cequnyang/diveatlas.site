#!/usr/bin/env node
// Precompute each published dive site's twelve monthly DiveAtlas ratings.
//
// The outlook grids live in R2 (data/ is not tracked), so the Pages build
// cannot sample them. This script runs the same sampling code the dive-site
// rating card runs in the browser and records the result in a small tracked
// dataset that tools/prepare_pages.py writes into the static pages.
//
// Run it after the outlook data or the published site list changes:
//   npm run ratings:monthly
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const OUTLOOK_DIR = path.join(ROOT, 'data', 'dive-experience-outlook', 'v3');
const LAND_MASK = path.join(ROOT, 'datasets', 'dive-experience-land-mask-v1.bin.gz');
const OUTPUT = path.join(ROOT, 'datasets', 'dive-site-monthly-ratings.json.gz');
const SCHEMA = 'dive-site-monthly-ratings-v1';
const outlook = require(path.join(ROOT, 'js', 'dive-experience-outlook-map.js'));

function candidatesFile() {
  const directory = path.join(ROOT, 'dive-sites');
  const files = fs.readdirSync(directory).filter(name => /^recommendation-candidates-[0-9a-f]{12}\.json$/.test(name));
  if (files.length !== 1) throw new Error(`Expected one dive-sites/recommendation-candidates-*.json, found ${files.length}.`);
  return path.join(directory, files[0]);
}

function localFetch(url) {
  const file = url === 'land-mask' ? LAND_MASK : path.join(OUTLOOK_DIR, path.basename(url));
  if (!fs.existsSync(file)) return Promise.resolve({ ok: false, status: 404 });
  const bytes = fs.readFileSync(file);
  return Promise.resolve({
    ok: true,
    status: 200,
    json: async () => JSON.parse(bytes.toString('utf8')),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  });
}

function coordinate(value) {
  // Pages write data-rating-lat/lng with six decimals; keep the same key.
  return Number(Number(value).toFixed(6));
}

async function main() {
  if (!fs.existsSync(path.join(OUTLOOK_DIR, 'manifest.json'))) {
    throw new Error(`Outlook data is missing at ${path.relative(ROOT, OUTLOOK_DIR)}. Download the release data first.`);
  }
  const candidates = JSON.parse(fs.readFileSync(candidatesFile(), 'utf8'));
  const store = outlook.createDataStore({ fetchImpl: localFetch, baseUrl: 'outlook/', landMaskUrl: 'land-mask' });
  const manifest = await store.loadManifest();

  const sites = new Map();
  for (const candidate of candidates) {
    const lat = coordinate(candidate.lat);
    const lng = coordinate(candidate.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    sites.set(String(candidate.site_id), [lat, lng]);
  }

  // Month-outer order: the store keeps only two decoded months in memory.
  const samples = new Map();
  for (let month = 1; month <= 12; month += 1) {
    for (const [siteId, [lat, lng]] of sites) {
      const key = `${lat},${lng}`;
      if (!samples.has(key)) samples.set(key, []);
      const values = samples.get(key);
      if (values.length >= month) continue; // Shared coordinates are sampled once.
      const result = await store.sample({ lat, lng }, month);
      values.push(result?.score == null ? null : Math.round(Number(result.score)));
    }
    process.stderr.write(`month ${month} done\n`);
  }

  const output = {};
  let rated = 0;
  for (const siteId of [...sites.keys()].sort()) {
    const [lat, lng] = sites.get(siteId);
    const scores = samples.get(`${lat},${lng}`);
    if (!scores.some(value => value != null)) continue;
    output[siteId] = [lat, lng, ...scores];
    rated += 1;
  }

  const payload = {
    schema: SCHEMA,
    outlookDataVersion: manifest.dataVersion,
    scoringVersion: manifest.scoringVersion,
    thresholds: manifest.scoring.overallThresholds,
    sites: output
  };
  const json = JSON.stringify(payload);
  // mtime 0 keeps the gzip bytes stable when the data has not changed.
  fs.writeFileSync(OUTPUT, zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 }));
  console.log(JSON.stringify({ output: path.relative(ROOT, OUTPUT), sites: sites.size, rated,
    unrated: sites.size - rated, outlookDataVersion: manifest.dataVersion, bytes: fs.statSync(OUTPUT).size }));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
