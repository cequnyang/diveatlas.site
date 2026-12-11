#!/usr/bin/env node
// Copies the pinned map libraries from node_modules into vendor/, which the
// site serves itself instead of loading them from unpkg. Run after changing
// their versions in package.json (then update the vendor/ paths in
// index.html, js/dive-log-page.js, js/share-poster.js and dive-log/index.html).
//   npm install && node tools/vendor_map_libraries.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LIBRARIES = [
  { name: 'leaflet', files: ['dist/leaflet.js', 'dist/leaflet.css', 'dist/images'] },
  { name: 'maplibre-gl', files: ['dist/maplibre-gl.js', 'dist/maplibre-gl.css'] },
  { name: '@maplibre/maplibre-gl-leaflet', files: ['leaflet-maplibre-gl.js'] }
];

function vendorFiles() {
  const pairs = [];
  for (const library of LIBRARIES) {
    const packageDir = path.join(ROOT, 'node_modules', library.name);
    const { version } = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
    const target = path.join(ROOT, 'vendor', `${library.name.split('/').pop()}@${version}`);
    for (const file of library.files) {
      const source = path.join(packageDir, file);
      const entries = fs.statSync(source).isDirectory()
        ? fs.readdirSync(source).map(name => [path.join(source, name), path.join(target, path.basename(file), name)])
        : [[source, path.join(target, path.basename(file))]];
      pairs.push(...entries);
    }
  }
  return pairs;
}

if (require.main === module) {
  for (const [source, target] of vendorFiles()) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    console.log(path.relative(ROOT, target));
  }
}

module.exports = { vendorFiles };
