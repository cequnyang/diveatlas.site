#!/usr/bin/env node
// Recompute every dive site's twelve monthly DiveAtlas scores from the Dive Experience Outlook
// data that is about to be deployed, for the build (tools/prepare_pages.py).
//
// The pages show a site's score without downloading the outlook grid, so the score has to be
// the one the grid gives. Nothing here is committed: the committed ratings (datasets/) hold the
// last hand-run result, and the build replaces its scores with these. It samples with the same
// code the browser runs (tools/build_site_monthly_ratings.js sampleScores, which uses
// js/dive-experience-outlook-map.js). Any download, checksum or sampling problem is an error.
//
//   node tools/precompute_site_scores.js --out=<dir> --data-url=https://host/path/   (R2 release root)
//   node tools/precompute_site_scores.js --out=<dir> --data-dir=<local data/ directory>
//
// <dir>/scores.json   { outlookDataVersion, scoringVersion, thresholds, sites: { id: [lat, lng, 12 scores] } }
//                     for every published site (a site with no score has twelve nulls)
// <dir>/site-months/  the shards of datasets/site-months/, with the new scores
// <dir>/summary.json  what the build prints and the page versions it writes
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const build = require('./build_site_monthly_ratings.js');
const { scoringInputsVersion } = require('./scoring_inputs_version.js');
const { R2_REQUEST_HEADERS } = require('./r2_request_headers.js');

const ROOT = path.resolve(__dirname, '..');
const LAND_MASK = path.join(ROOT, 'datasets', 'dive-experience-land-mask-v1.bin.gz');
const outlook = require(path.join(ROOT, 'js', 'dive-experience-outlook-map.js'));

const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);

function reader(location) {
  if (location.startsWith('https://') || location.startsWith('http://127.0.0.1')) {
    const base = location.endsWith('/') ? location : `${location}/`;
    return async file => {
      // A runner's request without these headers is refused (tools/r2_request_headers.js).
      const response = await fetch(`${base}${file}`, { headers: R2_REQUEST_HEADERS });
      if (!response.ok) throw new Error(`${base}${file} returned HTTP ${response.status}.`);
      return Buffer.from(await response.arrayBuffer());
    };
  }
  const directory = path.resolve(location);
  return async file => fs.readFileSync(path.join(directory, file));
}

async function main() {
  const out = argument('out');
  const dataUrl = argument('data-url');
  const dataDir = argument('data-dir');
  if (!out || (!dataUrl && !dataDir) || (dataUrl && dataDir)) {
    throw new Error('Usage: precompute_site_scores.js --out=<dir> (--data-url=<R2 data root> | --data-dir=<data directory>)');
  }
  const read = reader(dataUrl ? `${dataUrl.replace(/\/?$/, '/')}data/dive-experience-outlook/v3/`
    : path.join(dataDir, 'dive-experience-outlook', 'v3'));
  const started = Date.now();
  const manifestBytes = await read('manifest.json');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const checked = new Set();
  // Files are held as bytes so each can be checked against the manifest before it is decoded.
  const bytes = new Map();
  const fetchImpl = async url => {
    const file = String(url) === 'land-mask' ? null : path.basename(String(url));
    let content;
    if (file === null) content = fs.readFileSync(LAND_MASK);
    else if (file === 'manifest.json') content = manifestBytes;
    else {
      content = bytes.get(file) || await read(file);
      bytes.set(file, content);
      const expected = manifest.files?.[file]?.sha256;
      if (expected) {
        const actual = crypto.createHash('sha256').update(content).digest('hex');
        if (actual !== expected) throw new Error(`${file} does not match the manifest checksum (${actual} != ${expected}).`);
        checked.add(file);
      }
    }
    return { ok: true, status: 200, json: async () => JSON.parse(content.toString('utf8')),
      arrayBuffer: async () => content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) };
  };
  // The 14 files at once; the store then finds them already read.
  await Promise.all([manifest.oceanMask.file, manifest.encoding.staticSupport.file, ...manifest.months.map(entry => entry.asset)]
    .map(async file => bytes.set(file, await read(file))));
  const store = outlook.createDataStore({ fetchImpl, baseUrl: 'outlook/', landMaskUrl: 'land-mask' });
  await store.loadManifest();
  const { sites, published } = build.outlookSites();
  const samples = await build.sampleScores(store, sites, () => {});
  // Every file the browser would download for a score has been read and, where the manifest names a checksum, verified.
  const needed = [manifest.oceanMask.file, manifest.encoding.staticSupport.file, ...manifest.months.map(entry => entry.asset)];
  const unchecked = needed.filter(file => !checked.has(file));
  if (unchecked.length) throw new Error(`The manifest has no checksum for ${unchecked.join(', ')}.`);

  const ratings = build.readRatings();
  const { payload, extras } = build.rescored(ratings, build.readExtras(ratings), { sites, published, samples, manifest });
  const files = build.shardFiles(payload, extras);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'site-months'), { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, 'site-months', name), content);
  const scores = {};
  for (const siteId of published) {
    const [lat, lng] = sites.get(siteId);
    scores[siteId] = [lat, lng, ...samples.get(`${lat},${lng}`)];
  }
  fs.writeFileSync(path.join(out, 'scores.json'), JSON.stringify({ schema: 'site-scores-v1', outlookDataVersion: manifest.dataVersion,
    scoringVersion: manifest.scoringVersion, inputsVersion: scoringInputsVersion(ROOT), thresholds: manifest.scoring.overallThresholds, sites: scores }));
  const summary = { outlookDataVersion: manifest.dataVersion, scoringVersion: manifest.scoringVersion,
    inputsVersion: scoringInputsVersion(ROOT),
    shardVersion: build.dataVersion(files), sites: sites.size, published: published.length,
    rated: Object.keys(payload.sites).length, scoredElsewhere: Object.keys(extras.sites).length, noScore: extras.none.length,
    checksummedFiles: checked.size, seconds: Math.round((Date.now() - started) / 100) / 10 };
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary));
  console.log(JSON.stringify(summary));
}

module.exports = { reader };
if (require.main === module) main().catch(error => { console.error(error); process.exit(1); });
