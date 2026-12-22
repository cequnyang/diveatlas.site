'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DETAIL_RECORD_PATH, releaseBaseFromConfig } = require('../../tools/test_site_release_base');

test('dive-site detail records fall back to the live release, nothing else does', () => {
  const id = '8dd959b6-ffa7-411d-b8f9-1cdd0fd61fc1';
  assert.ok(DETAIL_RECORD_PATH.test(`data/dive-site-details/v1/${id}.json`));
  assert.ok(DETAIL_RECORD_PATH.test('data/dive-site-details/v2/recommendations-0003.json'));
  // A prefixed page id is resolved to its bare UUID before the fetch.
  assert.ok(!DETAIL_RECORD_PATH.test(`data/dive-site-details/v1/crossover-${id}.json`));
  assert.ok(!DETAIL_RECORD_PATH.test('data/coral_records_snapshot.js'));
  assert.ok(!DETAIL_RECORD_PATH.test(`data/dive-site-details/v1/../${id}.json`));
});

test('release base is read from the deployed config and must be a clean HTTPS directory URL', () => {
  const line = value => `// x\nwindow.DIVEATLAS_DATA_ASSET_BASE_URL = ${value};\n`;
  assert.equal(releaseBaseFromConfig(line('"https://assets.example.com/releases/r1/"')).href,
    'https://assets.example.com/releases/r1/');
  for (const bad of ['null', '"http://assets.example.com/r/"', '"https://assets.example.com/r"',
    '"https://u:p@assets.example.com/r/"', '"https://assets.example.com/r/?x=1"']) {
    assert.equal(releaseBaseFromConfig(line(bad)), null, bad);
  }
});
