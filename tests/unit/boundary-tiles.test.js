'use strict';

// The map's region label looks up one boundary cell (assets/boundary-tiles/)
// instead of the two whole boundary files. It must answer as the whole files do.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const zlib = require('node:zlib');
const {spawnSync} = require('node:child_process');
const {pathToFileURL, fileURLToPath} = require('node:url');

const root = path.resolve(__dirname, '../..');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const readGzip = file => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, file))));

test('cell lookups match the whole boundary files at every dive site', async () => {
  const built = spawnSync(python, ['tools/boundary_tiles.py'], {cwd: root, encoding: 'utf8'});
  assert.equal(built.status, 0, built.stderr);
  const requested = [];
  global.fetch = async url => {
    requested.push(url.pathname.split('/').pop() + url.search);
    const file = fileURLToPath(new URL(url.pathname, url));
    return fs.existsSync(file)
      ? new Response(fs.readFileSync(file), {status: 200})
      : new Response('', {status: 404});
  };
  const lookup = await import(pathToFileURL(path.join(root, 'js/country-region-lookup.js')).href);
  const countries = readGzip('datasets/country-boundaries.geojson.gz');
  const zones = readGzip('datasets/maritime-zones-v12.geojson.gz');
  const context = {window: {}};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'datasets/dive-sites.js'), 'utf8'), context);
  const label = result => result && (result.names?.join('/') || `${result.properties?.name}|${result.territory || ''}`) + `:${result.kind}`;
  let compared = 0;
  const differ = [];
  for (const site of context.window.DIVE_SITES_DATA.filter((_, index) => index % 9 === 0)) {
    const point = {lat: site[1], lng: site[2]};
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    const whole = label(lookup.lookupInBoundaries(point, countries, zones));
    const cell = label(await lookup.lookupCountryAtLocation(point));
    if (whole !== cell) differ.push(`${point.lat},${point.lng}: ${whole} vs ${cell}`);
    compared++;
  }
  assert.ok(compared > 1500, `${compared} sites`);
  // Rounding to 4 decimals (about 11 m) may move a point that sits on a border.
  assert.ok(differ.length <= compared / 500, differ.slice(0, 10).join('\n'));
  assert.ok(!requested.some(name => name.includes('geojson')));
  // One header request, at the URL named by the header's content hash.
  const version = require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(root, 'assets/boundary-tiles/index.json'))).digest('hex').slice(0, 16);
  assert.deepEqual(requested.filter(name => name.startsWith('index.json')), [`index.json?v=${version}`]);
});
