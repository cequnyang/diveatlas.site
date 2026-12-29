#!/usr/bin/env node
// Precompute each published dive site's twelve monthly DiveAtlas ratings and
// the water temperature, clarity and wave height of each month.
//
// The outlook grids live in R2 (data/ is not tracked), so the Pages build
// cannot sample them. This script runs the same sampling code the dive-site
// rating card and the monthly rating popup run in the browser and records the
// result in a small tracked dataset that tools/prepare_pages.py writes into the
// static pages. The same run writes datasets/site-months/ for the map popup,
// one shard per first two characters of a site id. The popup opens for every
// catalog site (datasets/dive-sites.js), so the shards also hold the sites that
// have no static page; those are not in the ratings dataset.
//
// Run it after the outlook or conditions data or the published site list changes
// (DIVEATLAS_DATA_DIR names another data/ directory):
//   npm run ratings:monthly
// Rewrite only the shards, from the committed dataset and the shards' own
// entries for sites without a static page:
//   npm run ratings:monthly -- --shards
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DIVEATLAS_DATA_DIR || path.join(ROOT, 'data'));
const OUTLOOK_DIR = path.join(DATA_DIR, 'dive-experience-outlook', 'v3');
const LAND_MASK = path.join(ROOT, 'datasets', 'dive-experience-land-mask-v1.bin.gz');
const OUTPUT = path.join(ROOT, 'datasets', 'dive-site-monthly-ratings.json.gz');
const SCHEMA = 'dive-site-monthly-ratings-v1';
const SHARDS = path.join(ROOT, 'datasets', 'site-months');
const CATALOG = path.join(ROOT, 'datasets', 'dive-sites.js');
const SHARD_SCHEMA = 'site-months-v1';
// A site is filed under the start of its id; whole ids would be a fifth of each shard.
const KEY_LENGTH = 13;
const LOADER = path.join(ROOT, 'js', 'site-months.js');
const outlook = require(path.join(ROOT, 'js', 'dive-experience-outlook-map.js'));
const { scoringInputsVersion } = require('./scoring_inputs_version.js');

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

// The files the queries ask for, read from the data directory.
async function dataFetch(url) {
  const file = path.join(DATA_DIR, String(url).split('?')[0].replace(/^.*?\bdata\//, ''));
  if (!fs.existsSync(file)) return { ok: false, status: 404 };
  const bytes = fs.readFileSync(file);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { ok: true, status: 200, json: async () => JSON.parse(bytes.toString('utf8')), arrayBuffer: async () => buffer };
}

// The monthly popup's own conditions service, without the current it does not need.
function conditionsSampler() {
  const load = name => require(path.join(ROOT, 'js', name));
  const temperature = load('temperature-query.js').createTemperatureQuery({ fetchImpl: dataFetch, maxChunks: 4000 });
  const clarity = load('water-clarity-query.js').createWaterClarityQuery({ fetchImpl: dataFetch, maxChunks: 4000 });
  const waves = load('waves-view.js').createWavesView({ fetchImpl: dataFetch, queryCacheEntries: 4000 });
  const service = load('dive-conditions-service.js').createDiveConditionsService({
    temperature, clarity, waves, current: { sample: async () => null }, model: load('dive-conditions-model.js') });
  const json = file => JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  const sources = {
    temperature: json('temperature/query/v2/metadata.json'),
    clarity: json('water_clarity/query/v2/metadata.json'),
    waves: json('waves/metadata.json')
  };
  // Each source stores whole codes, so a code times its scale is the value again, to the last digit.
  const scales = [sources.temperature.value_encoding.scale_c, sources.clarity.value_encoding.scale_m,
    sources.waves.variables.height.scale_factor].map(Number);
  const versions = {
    temperature: sources.temperature.generation_version,
    clarity: sources.clarity.generation_version,
    waves: sources.waves.version
  };
  async function sample(location, month) {
    const result = await service.query(location, month);
    return ['temperature', 'clarity', 'waves'].map((key, index) => {
      const metric = result.metrics[key];
      if (metric.lookupStatus === 'request_failed') throw new Error(`${key}: ${metric.lookupError}`);
      if (metric.value == null) return null;
      const code = Math.round(metric.value / scales[index]);
      if (code * scales[index] !== metric.value) throw new Error(`${key} ${metric.value} is not a multiple of ${scales[index]}.`);
      return code;
    });
  }
  return { sample, scales, versions };
}

// Twelve months as differences from the month before that has a value, which compresses far better.
function differences(values) {
  let previous = 0;
  return values.map(value => {
    if (value == null) return null;
    const difference = value - previous;
    previous = value;
    return difference;
  });
}

const siteKey = siteId => String(siteId).slice(0, KEY_LENGTH).toLowerCase();

// The catalog's sites: id -> [lat, lng].
function catalogSites() {
  const window = {};
  new Function('window', fs.readFileSync(CATALOG, 'utf8'))(window);
  return new Map(window.DIVE_SITES_DATA.filter(site => site[12] && Number.isFinite(Number(site[1])) && Number.isFinite(Number(site[2])))
    .map(site => [String(site[12]), [coordinate(site[1]), coordinate(((Number(site[2]) + 540) % 360) - 180)]]));
}

// What the shards on disk hold for sites the ratings dataset does not have.
function readExtras(payload) {
  const rated = new Set(Object.keys(payload.sites).map(siteKey));
  const extras = { sites: {}, none: [] };
  if (!fs.existsSync(SHARDS)) return extras;
  for (const name of fs.readdirSync(SHARDS)) {
    const shard = JSON.parse(fs.readFileSync(path.join(SHARDS, name), 'utf8'));
    for (const [key, values] of Object.entries(shard.sites)) if (!rated.has(key)) extras.sites[key] = values;
    extras.none.push(...shard.none);
  }
  return extras;
}

// Each shard: { start of site id: 12 scores, then 12 each of temperature, clarity
// and wave codes }, every twelve as differences (js/site-months.js reads them),
// and the starts of the ids of catalog sites that have no score in any month.
// extras holds the sites without a static page, keyed and stored the same way.
function shardFiles(payload, extras) {
  const shards = new Map(Array.from({ length: 256 }, (_, index) => [index.toString(16).padStart(2, '0'), { sites: {}, none: [], coordinates: {} }]));
  const add = (key, values) => {
    const { sites } = shards.get(key.slice(0, 2));
    if (sites[key]) throw new Error(`Two sites start with ${key}; raise KEY_LENGTH here and in js/site-months.js.`);
    sites[key] = values;
  };
  for (const [siteId, entry] of Object.entries(payload.sites)) {
    add(siteKey(siteId), packed(entry.slice(2, 14), payload.conditions[siteId]));
  }
  for (const [key, values] of Object.entries(extras.sites)) add(key, values);
  for (const key of extras.none) shards.get(key.slice(0, 2)).none.push(key);
  // Where each site was sampled, in millionths of a degree: a page whose own record puts the site
  // anywhere else does not use these scores (js/site-months.js, js/dive-site-rating-card.js).
  const places = outlookSites().sites;
  for (const [siteId, [lat, lng]] of places) {
    const key = siteKey(siteId);
    const shard = shards.get(key.slice(0, 2));
    if (shard.sites[key] || shard.none.includes(key)) shard.coordinates[key] = [Math.round(lat * 1e6), Math.round(lng * 1e6)];
  }
  const sorted = object => Object.fromEntries(Object.keys(object).sort().map(key => [key, object[key]]));
  return Object.fromEntries([...shards].map(([name, { sites, none, coordinates }]) => [`${name}.json`, JSON.stringify({
    schema: SHARD_SCHEMA, outlookDataVersion: payload.outlookDataVersion, scoringVersion: payload.scoringVersion,
    inputsVersion: scoringInputsVersion(ROOT), conditionsVersions: payload.conditionsVersions, thresholds: payload.thresholds, scales: payload.conditionsScales,
    sites: sorted(sites), none: none.sort(), coordinates: sorted(coordinates)
  }) + '\n']));
}

const packed = (scores, codes) => [scores, codes.slice(0, 12), codes.slice(12, 24), codes.slice(24, 36)].flatMap(differences);

// The content hash the browser puts on the shards' URLs, kept in js/site-months.js.
const SEASON_SCRIPT = path.join(ROOT, 'js', 'site-season.js');
const CARD_SCRIPT = path.join(ROOT, 'js', 'dive-site-rating-card.js');
const SEASON_LINE = /const MONTHS_SCRIPT = '\/js\/site-months\.js\?v=[0-9a-f]{16}';/;
const INPUTS_LINE = /const INPUTS_VERSION = '[0-9a-f]{16}';/;
const VERSION_LINE = /const DATA_VERSION = '\?v=[0-9a-f]{16}';/;
function dataVersion(files) {
  const hash = crypto.createHash('sha256');
  for (const name of Object.keys(files).sort()) hash.update(name).update(files[name]);
  return hash.digest('hex').slice(0, 16);
}

function writeShards(payload, extras) {
  const files = shardFiles(payload, extras);
  fs.rmSync(SHARDS, { recursive: true, force: true });
  fs.mkdirSync(SHARDS, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(SHARDS, name), content);
  const loader = fs.readFileSync(LOADER, 'utf8');
  if (!VERSION_LINE.test(loader)) throw new Error('js/site-months.js has no DATA_VERSION line.');
  const version = dataVersion(files);
  fs.writeFileSync(LOADER, loader.replace(VERSION_LINE, `const DATA_VERSION = '?v=${version}';`));
  // js/site-season.js loads the loader under the same hash, so a page never runs an old loader with new shards.
  const season = fs.readFileSync(SEASON_SCRIPT, 'utf8');
  if (!SEASON_LINE.test(season)) throw new Error('js/site-season.js has no MONTHS_SCRIPT line.');
  fs.writeFileSync(SEASON_SCRIPT, season.replace(SEASON_LINE, `const MONTHS_SCRIPT = '/js/site-months.js?v=${version}';`));
  // The rating card loads the same shards for the score it shows without the outlook grid.
  const card = fs.readFileSync(CARD_SCRIPT, 'utf8');
  if (!SEASON_LINE.test(card)) throw new Error('js/dive-site-rating-card.js has no MONTHS_SCRIPT line.');
  if (!INPUTS_LINE.test(card)) throw new Error('js/dive-site-rating-card.js has no INPUTS_VERSION line.');
  fs.writeFileSync(CARD_SCRIPT, card.replace(SEASON_LINE, `const MONTHS_SCRIPT = '/js/site-months.js?v=${version}';`)
    .replace(INPUTS_LINE, `const INPUTS_VERSION = '${scoringInputsVersion(ROOT)}';`));
  const sizes = Object.values(files).map(content => zlib.gzipSync(content, { level: 9 }).length);
  return { shards: sizes.length, gzipAverage: Math.round(sizes.reduce((sum, size) => sum + size, 0) / sizes.length),
    gzipLargest: Math.max(...sizes) };
}

const readRatings = () => JSON.parse(zlib.gunzipSync(fs.readFileSync(OUTPUT)).toString('utf8'));

function coordinate(value) {
  // Pages write data-rating-lat/lng with six decimals; keep the same key.
  return Number(Number(value).toFixed(6));
}

// Every site a score is wanted for: id -> [lat, lng]. `published` are the ones with a static page.
function outlookSites() {
  const candidates = JSON.parse(fs.readFileSync(candidatesFile(), 'utf8'));
  const sites = new Map();
  for (const candidate of candidates) {
    const lat = coordinate(candidate.lat);
    const lng = coordinate(candidate.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    sites.set(String(candidate.site_id), [lat, lng]);
  }
  const published = [...sites.keys()].sort();
  for (const [siteId, place] of catalogSites()) if (!sites.has(siteId)) sites.set(siteId, place);
  return { sites, published };
}

// Twelve monthly scores for each distinct place: "lat,lng" -> 12 values (null where there is none).
// The one sampling the browser's rating card does (js/dive-experience-outlook-map.js), month by month
// because the store keeps only two decoded months in memory.
async function sampleScores(store, sites, log = message => process.stderr.write(message)) {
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
    log(`month ${month} done\n`);
  }
  return samples;
}

// The committed ratings and shards with the scores replaced by freshly sampled ones. The conditions
// (water temperature, clarity, waves) stay as committed; a site with none yet gets none.
function rescored(ratings, extras, { sites, published, samples, manifest }) {
  const isPublished = new Set(published);
  const unknown = Array(36).fill(null);
  const payload = { ...ratings, outlookDataVersion: manifest.dataVersion, scoringVersion: manifest.scoringVersion,
    thresholds: manifest.scoring.overallThresholds, sites: {}, conditions: {} };
  const rest = { sites: {}, none: [] };
  for (const siteId of [...sites.keys()].sort()) {
    const [lat, lng] = sites.get(siteId);
    const scores = samples.get(`${lat},${lng}`);
    const key = siteKey(siteId);
    if (!scores.some(value => value != null)) rest.none.push(key);
    else if (isPublished.has(siteId)) {
      payload.sites[siteId] = [lat, lng, ...scores];
      payload.conditions[siteId] = ratings.conditions[siteId] || unknown;
    } else {
      rest.sites[key] = [...differences(scores), ...(extras.sites[key] ? extras.sites[key].slice(12, 48) : unknown)];
    }
  }
  return { payload, extras: rest };
}

async function main() {
  if (process.argv.includes('--shards')) {
    const ratings = readRatings();
    console.log(JSON.stringify(writeShards(ratings, readExtras(ratings))));
    return;
  }
  if (!fs.existsSync(path.join(OUTLOOK_DIR, 'manifest.json'))) {
    throw new Error(`Outlook data is missing at ${path.relative(ROOT, OUTLOOK_DIR)}. Download the release data first.`);
  }
  const store = outlook.createDataStore({ fetchImpl: localFetch, baseUrl: 'outlook/', landMaskUrl: 'land-mask' });
  const manifest = await store.loadManifest();
  const { sites, published } = outlookSites();
  const samples = await sampleScores(store, sites);

  // Conditions for the rated places, month by month so nearby chunks are reused.
  const conditions = conditionsSampler();
  const codes = new Map();
  const rows = [...sites.values()].filter(([lat, lng]) => samples.get(`${lat},${lng}`).some(value => value != null))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let month = 1; month <= 12; month += 1) {
    for (const [lat, lng] of rows) {
      const key = `${lat},${lng}`;
      if (!codes.has(key)) codes.set(key, []);
      const values = codes.get(key);
      if (values.length >= month) continue;
      values.push(await conditions.sample({ lat, lng }, month));
    }
    process.stderr.write(`conditions month ${month} done\n`);
  }

  const output = {};
  const monthly = {};
  let rated = 0;
  const extras = { sites: {}, none: [] };
  const isPublished = new Set(published);
  const monthlyCodes = (lat, lng) => [0, 1, 2].flatMap(index => codes.get(`${lat},${lng}`).map(values => values[index]));
  for (const siteId of [...sites.keys()].sort()) {
    const [lat, lng] = sites.get(siteId);
    const scores = samples.get(`${lat},${lng}`);
    if (!scores.some(value => value != null)) {
      extras.none.push(siteKey(siteId));
    } else if (isPublished.has(siteId)) {
      output[siteId] = [lat, lng, ...scores];
      monthly[siteId] = monthlyCodes(lat, lng);
      rated += 1;
    } else {
      extras.sites[siteKey(siteId)] = packed(scores, monthlyCodes(lat, lng));
    }
  }

  const payload = {
    schema: SCHEMA,
    outlookDataVersion: manifest.dataVersion,
    scoringVersion: manifest.scoringVersion,
    thresholds: manifest.scoring.overallThresholds,
    sites: output,
    conditionsVersions: conditions.versions,
    conditionsScales: conditions.scales,
    conditions: monthly
  };
  const json = JSON.stringify(payload);
  // mtime 0 keeps the gzip bytes stable when the data has not changed.
  fs.writeFileSync(OUTPUT, zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 }));
  console.log(JSON.stringify({ output: path.relative(ROOT, OUTPUT), sites: published.length, rated,
    unrated: published.length - rated, catalogOnly: Object.keys(extras.sites).length, noScore: extras.none.length, outlookDataVersion: manifest.dataVersion, bytes: fs.statSync(OUTPUT).size,
    ...writeShards(payload, extras) }));
}

module.exports = { INPUTS_LINE, SEASON_LINE, VERSION_LINE, rescored, outlookSites, sampleScores, packed, shardFiles, dataVersion, readRatings, readExtras, catalogSites, siteKey, SHARDS };
if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
