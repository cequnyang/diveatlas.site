const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

// index.html's #diveSiteCatalogEarly starts the map catalog's first files
// before the map's scripts arrive; js/dive-site-catalog-areas.js takes them.
const root = path.resolve(__dirname, '../..');
const scriptOf = html => html.match(/<script id="diveSiteCatalogEarly">([\s\S]*?)<\/script>/)[1];
const early = scriptOf(fs.readFileSync(path.join(root, 'index.html'), 'utf8'));

function run({ search = '', saved = null, width = 1440, height = 900, source = early } = {}) {
  const requested = [];
  const window = {
    location: { search }, innerWidth: width, innerHeight: height, URL, URLSearchParams, JSON, Math, Number,
    document: { baseURI: 'http://localhost:8765/' },
    localStorage: { getItem: key => key === 'global-coral-map-view-v1' && saved ? JSON.stringify(saved) : null },
    fetch: url => { requested.push(String(url)); return Promise.resolve({ ok: true, json: async () => ({ url: String(url) }) }); }
  };
  window.window = window;
  vm.runInNewContext(source, window);
  return { requested: requested.map(url => url.replace(/^.*dive-site-catalog\/v1\//, '')), urls: requested, window };
}

test('a first visit or a shared site starts only the area index', () => {
  assert.deepEqual(run().requested, ['index.json']);
  assert.deepEqual(run({ search: '?site=abc&lat=1&lng=2&z=9' }).requested, ['index.json']);
  assert.deepEqual(run({ search: '?lat=-8.4&lng=115.6' }).requested, ['index.json']);
  assert.deepEqual(run({ search: '?g=abcdefghij&z=9' }).requested, ['index.json']);
});

test('a zoomed-out link starts the overview, a closer one its areas', () => {
  assert.deepEqual(run({ search: '?lat=0&lng=120&z=4' }).requested, ['index.json', 'overview.json']);
  assert.deepEqual(run({ search: '?lat=0&lng=120&z=6.4' }).requested, ['index.json', 'overview.json']);
  // The Bali view the map loads from -1_11 alone (checked in production for #59).
  assert.deepEqual(run({ search: '?lat=-8.4&lng=115.6&z=9' }).requested, ['index.json', '-1_11.json']);
  // A view across the antimeridian wraps to the far-west column.
  assert.deepEqual(run({ search: '?lat=-17&lng=179.5&z=9', width: 390, height: 844 }).requested,
    ['index.json', '-2_17.json', '-2_-18.json']);
  // A view across more than 12 areas waits for the whole catalog.
  assert.deepEqual(run({ search: '?lat=0&lng=0&z=7', width: 3000, height: 2000 }).requested, ['index.json']);
});

test('without a link, the saved view decides', () => {
  const bounds = { south: -9.5, west: 114, north: -7.5, east: 117 };
  assert.deepEqual(run({ saved: { zoom: 9, bounds } }).requested, ['index.json', '-1_11.json']);
  assert.deepEqual(run({ saved: { zoom: 3, bounds } }).requested, ['index.json', 'overview.json']);
  assert.deepEqual(run({ search: '?z=9', saved: { zoom: 3, bounds } }).requested, ['index.json']);
});

test('the build points the loader at the R2 release', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-early-'));
  try {
    fs.copyFileSync(path.join(root, 'index.html'), path.join(output, 'index.html'));
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const result = spawnSync(python, ['-c',
      'import sys; from pathlib import Path; sys.path.insert(0, "tools"); import prepare_pages as p; '
      + 'p.render_catalog_early_base(Path(sys.argv[1]) / "index.html", "https://assets.diveatlas.site/releases/r1/")', output],
    { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const built = scriptOf(fs.readFileSync(path.join(output, 'index.html'), 'utf8'));
    assert.deepEqual(run({ search: '?lat=0&lng=120&z=4', source: built }).urls, [
      'https://assets.diveatlas.site/releases/r1/data/dive-site-catalog/v1/index.json',
      'https://assets.diveatlas.site/releases/r1/data/dive-site-catalog/v1/overview.json'
    ]);
  } finally {
    fs.rmSync(output, { recursive: true, force: true });
  }
});

test('the catalog module takes an early response once, and fetches again if it failed', async () => {
  const module = await import(require('node:url').pathToFileURL(path.join(root, 'js/dive-site-catalog-areas.js')).href);
  const fetched = [];
  const overview = { format: 'diveatlas-catalog-overview-v1', lods: [] };
  const started = new Map([['data/dive-site-catalog/v1/overview.json', Promise.resolve(overview)]]);
  globalThis.DiveAtlasCatalogEarly = { take(file) { const response = started.get(file); started.delete(file); return response; } };
  globalThis.fetch = async file => { fetched.push(file); return { ok: true, json: async () => overview }; };
  try {
    assert.equal(await module.loadDiveSiteOverview(), overview);
    assert.deepEqual(fetched, []);
    await module.loadDiveSiteOverview();
    assert.deepEqual(fetched, ['data/dive-site-catalog/v1/overview.json']);
    started.set('data/dive-site-catalog/v1/overview.json', Promise.reject(new Error('offline')));
    assert.equal(await module.loadDiveSiteOverview(), overview);
    assert.equal(fetched.length, 2);
  } finally {
    delete globalThis.DiveAtlasCatalogEarly;
    delete globalThis.fetch;
  }
});
