'use strict';

// The map app runs from js/map-app.js rather than inline in index.html, so it
// is cached and compiled once. It must still run where the inline script ran,
// after the libraries and data scripts, and the Pages build must name its
// content so a new page never pairs with an old cached copy.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {spawnSync} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const tag = '<script src="js/map-app.js"></script>';

test('index.html loads the map app once, after the scripts it uses', () => {
  assert.equal(html.split(tag).length - 1, 1);
  const app = html.indexOf(tag);
  for (const dependency of ['/vendor/leaflet@', '/vendor/maplibre-gl@', 'js/area-search.js', 'js/data-assets.js']) {
    const position = html.indexOf(dependency);
    assert.ok(position > 0 && position < app, `${dependency} loads before the app`);
  }
  // The app is a plain script, as the inline one was: no defer, async or module.
  assert.doesNotMatch(tag, /defer|async|module/);
  assert.ok(!html.includes('const INTERACTION_CONTRACT'), 'the map app is back inline');
});

test('the map app imports modules relative to its own folder', () => {
  // import() resolves against js/map-app.js, so './js/x.js' would be /js/js/x.js.
  const app = fs.readFileSync(path.join(root, 'js/map-app.js'), 'utf8');
  const specifiers = [...app.matchAll(/\bimport\(\s*'([^']+)'/g)].map(match => match[1]);
  assert.ok(specifiers.length > 20);
  for (const specifier of specifiers) {
    assert.ok(specifier.startsWith('/') || fs.existsSync(path.join(root, 'js', specifier.split('?')[0])), specifier);
  }
});

test('the Pages build stamps the app and language loader scripts with their content hashes', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'map-app-'));
  try {
    fs.mkdirSync(path.join(output, 'js'));
    fs.writeFileSync(path.join(output, 'index.html'), html);
    for (const name of ['map-app.js', 'map-language.js', 'site-months.js', 'destination-popups.js']) fs.copyFileSync(path.join(root, 'js', name), path.join(output, 'js', name));
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const result = spawnSync(python, ['-c',
      'import sys; from pathlib import Path; sys.path.insert(0, "tools"); import prepare_pages as p; '
      + 'out = Path(sys.argv[1]); p.render_script_versions(out / "index.html", out)', output],
    {cwd: root, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    const built = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
    for (const name of ['map-language.js', 'map-app.js', 'site-months.js', 'destination-popups.js']) {
      const version = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'js', name))).digest('hex').slice(0, 16);
      assert.ok(built.includes(`<script src="js/${name}?v=${version}"></script>`), name);
    }
    assert.ok(!built.includes(tag));
  } finally {
    fs.rmSync(output, {recursive: true, force: true});
  }
});
