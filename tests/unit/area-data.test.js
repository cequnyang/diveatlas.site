'use strict';

// The split data of tools/area_data.py must say what the pages used to compute
// from the whole regions/area-index.json.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('../../js/destination-comparison-data.js');

const root = path.resolve(__dirname, '..', '..');
const index = require('../../regions/area-index.json');
const photos = require('../../datasets/area-photos-published.json');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const temporary = [];
function build() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'diveatlas-area-data-'));
  temporary.push(folder);
  execFileSync(python, ['tools/area_data.py', '--output', folder], { cwd: root });
  return folder;
}
const built = build();
test.after(() => { for (const folder of temporary) fs.rmSync(folder, { recursive: true, force: true }); });

const read = name => JSON.parse(fs.readFileSync(path.join(built, name), 'utf8'));
const listFiles = folder => fs.readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.json')).sort();
const areasByKey = new Map(index.areas.map(area => [area.key, area]));
// The search catalog the site cards were drawn from, and the row of every site,
// each from the code that makes it.
const made = JSON.parse(execFileSync(python, ['-c', `
import json, sys
sys.stdout.reconfigure(encoding='utf-8')
from tools import area_data, export_dive_site_details as e
base, fallback = e.load_fallback_photos()
records = e.public_records(e.load_rows(), e.load_photos(), e.load_summaries(), base, fallback, located=False)
cards = area_data.site_cards()
index = json.loads(open('regions/area-index.json', encoding='utf-8').read())
print(json.dumps({'sites': e.recommendation_catalog(records)['sites'], 'photoBase': area_data.PHOTO_BASE,
                  'rows': [area_data.site_row(site, cards) for site in index['sites']]}, ensure_ascii=False))
`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
const catalog = new Map(made.sites.map(site => [site.site_id, site]));
const regionBrowse = fs.readFileSync(path.join(root, 'js/region-browse.js'), 'utf8');
// What js/region-browse.js makes of a row.
const siteFrom = new Function(`return (${regionBrowse.match(/function siteFrom\(row, photoBase\) \{[\s\S]*?\n  \}/)[0]});`)();
const core = row => row.slice(0, 6);
const row = site => [site.site_id, site.name, site.lat, site.lon, site.region, site.country];

// As the area page ordered its cards: photos first, then by name.
const cardOrder = areas => [...areas].sort((a, b) =>
  Number(Object.hasOwn(photos, b.key)) - Number(Object.hasOwn(photos, a.key)) || a.label.localeCompare(b.label));
const card = area => {
  const photo = photos[area.key];
  return {
    key: area.key, label: area.label, count: area.site_indices.length,
    ...(photo && { alt: photo.alt, ...(photo.thumb ? { thumb: photo.thumb } : { photo: photo.photo }) })
  };
};

function breadcrumbs(area) {
  const chain = [], visited = new Set();
  for (let cursor = area; cursor && !visited.has(cursor.key); cursor = cursor.parent ? areasByKey.get(cursor.parent) : null) {
    visited.add(cursor.key);
    chain.unshift({ key: cursor.key, label: cursor.label });
  }
  return chain;
}

test('every area file matches what the page computed from the whole index', () => {
  assert.equal(index.areas.length, 1617);
  for (const area of index.areas) {
    const name = api.areaFileName(area.key);
    const file = read(`area/${name}.json`);
    const sites = area.site_indices.map(at => index.sites[at]);
    assert.deepEqual([file.key, file.kind, file.label], [area.key, area.kind, area.label]);
    assert.deepEqual([...file.ancestors, { key: file.key, label: file.label }], breadcrumbs(area), area.key);
    assert.equal(file.count, area.site_indices.length, area.key);
    assert.deepEqual(file.sites.map(core), sites.slice(0, 30).map(row), area.key);
    if (sites.length > 30) {
      const chunks = Array.from({ length: Math.ceil(sites.length / 300) }, (_, i) => read(`sites/${name}.${i}.json`));
      assert.ok(chunks.every(chunk => chunk.key === area.key && chunk.sites.length <= 300), area.key);
      assert.deepEqual(chunks.flatMap(chunk => chunk.sites).map(core), sites.map(row), area.key);
    } else {
      assert.ok(!fs.existsSync(path.join(built, `sites/${name}.0.json`)), area.key);
    }
    assert.deepEqual(file.bounds, [
      Math.min(...sites.map(s => s.lat)), Math.max(...sites.map(s => s.lat)),
      Math.min(...sites.map(s => s.lon)), Math.max(...sites.map(s => s.lon))
    ], area.key);
    assert.deepEqual(file.mean, [
      sites.reduce((sum, s) => sum + s.lat, 0) / sites.length,
      sites.reduce((sum, s) => sum + s.lon, 0) / sites.length
    ], area.key);
    assert.deepEqual(file.children, cardOrder(index.areas.filter(child => child.parent === area.key)).map(card), area.key);
    const { thumb, ...photo } = photos[area.key] || {};
    assert.deepEqual(file.photo, photos[area.key] ? photo : undefined, area.key);
  }
});

test('every site row draws the card the search catalog gave', () => {
  // The rows the pages get are the rows checked below.
  const rows = new Map(made.rows.map(values => [values[0], values]));
  for (const name of listFiles(built).filter(name => /^(area|sites)[\\/]/.test(name))) {
    const file = read(name);
    assert.equal(file.photo_base, made.photoBase, name);
    for (const values of file.sites) assert.deepEqual(values, rows.get(values[0]), name);
  }
  assert.equal(index.sites.length, 18813);
  const missing = [];
  for (const site of index.sites) {
    const values = rows.get(site.site_id), card = siteFrom(values, made.photoBase), given = catalog.get(site.site_id);
    if (!given) {
      // Left out of the catalog: the card stays without photo and features.
      missing.push(site.site_id);
      assert.equal(values.length, 6, site.site_id);
      continue;
    }
    assert.equal(card.photo || undefined, given.photo, site.site_id);
    assert.equal(card.photo_credit || undefined, given.photo_credit, site.site_id);
    assert.deepEqual(card.features, given.features, site.site_id);
    assert.equal(card.region || card.country || '', given.region || given.country || site.region || site.country || '', site.site_id);
  }
  assert.deepEqual(missing, ['e2c8b475-fc14-4667-aef1-5ec74fc757b5']);
});

test('the root file lists the top-level areas', () => {
  assert.deepEqual(read('root.json').children, cardOrder(index.areas.filter(area => !area.parent)).map(card));
});

test('the comparison list and its sites match the whole index', async () => {
  const expected = api.buildDestinations(index);
  const comparison = api.create({ service: {}, fetchJson: async name => read(name) });
  const listed = await comparison.loadDestinations();
  assert.deepEqual(listed, expected.map(({ sites, ...rest }) => ({ ...rest, siteCount: sites.length })));
  let queried = [];
  const metrics = Object.fromEntries(Object.keys(api.METRICS).map(key => [key, { value: 1, lookupStatus: 'available' }]));
  const one = api.create({
    concurrency: 1000, fetchJson: async name => read(name),
    service: { query: async site => { queried.push(site); return { metrics }; } }
  });
  for (const destination of expected) {
    queried = [];
    await one.query(destination.id, 1);
    assert.deepEqual(queried, destination.sites, destination.id);
  }
});

test('both scripts name the data files as the build does', () => {
  const source = fs.readFileSync(path.join(root, 'js/region-browse.js'), 'utf8');
  const areaFileName = new Function(`return (${source.match(/function areaFileName\(key\) \{[\s\S]*?\n  \}/)[0]});`)();
  const files = new Set(listFiles(path.join(built, 'area')));
  assert.equal(files.size, index.areas.length);
  for (const area of index.areas) {
    assert.equal(areaFileName(area.key), api.areaFileName(area.key));
    assert.ok(files.has(`${areaFileName(area.key)}.json`), area.key);
  }
});

test('the build is deterministic', () => {
  const again = build();
  assert.deepEqual(listFiles(again), listFiles(built));
  for (const name of listFiles(built)) {
    assert.ok(fs.readFileSync(path.join(built, name)).equals(fs.readFileSync(path.join(again, name))), name);
  }
});
