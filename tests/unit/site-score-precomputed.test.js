'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const precomputed = require('../../js/site-score-precomputed.js');
const months = require('../../js/site-months.js');
const outlook = require('../../js/dive-experience-outlook-map.js');

const BANDS = { excellent: 85, good: 70, fair: 55 };
const INPUTS = '0123456789abcdef';
const manifest = { dataVersion: 'sha256-aaa', scoringVersion: 'dive-experience-v5', scoring: { overallThresholds: BANDS } };
const location = { lat: 28.5723, lng: 34.5375 };
const YEAR = [60, 61, 70, 71, 84, 85, 86, null, 90, 55, 54, 0];
const record = (changes = {}) => ({
  outlookDataVersion: 'sha256-aaa', scoringVersion: 'dive-experience-v5', inputsVersion: INPUTS, thresholds: { ...BANDS },
  scores: [...YEAR], coordinates: [28572300, 34537500], ...changes
});

test('a record that agrees with the manifest and the place gives the month\'s score and its band', () => {
  assert.deepEqual(precomputed.decide(record(), manifest, location, 1, INPUTS), { state: 'ready', score: 60, label: 'Fair' });
  assert.deepEqual(precomputed.decide(record(), manifest, location, 6, INPUTS), { state: 'ready', score: 85, label: 'Excellent' });
});

test('the month decides which of the twelve scores is shown', () => {
  const shown = Array.from({ length: 12 }, (_, index) => precomputed.decide(record(), manifest, location, index + 1, INPUTS));
  assert.deepEqual(shown.map(result => result.state === 'ready' ? result.score : null), YEAR);
  assert.equal(shown[7].state, 'unavailable');
});

test('a site with no score in any month is unavailable, not unknown', () => {
  const none = record({ scores: Array(12).fill(null) });
  for (let month = 1; month <= 12; month += 1) assert.deepEqual(precomputed.decide(none, manifest, location, month, INPUTS), { state: 'unavailable' });
});

test('a different data version or scoring version falls back to the grid', () => {
  assert.equal(precomputed.decide(record({ outlookDataVersion: 'sha256-bbb' }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ scoringVersion: 'dive-experience-v6' }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ outlookDataVersion: '' }), { ...manifest, dataVersion: '' }, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ scoringVersion: undefined }), manifest, location, 1, INPUTS), null);
});

test('different score bands fall back to the grid', () => {
  const moved = { ...manifest, scoring: { overallThresholds: { ...BANDS, good: 72 } } };
  assert.equal(precomputed.decide(record(), moved, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ thresholds: undefined }), manifest, location, 1, INPUTS), null);
});

test('a site that is not in the data falls back to the grid', () => {
  assert.equal(precomputed.decide(null, manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(undefined, manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record(), null, location, 1, INPUTS), null);
});

test('coordinates that moved, even by a millionth of a degree, fall back to the grid', () => {
  assert.notEqual(precomputed.decide(record(), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record(), manifest, { lat: 28.572301, lng: 34.5375 }, 1, INPUTS), null);
  assert.equal(precomputed.decide(record(), manifest, { lat: 28.5723, lng: 34.537499 }, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ coordinates: null }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record(), manifest, { lat: NaN, lng: 34.5375 }, 1, INPUTS), null);
});

test('a record that is not twelve whole scores is not used', () => {
  assert.equal(precomputed.decide(record({ scores: YEAR.slice(0, 11) }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ scores: YEAR.map(value => value === 60 ? 60.5 : value) }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ scores: YEAR.map(value => value === 60 ? 101 : value) }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record({ scores: YEAR.map(value => value === 60 ? undefined : value) }), manifest, location, 1, INPUTS), null);
  assert.equal(precomputed.decide(record(), manifest, location, 0, INPUTS), null);
  assert.equal(precomputed.decide(record(), manifest, location, 13, INPUTS), null);
});

test('the bands are named as the outlook module names them', () => {
  for (const bands of [BANDS, { excellent: 90, good: 75, fair: 50 }]) {
    for (let score = 0; score <= 100; score += 1) assert.equal(precomputed.label(score, bands), outlook.scoreLabel(score, bands), `${score}`);
  }
});

const dataset = (changes = {}) => ({
  ratingMonths: '60,61,70,71,84,85,86,,90,55,54,0', ratingDataVersion: 'sha256-aaa', ratingScoringVersion: 'dive-experience-v5', ratingInputsVersion: INPUTS,
  ratingThresholds: '85,70,55', ...changes
});

test('a built page\'s card attributes make a record for the card\'s own coordinates', () => {
  assert.deepEqual(precomputed.fromAttributes(dataset(), location), record());
  assert.equal(precomputed.fromAttributes({}, location), null);
  for (const changes of [{ ratingMonths: '60,61' }, { ratingMonths: '60,61,70,71,84,85,86,,90,55,54,x' }, { ratingDataVersion: '' },
    { ratingScoringVersion: undefined }, { ratingInputsVersion: '' }, { ratingThresholds: '85,70' }]) {
    assert.equal(precomputed.fromAttributes(dataset(changes), location), null, JSON.stringify(changes));
  }
});

// Shards: the record a page reads for a site, rated or not.
const shardFile = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'datasets', 'site-months', name), 'utf8'));

test('a shard gives the record of a rated site and of one with no score', () => {
  const shard = shardFile('00.json');
  const [key] = Object.keys(shard.sites);
  const rated = months.record(shard, `${key}-0000-0000-0000-000000000000`);
  assert.equal(rated.outlookDataVersion, shard.outlookDataVersion);
  assert.equal(rated.scoringVersion, shard.scoringVersion);
  assert.deepEqual(rated.thresholds, shard.thresholds);
  assert.equal(rated.scores.length, 12);
  assert.deepEqual(rated.coordinates, shard.coordinates[key]);
  const [none] = shard.none;
  const unrated = months.record(shard, `${none}-0000-0000-0000-000000000000`);
  assert.deepEqual(unrated.scores, Array(12).fill(null));
  assert.deepEqual(unrated.coordinates, shard.coordinates[none]);
  assert.equal(months.record(shard, 'ffffffff-ffff-0000-0000-000000000000'), null);
});

test('every site in every shard has its coordinates, and the shards carry the data they come from', () => {
  for (let index = 0; index < 256; index += 1) {
    const shard = shardFile(`${index.toString(16).padStart(2, '0')}.json`);
    assert.ok(shard.outlookDataVersion && shard.scoringVersion, 'versions');
    for (const key of [...Object.keys(shard.sites), ...shard.none]) {
      const at = shard.coordinates[key];
      assert.ok(Array.isArray(at) && at.every(Number.isInteger), key);
    }
  }
});

test('a precomputed record is used for a site only at its own coordinates', () => {
  const shard = shardFile('00.json');
  const [key] = Object.keys(shard.sites);
  const found = months.record(shard, `${key}-0000-0000-0000-000000000000`);
  const where = { lat: found.coordinates[0] / 1e6, lng: found.coordinates[1] / 1e6 };
  const current = { dataVersion: found.outlookDataVersion, scoringVersion: found.scoringVersion, scoring: { overallThresholds: found.thresholds } };
  assert.notEqual(precomputed.decide(found, current, where, 6, found.inputsVersion), null);
  assert.equal(precomputed.decide(found, current, { lat: where.lat + 0.01, lng: where.lng }, 6, found.inputsVersion), null);
});

test('scores stamped by other scoring code or land mask than the page script expects are not used, in either direction', () => {
  const OLD = 'aaaaaaaaaaaaaaaa', NEW = 'bbbbbbbbbbbbbbbb';
  // An old page or shard (stamped OLD) with a new script (expects NEW), and a new page with an old script.
  assert.equal(precomputed.decide(record({ inputsVersion: OLD }), manifest, location, 1, NEW), null);
  assert.equal(precomputed.decide(record({ inputsVersion: NEW }), manifest, location, 1, OLD), null);
  assert.notEqual(precomputed.decide(record({ inputsVersion: NEW }), manifest, location, 1, NEW), null);
  // No stamp on either side is not a match.
  assert.equal(precomputed.decide(record({ inputsVersion: undefined }), manifest, location, 1, undefined), null);
  assert.equal(precomputed.decide(record({ inputsVersion: '' }), manifest, location, 1, ''), null);
  assert.equal(precomputed.decide(record(), manifest, location, 1), null);
});
