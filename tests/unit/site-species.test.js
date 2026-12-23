'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const species = require('../../js/site-species.js');

const root = path.resolve(__dirname, '../..');
const source = { fetched: '2026-12-19', year: '2005', radius_km: 10 };
const photo = { src: 'https://upload.wikimedia.org/a.jpg?x=1&y=2', width: 500, height: 333, title: `Ray "A" <b>'s`,
  creator: 'A & B', source_page: 'https://commons.wikimedia.org/wiki/File:A.jpg', license: 'CC BY 4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0' };
const index = { species: {
  one: { name: `Diver's ray`, photo }, two: { name: 'Two & co' }, three: { name: 'Three', photo: { ...photo, license_url: '' } },
  four: { name: 'Four', photo }, five: { name: 'Five', photo },
} };
const entries = [['one', 1234, [11, 12, 1], 0b110000000001], ['two', 26, 0, 4095], ['three', 17], ['four', 9, [3, 5, 6], 4095], ['five', 5, null, 7], ['gone', 5]];

function python(items) {
  const code = 'import json,sys; sys.path.insert(0, "tools"); from detail_page_extras import species_section; '
    + 'data = json.load(sys.stdin); sys.stdout.reconfigure(encoding="utf-8", newline=""); '
    + 'sys.stdout.write(species_section(data["source"], [(i["slug"], i["species"], i["days"], i["season"], i["months"]) for i in data["items"]]))';
  return execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code],
    { cwd: root, input: JSON.stringify({ source, items }), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
}

test('the live page writes the same markup as the static page build', () => {
  for (const count of [1, 3, 6]) {
    const items = species.sectionItems(index, entries.slice(0, count));
    assert.equal(species.sectionMarkup(source, items), python(items));
  }
});

test('four species show first and the rest go under More species', () => {
  const markup = species.sectionMarkup(source, species.sectionItems(index, entries));
  assert.match(markup, /data-species-columns="4"/);
  const [shown, more] = markup.split('<details class="site-disclosure site-species-more">');
  assert.equal(shown.split('class="site-species-item"').length - 1, 4);
  assert.equal(more.split('class="site-species-item"').length - 1, 1);
  assert.doesNotMatch(markup, /\/species\/gone\//);
});

test('the month strip marks recorded and busiest months, and older shards go without it', () => {
  const markup = species.sectionMarkup(source, species.sectionItems(index, entries));
  const cards = markup.split('<li class="site-species-item">').slice(1);
  assert.equal(cards[0].match(/data-state="busiest"/g).length, 3);
  assert.equal(cards[0].match(/data-state="none"/g).length, 9);
  assert.match(cards[0], /aria-label="Recorded in: November–January\. Most sightings: November–January"/);
  assert.match(cards[1], /data-state="recorded"/);
  assert.doesNotMatch(cards[1], /data-state="busiest"/);
  assert.doesNotMatch(cards[2], /site-species-months/);
  assert.match(cards[3], />Recorded all year, most in March and May–June</);
  assert.doesNotMatch(cards[4], /site-species-item__season/);
  assert.equal(markup.split('class="monthly-conditions-legend ').length, 2);
  const old = species.sectionMarkup(source, species.sectionItems(index, [['one', 12, [3]], ['two', 9, 0]]));
  assert.doesNotMatch(old, /site-species-months|site-species-legend/);
});

test('month ranges wrap the year', () => {
  assert.equal(species.monthRanges([12, 1, 2]), 'December–February');
  assert.equal(species.monthRanges([3, 5, 6]), 'March and May–June');
});
