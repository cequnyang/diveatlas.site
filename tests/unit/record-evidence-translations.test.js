const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '../../js', file), 'utf8');

test('every source evidence label exists in every site language', () => {
  const update = read('dive-site-record-evidence.js').split('const update = () => {')[1].split('section._updateEvidenceSummary = update')[0]
    .replace(/includes\('[^']*'\)/g, '');
  const labels = [...update.matchAll(/'([A-Z][^'\n]*(?: [^'\n]*)+|Sources)'/g)].map(match => match[1])
    .filter(text => !text.includes('·') && !text.startsWith('.'));
  labels.push('unresolved records');
  const i18n = read('dive-site-detail-i18n.js');
  const languages = eval(i18n.match(/const languages = (\[[^\]]*\]);/)[1]);
  assert.ok(labels.length >= 6, labels.join(' | '));
  for (const label of labels) {
    const row = i18n.match(new RegExp(`\\[\\s*'${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}',\\s*(\\[[^\\]]*\\])`));
    assert.ok(row, `no row for ${label}`);
    const values = eval(row[1]);
    assert.equal(values.length, languages.length, label);
    assert.ok(values.every(value => value.trim()), label);
  }
});
