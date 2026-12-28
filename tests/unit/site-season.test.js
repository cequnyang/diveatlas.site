'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const season = require('../../js/site-season.js');

const root = path.resolve(__dirname, '../..');
const thresholds = { excellent: 85, good: 70, fair: 55 };

function python(scores) {
  const code = 'import json,sys; sys.path.insert(0, "tools"); from detail_page_extras import season_section; '
    + 'data = json.load(sys.stdin); sys.stdout.reconfigure(encoding="utf-8", newline=""); '
    + 'sys.stdout.write(season_section(data["scores"], data["thresholds"]))';
  return execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code],
    { cwd: root, input: JSON.stringify({ scores, thresholds }), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
}

test('the live page writes the same markup as the static page build', () => {
  const years = [
    [72, 72, 75, 76, 78, 79, 77, 74, 79, 76, 78, 73],            // a few best months
    [88, 89, 88, 88, 89, 90, 89, 88, 88, 89, 90, 90],            // flat year
    [91, 90, 60, 55, 40, null, null, 52, 70, 85, 89, 92],        // gaps and every band; best months wrap the year
    [30, 31, 30, 30, 32, 31, 30, 30, 31, 30, 30, 31],            // flat and low
  ];
  for (const scores of years) assert.equal(season.sectionMarkup(scores, thresholds), python(scores));
});

test('best months are named in ranges that wrap December into January', () => {
  assert.equal(season.monthRanges([12, 1, 2]), 'December–February');
  assert.equal(season.monthRanges([3, 5, 6]), 'March and May–June');
  assert.equal(season.monthRanges([...Array(12).keys()].map(month => month + 1)), 'all year');
});
