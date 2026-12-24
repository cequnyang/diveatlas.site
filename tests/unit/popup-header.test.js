'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const header = require('../../js/popup-header.js');

const LANGUAGES = ['en', 'zh', 'zh-TW', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ko', 'nl', 'sv', 'no', 'id'];
const label = value => value;

test('neighbouring levels join as a range, others are listed', () => {
  assert.equal(header.levels('Beginner | Advanced | Expert', label, ', '), 'Beginner–Expert');
  assert.equal(header.levels('Advanced | Expert', label, ', '), 'Advanced–Expert');
  assert.equal(header.levels('Beginner | Expert', label, ', '), 'Beginner, Expert');
  assert.equal(header.levels('Beginner', label, ', '), 'Beginner');
  assert.equal(header.levels('', label, ', '), '');
});

test('the name keeps its chevron on the line of its last word, and is escaped', () => {
  assert.equal(header.titleMarkup('Mike Point'),
    'Mike <span class="dive-popup-title-end">Point<i class="dive-popup-chevron" aria-hidden="true"></i></span>');
  assert.match(header.titleMarkup('<b> x'), /&lt;b&gt; <span/);
  assert.match(header.titleMarkup('蓝洞潜水点'), /蓝洞潜<span class="dive-popup-title-end">水点</);
});

test('every page language has the rating and best-months wording', () => {
  for (const lang of LANGUAGES) {
    assert.match(header.ratingText('L', 12, lang), /L/, lang);
    assert.doesNotMatch(header.ratingText('L', 12, lang), /\{|undefined/, lang);
    assert.match(header.bestText('Nov–May', lang), /Nov–May/, lang);
    assert.equal(header.bestText('', lang), '', lang);
  }
});

// The committed description files must be what the builder writes: each site in the file of its
// id's last digit, and no language without the English list's sites.
test('description files hold each site once, in its own shard, for every language', () => {
  const root = path.resolve(__dirname, '../../datasets/site-descriptions');
  const ids = lang => fs.readdirSync(path.join(root, lang)).sort().flatMap(file => {
    const entries = JSON.parse(fs.readFileSync(path.join(root, lang, file), 'utf8'));
    for (const [id, value] of Object.entries(entries)) {
      assert.equal(id.slice(-1), file[0], `${lang}/${file}: ${id}`);
      const text = Array.isArray(value) ? value[0] : value;
      assert.ok(typeof text === 'string' && text.length >= 6, `${lang}/${file}: ${id}`);
    }
    return Object.keys(entries);
  });
  const english = ids('en').sort();
  assert.ok(english.length > 1000);
  for (const lang of fs.readdirSync(root)) assert.deepEqual(ids(lang).sort(), english, lang);
});

test('the two link labels exist in every language', () => {
  for (const lang of ['en', 'zh', 'zh-TW', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ko', 'nl', 'sv', 'no', 'id']) {
    const { details, allMonths } = header.moreText(lang);
    assert.ok(details && allMonths, lang);
    if (lang !== 'en') assert.notEqual(allMonths, header.moreText('en').allMonths, lang);
  }
  assert.equal(header.moreText('de-AT').allMonths, 'Alle Monate');
  assert.equal(header.moreMarkup('<b>'), '&lt;b&gt;<i class="dive-popup-chevron" aria-hidden="true"></i>');
});
