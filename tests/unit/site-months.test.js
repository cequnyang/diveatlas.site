'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const months = require('../../js/site-months.js');
const header = require('../../js/popup-header.js');
const build = require('../../tools/build_site_monthly_ratings.js');

// The environmental data is not in the repository, so the shards are checked
// against the committed ratings file, which records the data it was sampled from,
// and against the catalog. Sites without a static page are in the shards alone:
// for them the test can check that they are there, and the data version.
const STALE = 'datasets/site-months/ does not match datasets/dive-site-monthly-ratings.json.gz; run: npm run ratings:monthly -- --shards';
const ratings = build.readRatings();
const files = build.shardFiles(ratings, build.readExtras(ratings));

test('the shards are those of the committed ratings file', () => {
  assert.ok(ratings.conditions && ratings.conditionsVersions, 'The ratings file has no conditions; run: npm run ratings:monthly');
  assert.deepEqual(fs.readdirSync(build.SHARDS).sort(), Object.keys(files).sort(), STALE);
  for (const [name, content] of Object.entries(files)) {
    // Git may check the file out with CRLF.
    assert.equal(fs.readFileSync(path.join(build.SHARDS, name), 'utf8').replace(/\r\n/g, '\n'), content, STALE);
  }
  assert.equal(months.DATA_VERSION, `?v=${build.dataVersion(files)}`, STALE);
});

test('every catalog site is in the shards', () => {
  const listed = new Set(Object.values(files).flatMap(content => {
    const shard = JSON.parse(content);
    return [...Object.keys(shard.sites), ...shard.none];
  }));
  const missing = [...build.catalogSites().keys()].filter(siteId => !listed.has(build.siteKey(siteId)));
  assert.deepEqual(missing.slice(0, 5), [],
    `${missing.length} catalog sites are not in datasets/site-months/; run: npm run ratings:monthly`);
});

test('a shard gives back every rated site\'s scores and source values', () => {
  const shards = new Map(Object.entries(files).map(([name, content]) => [name.slice(0, 2), JSON.parse(content)]));
  for (const [siteId, entry] of Object.entries(ratings.sites)) {
    const data = months.decode(shards.get(siteId.slice(0, 2).toLowerCase()), siteId);
    assert.deepEqual(data.scores, entry.slice(2), siteId);
    const codes = ratings.conditions[siteId];
    ['temperature', 'clarity', 'waves'].forEach((key, index) => {
      assert.deepEqual(data[key], codes.slice(index * 12, index * 12 + 12)
        .map(code => code == null ? null : code * ratings.conditionsScales[index]), `${siteId} ${key}`);
    });
  }
});

test('shards stay small', () => {
  const sizes = Object.values(files).map(content => zlib.gzipSync(content, { level: 9 }).length);
  assert.ok(sizes.reduce((sum, size) => sum + size, 0) / sizes.length <= 5120);
});

test('a missing value stays missing and an unlisted site has none', () => {
  const shard = { thresholds: ratings.thresholds, scales: [0.01, 0.5, 0.01], sites: {
    '01234567-89ab': [90, -5, null, 1, ...Array(8).fill(0), 2900, null, -100, ...Array(9).fill(0), ...Array(24).fill(null)] } };
  const data = months.decode(shard, '01234567-89AB-cdef-0000-000000000000');
  assert.deepEqual(data.scores.slice(0, 4), [90, 85, null, 86]);
  assert.deepEqual(data.temperature.slice(0, 3), [29, null, 28]);
  assert.ok(data.clarity.every(value => value === null));
  assert.equal(months.decode(shard, 'ffffffff-ffff-0000-0000-000000000000'), null);
});

const yearOf = siteId => ratings.sites[siteId].slice(2);
const strongest = 'excellent', second = 'good', third = 'fair', least = 'challenging';

test('each month is shaded by how near it comes to the site\'s best', () => {
  // Mike's Point: 93 from December to April, 90 in May and November, 87 from June to October.
  const mikes = yearOf('7acd8a36-75a2-46d8-82ec-74a0144001ec');
  assert.deepEqual(months.shades(mikes), [strongest, strongest, strongest, strongest, second,
    third, third, third, third, third, second, strongest]);
  assert.equal(months.bestMonths(mikes), 0b100000001111);
  assert.deepEqual(months.shades([90, 88, 87, 85, 84, 80, 79, null, 90, 90, 90, 90]),
    [strongest, strongest, second, second, third, third, least, null, strongest, strongest, strongest, strongest]);
});

test('a flat year stands alike and names no best months', () => {
  const flat = [93, 93, 96, 96, 96, 96, 93, 96, 96, 93, 92, 93];
  assert.deepEqual(months.shades(flat), Array(12).fill(strongest));
  assert.equal(months.bestMonths(flat), 0);
  assert.notEqual(months.bestMonths([96, 91, ...Array(10).fill(96)]), 0);
});

test('a strong season and a southern one', () => {
  // Liburna, off Italy: summer. Aliwal Shoal, South Africa: the southern summer and autumn.
  assert.equal(months.bestMonths(yearOf('03dc4931-91b3-44a8-893e-8c7e6a0280f2')), 0b000011000000);
  assert.equal(months.bestMonths(yearOf('00964b0c-90d7-4b2c-af0a-087dc17ac7ab')), 0b000000000111);
});

test('months show their initials', () => {
  assert.deepEqual(months.initials('en'), 'JFMAMJJASOND'.split(''));
  assert.deepEqual(months.initials('zh-CN').slice(0, 3), ['1', '2', '3']);
  for (const lang of ['de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pt', 'ru', 'sv']) {
    assert.ok(months.initials(lang).every(name => /^(\d{1,2}|\P{Nd})$/u.test(name)), lang);
  }
});

test('conditions leave a missing value out with its separator', () => {
  assert.equal(header.conditionsText('29 °C', '15 m', '0.2 m', 'en'), '29 °C · 15 m clarity · 0.2 m waves');
  assert.equal(header.conditionsText('', '15 m', '', 'en'), '15 m clarity');
  assert.equal(header.conditionsText('29 °C', '', '0.2 m', 'de'), '29 °C · Wellen 0.2 m');
  assert.equal(header.conditionsText('', '', '', 'en'), '');
});
