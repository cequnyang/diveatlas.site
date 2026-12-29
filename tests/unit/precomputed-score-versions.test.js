'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scoringInputsVersion, FILES } = require('../../tools/scoring_inputs_version.js');
const parity = require('../../tools/check_precomputed_score_parity.js');

const ROOT = path.resolve(__dirname, '..', '..');

test('the committed card and shards carry the version the scoring files hash to', () => {
  const current = scoringInputsVersion(ROOT);
  const card = fs.readFileSync(path.join(ROOT, 'js', 'dive-site-rating-card.js'), 'utf8');
  assert.equal(/const INPUTS_VERSION = '([0-9a-f]{16})';/.exec(card)?.[1], current,
    'js/dive-site-rating-card.js is stamped for other scoring code; run: npm run ratings:monthly -- --shards');
  for (let index = 0; index < 256; index += 1) {
    const shard = JSON.parse(fs.readFileSync(path.join(ROOT, 'datasets', 'site-months', `${index.toString(16).padStart(2, '0')}.json`), 'utf8'));
    assert.equal(shard.inputsVersion, current, `shard ${index} is stamped for other scoring code; run: npm run ratings:monthly -- --shards`);
  }
});

test('a change to any scoring file changes the version, and to nothing else does not', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'inputs-'));
  try {
    for (const name of FILES) {
      fs.mkdirSync(path.dirname(path.join(copy, name)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, name), path.join(copy, name));
    }
    const original = scoringInputsVersion(copy);
    assert.equal(original, scoringInputsVersion(ROOT));
    for (const name of FILES) {
      const file = path.join(copy, name);
      const bytes = fs.readFileSync(file);
      fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from(name.endsWith('.js') ? '\n// changed\n' : [0])]));
      assert.notEqual(scoringInputsVersion(copy), original, name);
      fs.writeFileSync(file, bytes);
      assert.equal(scoringInputsVersion(copy), original, `${name} restored`);
    }
    // Windows line endings are the same source.
    const file = path.join(copy, 'js', 'site-score-precomputed.js');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    assert.equal(scoringInputsVersion(copy), original);
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
});

// A built site in miniature: pages with a rating card, as tools/prepare_pages.py writes them.
function builtSite(options = {}) {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
  const sites = options.sites ?? 120;
  for (let index = 0; index < sites; index += 1) {
    const slug = `site-${index}`;
    fs.mkdirSync(path.join(site, 'dive-sites', slug), { recursive: true });
    const quadrant = index % 4;
    const lat = (quadrant < 2 ? 1 : -1) * (10 + index / 10);
    // Every fifth site is at the date line.
    const lng = (quadrant % 2 ? 1 : -1) * (index % 5 === 4 ? 179.5 : 20 + index / 10);
    const none = index % 6 === 0;
    const id = `${index.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
    const card = options.card ? options.card({ lat, lng, none }) : `<section class="site-photo-gallery-rating" data-rating-lat="${lat.toFixed(6)}" `
      + `data-rating-lng="${lng.toFixed(6)}" data-rating-months="${none ? ',,,,,,,,,,,' : '70,70,70,70,70,70,70,70,70,70,70,70'}" `
      + 'data-rating-data-version="d" aria-label="Rating"></section>';
    fs.writeFileSync(path.join(site, 'dive-sites', slug, 'index.html'),
      `<main class="detail-page" data-site-id="${id}"><h1>${slug}</h1>${card}</main>`);
  }
  return site;
}

test('a built site with scores on its cards gives a sample that reaches every minimum', () => {
  const site = builtSite();
  try {
    const { sample, counts } = parity.samplePages(site, 7);
    assert.ok(sample.length >= parity.MINIMUM_SITES);
    for (const [group, minimum] of Object.entries(parity.MINIMUMS)) assert.ok(counts[group] >= minimum, group);
  } finally { fs.rmSync(site, { recursive: true, force: true }); }
});

test('a page structure the check cannot read is an error, not a pass', () => {
  const site = builtSite({ card: () => '<section class="site-photo-gallery-rating" aria-label="Rating"></section>' });
  try { assert.throws(() => parity.samplePages(site), /carry precomputed scores/); }
  finally { fs.rmSync(site, { recursive: true, force: true }); }
});

test('a site with no pages is an error', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
  fs.mkdirSync(path.join(site, 'dive-sites'));
  try { assert.throws(() => parity.samplePages(site), /no dive-site pages/); }
  finally { fs.rmSync(site, { recursive: true, force: true }); }
});

test('a sample group that is too small is an error', () => {
  const site = builtSite({ sites: 12 });
  try { assert.throws(() => parity.samplePages(site), /at least \d+ (are|is) needed/); }
  finally { fs.rmSync(site, { recursive: true, force: true }); }
});

test('a run that skipped a page type or a group has not checked enough', () => {
  const groups = Object.keys(parity.MINIMUMS);
  const full = [];
  for (const group of groups) for (let index = 0; index < parity.MINIMUMS[group]; index += 1) for (const shared of [false, true]) full.push({ group, shared });
  const sample = Array.from({ length: parity.MINIMUM_SITES }, (_, index) => ({ slug: `s${index}` }));
  const padded = [...full, ...Array.from({ length: parity.MINIMUM_SITES * 2 }, () => ({ group: 'north east', shared: false })),
    ...Array.from({ length: parity.MINIMUM_SITES * 2 }, () => ({ group: 'north east', shared: true }))];
  assert.doesNotThrow(() => parity.assertChecked(padded, [], sample));
  assert.throws(() => parity.assertChecked(padded.filter(row => !row.shared), [], sample), /shared-page comparisons/);
  assert.throws(() => parity.assertChecked(padded.filter(row => row.shared), [], sample), /built-page comparisons/);
  assert.throws(() => parity.assertChecked(padded.filter(row => row.group !== 'no score'), [], sample), /no score/);
  assert.throws(() => parity.assertChecked([], [], sample), /comparisons/);
});
