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
    const {loadDiveSiteCatalog} = await import(pathToFileURL(path.join(root, 'js/dive-site-catalog-areas.js')).href);
    const requested = [];
    const catalog = await loadDiveSiteCatalog({load: async relative => {
      requested.push(relative);
      return JSON.parse(fs.readFileSync(path.join(output, relative), 'utf8'));
    }});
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
