const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const packs = require('../../tools/dive_site_name_packs.js');

// The map loads one language's dive-site names (datasets/dive-site-names/<lang>.js)
// instead of the whole datasets/dive-site-name-translations.js. Every name the
// map shows or searches in that language must stay the same.
const root = path.resolve(__dirname, '../..');
const whole = packs.readCatalog(root);
const localization = fs.readFileSync(path.join(root, 'js/dive-site-name-localization.js'), 'utf8');

function load(languages, extra = []) {
  const sandbox = {console};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const language of languages) vm.runInContext(packs.pack(whole, language), sandbox);
  for (const source of extra) vm.runInContext(source, sandbox);
  vm.runInContext(localization, sandbox);
  return sandbox;
}

const siteIds = [...new Set([whole.searchNamesBySiteId, whole.verifiedBySiteId, whole.bySiteId].flatMap(Object.keys))];

test('the language files are the map\'s languages, English included', () => {
  const loader = fs.readFileSync(path.join(root, 'js/map-language.js'), 'utf8');
  const mapLanguages = JSON.parse(loader.match(/const PACKS = (\[[^\]]*\])/)[1].replaceAll('\'', '"'));
  assert.deepEqual([...packs.LANGUAGES].sort(), ['en', ...mapLanguages].sort());
});

test('each language file gives the same names as the whole file in that language', () => {
  const full = load([], [fs.readFileSync(path.join(root, 'datasets/dive-site-name-translations.js'), 'utf8')]);
  for (const language of packs.LANGUAGES) {
    const one = load([language]);
    const catalog = one.DIVE_SITE_NAME_TRANSLATIONS;
    assert.deepEqual([...catalog.languages], [language]);
    // Search matches these in every language.
    for (const key of ['verifiedBySiteId', 'bySiteId', 'searchNamesByPlace']) {
      assert.equal(JSON.stringify(catalog[key]), JSON.stringify(whole[key]), `${language} ${key}`);
    }
    for (const locale of language === 'zh' ? ['zh', 'zh-TW'] : [language]) {
      for (const id of siteIds) {
        assert.equal(one.DIVE_SITE_NAME_LOCALIZATION.localize('Source name', locale, id),
          full.DIVE_SITE_NAME_LOCALIZATION.localize('Source name', locale, id), `${locale} ${id}`);
      }
    }
  }
});

test('a second language merges into the first, and the whole file replaces both', () => {
  const both = load(['ja', 'ko']).DIVE_SITE_NAME_TRANSLATIONS;
  assert.deepEqual([...both.languages], ['ja', 'ko']);
  const [id, names] = Object.entries(whole.searchNamesBySiteId).find(([, entry]) => entry.ja && entry.ko);
  assert.deepEqual({...both.searchNamesBySiteId[id]}, {ja: names.ja, ko: names.ko});
  const again = load(['ja', 'ja']).DIVE_SITE_NAME_TRANSLATIONS;
  assert.deepEqual([...again.languages], ['ja']);
  const after = load([], [fs.readFileSync(path.join(root, 'datasets/dive-site-name-translations.js'), 'utf8'), packs.pack(whole, 'zh')]);
  assert.equal(after.DIVE_SITE_NAME_TRANSLATIONS.languages, undefined);
});
