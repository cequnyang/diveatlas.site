const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const files = dir => fs.readdirSync(path.join(root, dir), { recursive: true })
  .map(name => path.join(dir, name)).filter(name => /\.(js|py)$/.test(name));

// A second version of this stylesheet swaps a cached old copy onto the page.
test('every reference to the dive-site page stylesheet has one version', () => {
  const versions = new Map();
  for (const file of [...files('js'), ...files('tools'), 'dive-site.html']) {
    for (const line of fs.readFileSync(path.join(root, file), 'utf8').split('\n')) {
      if (!/dive-site-cinematic-pilot\\?\.css/.test(line)) continue;
      for (const match of line.matchAll(/\?v=(\d+)/g)) {
        if (line.includes('.js?v=')) continue;
        versions.set(match[1], [...(versions.get(match[1]) || []), file]);
      }
    }
  }
  assert.equal(versions.size, 1, JSON.stringify([...versions]));
});

test('seo.css imports the liquid glass the map loads', () => {
  const version = file => fs.readFileSync(path.join(root, file), 'utf8').match(/liquid-glass\.css\?v=(\d+)/)[1];
  assert.equal(version('assets/seo.css'), version('index.html'));
});
