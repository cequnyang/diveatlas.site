'use strict';
// UI icons come from one sprite. These checks keep new ones from being pasted
// inline and keep the sprite's ?v= from going stale.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sprite = read('assets/icons.svg').replace(/\r\n/g, '\n');
const version = crypto.createHash('sha256').update(sprite).digest('hex').slice(0, 10);
const symbols = new Set([...sprite.matchAll(/<symbol id="([^"]+)" viewBox="0 0 24 24">/g)].map(match => match[1]));

const pages = ['index.html', 'dive-site.html', 'dive-log/index.html', 'compare/index.html'];
const scripts = ['icons', 'dive-log', 'dive-photo-preview', 'dive-site-cinematic-pilot', 'dive-site-detail', 'life-list',
  'map-app', 'map-welcome', 'offline-support', 'saved-trips', 'saved-trips-page', 'search-results-menu', 'share-dialog',
  'site-header'].map(name => `js/${name}.js`);

// Inline <svg> that is not a UI icon, by what its opening tag says.
const ALLOWED = [
  /class="share-mark|viewBox="0 0 24 24"><(path|rect|circle) class="share-mark"/, // brand logos in share buttons
  /class="layer-symbol/, // layer legend swatches
  /viewBox="0 0 28 20"/, // the current-flow legend drawing
  /class="(month-chart|temperature-profile-chart|tide-popup-chart|coral-heat-stress-history-chart)/ // charts
];

// The map page repeats the symbols of its first-paint icons inline.
const HOLDER = /<svg class="icon-inline-symbols"[^>]*>([\s\S]*?)<\/svg>/;
const shapes = markup => markup.replace(/>\s+</g, '><').trim();

test('inline symbols are the sprite\'s own, and each one is used', () => {
  const index = read('index.html');
  const holder = index.match(HOLDER);
  assert.ok(holder, 'index.html: no inline symbol holder');
  const inline = [...holder[1].matchAll(/<symbol id="icon-([a-z0-9-]+)"[^>]*>[\s\S]*?<\/symbol>/g)];
  assert.strictEqual(inline.length, (holder[1].match(/<symbol/g) || []).length, 'every inline symbol id starts with icon-');
  const used = new Set([...index.matchAll(/<use href="#icon-([a-z0-9-]+)"/g)].map(match => match[1]));
  for (const [markup, name] of inline) {
    const own = sprite.match(new RegExp(`<symbol id="${name}" [\\s\\S]*?</symbol>`));
    assert.ok(own, `assets/icons.svg has no icon ${name}`);
    assert.strictEqual(shapes(markup.replace(`id="icon-${name}"`, `id="${name}"`)), shapes(own[0]), `index.html: copy ${name} from the sprite again`);
    assert.ok(used.has(name), `index.html: nothing uses #icon-${name}`);
    used.delete(name);
  }
  assert.deepStrictEqual([...used], [], 'index.html: #icon- references without an inline symbol');
});

test('covered files paste no inline icons', () => {
  for (const file of [...pages, ...scripts]) {
    const found = [...read(file).replace(HOLDER, '').matchAll(/<svg\b[^>]*>(?:\s*<(?:path|rect|circle)\b[^>]*>)?/g)]
      .map(match => match[0])
      .filter(tag => !/^<svg class="icon icon--/.test(tag) && !ALLOWED.some(allowed => allowed.test(tag)));
    assert.deepStrictEqual(found, [], `${file}: use assets/icons.svg (see js/icons.js)`);
  }
});

test('every icon reference has the sprite\'s current version and an existing symbol', () => {
  let count = 0;
  for (const file of [...pages, ...scripts, 'contributions/index.html', 'tools/site_header_assets.py', 'tools/static_icon_swaps.json']) {
    const source = read(file).replace(/\\"/g, '"');
    for (const [, used] of source.matchAll(/icons\.svg\?v=([0-9a-f]+)/g)) {
      assert.strictEqual(used, version, `${file}: the sprite changed, set ?v=${version}`);
      count += 1;
    }
    for (const [, name] of source.matchAll(/icons\.svg\?v=[0-9a-f]+#([a-z0-9-]+)/g)) assert.ok(symbols.has(name), `${file}: no icon ${name}`);
    for (const [, name] of source.matchAll(/DiveAtlasIcon\('([a-z0-9-]+)'/g)) assert.ok(symbols.has(name), `${file}: no icon ${name}`);
    for (const [tag] of source.matchAll(/<svg class="icon [^>]*>/g)) assert.match(tag, /^<svg class="icon icon--(16|20|24|\$\{size\})[ "$]/, `${file}: ${tag}`);
  }
  assert.ok(count > 40);
});
