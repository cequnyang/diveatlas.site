'use strict';

// The map loads its catalog in 10-degree areas (tools/dive_site_slim_catalog.py,
// js/dive-site-catalog-areas.js). Decoded, the areas must give back the slim
// catalog's rows exactly and in order.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '../..');

test('the area catalog decodes to the slim catalog rows', async () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-areas-'));
  try {
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const built = spawnSync(python, ['tools/dive_site_slim_catalog.py', output], {cwd: root, encoding: 'utf8'});
    assert.equal(built.status, 0, built.stderr);
    const slim = fs.readFileSync(path.join(output, 'data/dive-sites-v8.js'), 'utf8');
    const match = slim.match(/window\.DIVE_SITES_DATA=(\[.*\]);\nwindow\.DIVE_SITE_EVIDENCE_AREAS=(\[.*\]);\n$/s);
    const {areaKeysInBounds, loadDiveSiteAreas, loadDiveSiteCatalog} =
      await import(pathToFileURL(path.join(root, 'js/dive-site-catalog-areas.js')).href);
    const requested = [];
    const load = async relative => {
      requested.push(relative);
      return JSON.parse(fs.readFileSync(path.join(output, relative), 'utf8'));
    };
    const catalog = await loadDiveSiteCatalog({load});
    // Compare values: Python writes 24.0 where JavaScript writes 24.
    assert.deepStrictEqual(catalog.rows, JSON.parse(match[1]));
    assert.deepStrictEqual(catalog.evidenceAreas, JSON.parse(match[2]));
    assert.ok(catalog.rows.length > 15000);
    assert.deepEqual(requested, ['data/dive-site-catalog/v1/all.json']);
    // The single file holds exactly the per-area files, which stay published.
    const all = JSON.parse(fs.readFileSync(path.join(output, 'data/dive-site-catalog/v1/all.json'), 'utf8'));
    const index = JSON.parse(fs.readFileSync(path.join(output, 'data/dive-site-catalog/v1/index.json'), 'utf8'));
    assert.deepEqual(Object.keys(all.areas), Object.keys(index.areas));
    for (const [key, area] of Object.entries(all.areas)) {
      assert.deepEqual(area, JSON.parse(fs.readFileSync(path.join(output, `data/dive-site-catalog/v1/${key}.json`), 'utf8')));
      assert.equal(area.rows.length, index.areas[key]);
    }

    // The areas in a view hold every site in it, each at its catalog position.
    const box = {south: -12, west: 125, north: 2, east: 137};
    requested.length = 0;
    const partial = await loadDiveSiteAreas(() => areaKeysInBounds(box, 12), {load});
    assert.equal(requested[0], 'data/dive-site-catalog/v1/index.json');
    assert.equal(partial.length, catalog.rows.length);
    let inBox = 0;
    catalog.rows.forEach((row, position) => {
      if (row[1] >= box.south && row[1] <= box.north && row[2] >= box.west && row[2] <= box.east) {
        inBox += 1;
        assert.deepStrictEqual(partial[position], row);
      }
    });
    const loaded = partial.filter(Boolean).length;
    assert.ok(inBox > 0 && loaded >= inBox && loaded < catalog.rows.length / 4, `${inBox} in view, ${loaded} loaded`);
  } finally {
    fs.rmSync(output, {recursive: true, force: true});
  }
});

test('an area that overlaps another is rejected', async () => {
  const {decodeArea} = await import(pathToFileURL(path.join(root, 'js/dive-site-catalog-areas.js')).href);
  const rows = new Array(2);
  const ids = Buffer.alloc(16, 1).toString('base64');
  decodeArea({order: [1], ids, rows: [['A', 0, 0, null, null, null, null, null, null, null, null, null, 0]]}, rows);
  assert.throws(() => decodeArea({order: [1], ids, rows: [['B', 0, 0, null, null, null, null, null, null, null, null, null, 0]]}, rows),
    /overlap/);
  assert.equal(rows[0][12], '01010101-0101-0101-0101-010101010101');
});

test('area keys cover a view across the antimeridian, up to a limit', async () => {
  const {areaKeysInBounds} = await import(pathToFileURL(path.join(root, 'js/dive-site-catalog-areas.js')).href);
  // Leaflet bounds east of 180 continue past it: 185 is -175.
  assert.deepEqual(areaKeysInBounds({south: -15, west: 175, north: -5, east: 185}, 12).sort(),
    ['-1_-18', '-1_17', '-2_-18', '-2_17']);
  assert.deepEqual(areaKeysInBounds({south: 85, west: -5, north: 95, east: 5}, 12).sort(), ['8_-1', '8_0', '9_-1', '9_0']);
  assert.equal(areaKeysInBounds({south: -40, west: 100, north: 40, east: 160}, 12), null);
  assert.equal(areaKeysInBounds({south: -1, west: -200, north: 1, east: 200}, 12), null);
  // The same keys as tools/dive_site_slim_catalog.py area_key.
  const points = [[-15, 179.5], [-15, -179.5], [-5.7, 131], [0, -0.1], [89.9, 10], [12.3, -180]];
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const expected = spawnSync(python, ['-c',
    'import json,sys; sys.path.insert(0, "tools"); from dive_site_slim_catalog import area_key; '
    + `print(json.dumps([area_key(a, b) for a, b in ${JSON.stringify(points)}]))`], {cwd: root, encoding: 'utf8'});
  assert.equal(expected.status, 0, expected.stderr);
  assert.deepEqual(points.map(([lat, lng]) => areaKeysInBounds({south: lat, west: lng, north: lat, east: lng}, 1)[0]),
    JSON.parse(expected.stdout));
});
