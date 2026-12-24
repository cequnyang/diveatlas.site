'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const popup = require('../../js/popup-species.js');

const root = path.resolve(__dirname, '../..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, 'datasets/site-species', name), 'utf8'));
const index = read('index.json');
const mikes = '7acd8a36-75a2-46d8-82ec-74a0144001ec';
const items = () => popup.items(index, read('7a.json').sites[mikes]);

test('a site shows all of its own records, those in a busiest month first', () => {
  assert.deepEqual(popup.shown(items(), 12).map(item => item.slug),
    ['peacock-mantis-shrimp', 'humphead-wrasse', 'whitetip-reef-shark', 'bluespotted-ribbontail-ray']);
  assert.deepEqual(popup.shown(items(), 6).map(item => item.slug),
    ['humphead-wrasse', 'peacock-mantis-shrimp', 'whitetip-reef-shark', 'bluespotted-ribbontail-ray']);
  const six = popup.items(index, Object.keys(index.species).slice(0, 6).map(slug => [slug, 1]));
  const html = popup.markup(six, { lang: 'de', month: 1 });
  assert.equal((html.match(/<img src=/g) || []).length, 4);
  assert.equal((html.match(/<img data-src=/g) || []).length, 2);
  assert.match(html, /aria-label="Vorherige Arten"/);
  assert.doesNotMatch(popup.markup(six.slice(0, 3), { lang: 'en', month: 1 }), /__arrow|--scroll/);
  assert.deepEqual(popup.items(index, [['not-a-species', 1]]), []);
});

test('names follow the page language with English as fallback, and the month line only in a busy month', () => {
  const december = popup.markup(items(), { lang: 'en', month: 12 });
  assert.match(december, /Recorded nearby/);
  assert.equal((december.match(/Most in December/g) || []).length, 1);
  assert.equal((december.match(/href="\/species\//g) || []).length, 4);
  assert.match(december, /data-ui-action="species_from_popup"/);
  assert.match(december, /loading="lazy"/);
  assert.doesNotMatch(popup.markup(items(), { lang: 'en', month: 6 }), /Most in/);
  assert.match(popup.markup(items(), { lang: 'de', month: 12 }), /Meist im Dezember/);
  assert.match(december, /aria-hidden="true">Most in Dec<\/span>/);
  assert.match(popup.markup(items(), { lang: 'zh', month: 12 }), /12月最多/);
  const unnamed = [{ slug: 'x', species: { name: 'Xfish' }, season: [] }];
  assert.match(popup.markup(unnamed, { lang: 'de', month: 1 }), /lang="en">Xfish</);
  assert.match(popup.markup(unnamed, { lang: 'en', month: 1 }), /species__list--single/);
  assert.equal(popup.markup([], { lang: 'en', month: 1 }), '');
});

test('thumbnails are the smallest standard width that covers the box at 2x', () => {
  const src = 'https://thumb.wikimedia.org/thumb/a/500px-A.jpg';
  assert.match(popup.thumbnail({ src, width: 500, height: 500 }, 58), /\/250px-/);
  assert.match(popup.thumbnail({ src, width: 500, height: 333 }, 64), /\/250px-/);
  assert.match(popup.thumbnail({ src, width: 500, height: 150 }, 64), /\/500px-/);
  assert.equal(popup.thumbnail({ src: 'https://example.org/a.jpg' }, 64), 'https://example.org/a.jpg');
});

test('credits name author, licence and link for every photo', () => {
  const html = popup.credits(items(), 'en');
  for (const { species } of items()) {
    assert.ok(html.includes(species.photo.creator.replace(/&/g, '&amp;')), species.name);
    assert.ok(html.includes(species.photo.license), species.name);
  }
  assert.match(html, /commons\.wikimedia\.org/);
});

test('every page language has both strings', () => {
  for (const lang of ['en', 'zh', 'zh-TW', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ko', 'nl', 'sv', 'no', 'id']) {
    assert.ok(popup.text(lang).heading, lang);
    assert.match(popup.text(lang).peak, /\{month\}/, lang);
  }
});
