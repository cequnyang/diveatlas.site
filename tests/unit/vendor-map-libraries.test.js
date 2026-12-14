const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { vendorFiles } = require('../../tools/vendor_map_libraries.js');

const ROOT = path.resolve(__dirname, '../..');

test('vendored map libraries match the versions pinned in package.json', () => {
  for (const [source, target] of vendorFiles()) {
    assert.ok(fs.existsSync(target), `${path.relative(ROOT, target)} is missing: run node tools/vendor_map_libraries.js`);
    assert.ok(fs.readFileSync(source).equals(fs.readFileSync(target)), `${path.relative(ROOT, target)} differs from node_modules`);
  }
});

test('pages load the map libraries from vendor/, not a CDN', () => {
  const pages = ['index.html', 'js/map-app.js', 'dive-log/index.html', 'js/dive-log-page.js', 'js/share-poster.js'];
  for (const page of pages) {
    const text = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.doesNotMatch(text, /https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/[^"'\s]*(leaflet|maplibre)/, page);
    for (const [, ref] of text.matchAll(/["'(]\/?(vendor\/[^"'?)\s]+)/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, ref)), `${page} refers to missing ${ref}`);
    }
  }
});
