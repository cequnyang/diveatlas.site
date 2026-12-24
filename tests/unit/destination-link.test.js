'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const links = require('../../js/destination-link.js');
const areaSearch = require('../../js/area-search.js');

const root = path.resolve(__dirname, '../..');
const index = JSON.parse(fs.readFileSync(path.join(root, 'regions/destination-index.json'), 'utf8'));

test('index entries point at committed destination pages and use the lookup key', () => {
  const entries = Object.entries(index.destinations);
  assert.ok(entries.length > 400);
  for (const [key, entry] of entries) {
    assert.ok(fs.existsSync(path.join(root, 'regions', entry.p, 'index.html')), entry.p);
    assert.equal(key, links.keyOf(...key.split('|')), key);
    assert.ok(entry.s >= 3 && Number.isFinite(entry.x) && Number.isFinite(entry.y));
    assert.ok(!entry.sp || entry.sp.length <= 3);
    for (const slug of entry.sp || []) assert.ok(fs.existsSync(path.join(root, 'species', slug, 'index.html')), slug);
  }
});

test('index stays small', () => {
  assert.ok(fs.statSync(path.join(root, 'regions/destination-index.json')).size < 90000);
});

test('area outlines are short, close to their destination and mostly present', () => {
  const entries = Object.values(index.destinations);
  assert.ok(entries.filter(entry => entry.h).length > entries.length * 0.9);
  for (const entry of entries.filter(entry => entry.h)) {
    assert.ok(entry.h.length % 2 === 0 && entry.h.length >= 8 && entry.h.length <= 24 && entry.h.every(Number.isInteger), entry.p);
    let lat = Math.round(entry.y * 100);
    for (let i = 0; i < entry.h.length; i += 2) {
      lat += entry.h[i];
      assert.ok(Math.abs(lat / 100 - entry.y) < 20, entry.p);
    }
  }
});

test('lookup matches country and region the way the map names them', async () => {
  global.fetch = async () => ({ ok: true, json: async () => index });
  await links.load();
  const hit = links.find('Mexico', 'La Paz Sea of Cortez');
  assert.equal(hit?.href, '/regions/mexico/la-paz-sea-of-cortez/');
  assert.equal(links.find('Vlorë'.toUpperCase() && 'Albania', 'VLORE')?.href, '/regions/albania/vlore/');
  assert.equal(links.find('Mexico', 'Nowhere Bay'), null);
  assert.equal(links.find('', ''), null);
  // A place recorded under another country spelling links to the page it was folded into.
  assert.equal(links.find('United States of America', 'California')?.href, '/regions/united-states/california/');
  assert.equal(links.find('Netherlands', 'Curaçao')?.href, '/regions/curacao/curacao/');
});

test('area search regions resolve through the same key', () => {
  const areas = areaSearch.build([['A', 1, 1, 0, 0, 0, 0, 0, 0, 'Albania', 'Vlorë', 0, 'x']], {});
  const region = areas.find(area => area.type === 'region');
  assert.equal(links.keyOf(region.country, region.name) in index.destinations, true);
});

test('the location link names the destination; the property row lists its best months only', () => {
  const entry = { n: 'Region', href: '/regions/c/r/', sp: ['a-b', 'c', 'd'], m: 0b100000000011 };
  const link = links.locationLink(entry, { lang: 'en' });
  assert.match(link, /^<a class="dive-popup-location__destination" href="\/regions\/c\/r\/" data-ui-action="destination_from_popup" aria-label="Open Region guide"><span>Region<\/span><\/a>$/);
  // The visible wording is the popup's short one; Share keeps the full label.
  assert.equal(links.bestLine(entry, { lang: 'en', short: 'Best Dec–Feb' }),
    '<div class="dive-popup-location dive-popup-best" data-share="Best months: Dec–Feb">Best Dec–Feb</div>');
  assert.equal(links.bestLine({ n: 'R', href: '/regions/c/r/' }, { lang: 'en', short: '' }), '');
});

test('all page languages have every string', () => {
  for (const lang of ['en', 'zh', 'zh-TW', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ko', 'nl', 'sv', 'no', 'id']) {
    const t = links.text(lang);
    for (const key of ['guide', 'open', 'destination', 'species', 'best', 'labelLine', 'count', 'places']) assert.ok(t[key], `${lang}.${key}`);
    // The destination popup links to the guide by its name: there is no separate button text.
    assert.equal(t.openGuide, undefined, lang);
    assert.ok(t.open.includes('{name}'), lang);
    assert.ok(t.labelLine.includes('{count}') && t.count.includes('{count}'), lang);
    assert.notEqual(links.text('xx'), undefined);
  }
});

test('every language can name the way back to a list', () => {
  for (const lang of ['en', 'zh', 'zh-TW', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ko', 'nl', 'sv', 'no', 'id']) {
    assert.match(links.text(lang).back, /\{title\}/, lang);
  }
});
