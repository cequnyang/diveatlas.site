'use strict';

// The map keeps its English text in js/map-app.js and loads each other
// language from js/i18n/map-app/<lang>.js: js/map-language.js loads the
// starting language before the app runs, and setLanguage() loads the rest.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const app = fs.readFileSync(path.join(root, 'js/map-app.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'js/map-language.js'), 'utf8');
const packDir = path.join(root, 'js/i18n/map-app');
const languages = [...app.match(/const SUPPORTED_LANGS = new Set\(\[([^\]]+)\]/)[1].matchAll(/'([a-z]+)'/g)].map(m => m[1]);

function runLoader({search = '', saved = null} = {}) {
  const written = [];
  const window = {};
  vm.runInNewContext(loader, {
    window, location: {search}, URLSearchParams,
    localStorage: {getItem: key => key === 'global-coral-map-lang' ? saved : null},
    document: {write: html => written.push(html)}
  });
  return {written, packUrl: window.DiveAtlasMapLanguage.packUrl};
}

test('every language but English has a text file, and the loader knows each', () => {
  const files = fs.readdirSync(packDir).map(name => name.replace(/\.js$/, '')).sort();
  assert.deepEqual(files, languages.filter(lang => lang !== 'en').sort());
  const loaderPacks = [...loader.match(/const PACKS = \[([^\]]+)\]/)[1].matchAll(/'([a-z]+)'/g)].map(m => m[1]).sort();
  assert.deepEqual(loaderPacks, files);
});

test('each language file holds only the map\'s tables and its own patches', () => {
  const tables = new Set([...app.matchAll(/languageTable\('([A-Z0-9_]+)'/g)].map(m => m[1]));
  assert.ok(tables.size > 40 && tables.has('I18N'));
  for (const lang of languages.filter(code => code !== 'en')) {
    const window = {};
    vm.runInNewContext(fs.readFileSync(path.join(packDir, `${lang}.js`), 'utf8'), {window});
    const pack = window.DiveAtlasMapLanguagePacks[lang];
    const patches = new Set([...app.matchAll(new RegExp(`languagePatch\\('${lang}', '([^']+)'`, 'g'))].map(m => m[1]));
    // DiveAtlasTripCopy is js/saved-trips-i18n.js's copy, loaded with the map's text.
    for (const key of Object.keys(pack)) assert.ok(tables.has(key) || patches.has(key) || key === 'DiveAtlasTripCopy', `${lang}: ${key}`);
    for (const key of patches) assert.ok(pack[key] && typeof pack[key] === 'object', `${lang}: missing ${key}`);
    assert.ok(pack.I18N || pack.I18N_LOCALES, `${lang}: no base text`);
  }
  // English stays in the app: no table there still lists another language's text.
  assert.doesNotMatch(app, /languageTable\('[A-Z0-9_]+', \{[^}]*\b(zh|ja|fr):/);
});

test('the loader picks a share preview\'s language, else the saved one', () => {
  assert.deepEqual(runLoader({search: '?ogPreview=1&hl=ja'}).written, ['<script src="js/i18n/map-app/ja.js"></script>']);
  assert.deepEqual(runLoader({search: '?ogPreview=1&language=zh-TW', saved: 'fr'}).written, ['<script src="js/i18n/map-app/zh.js"></script>']);
  assert.deepEqual(runLoader({search: '?hl=ja', saved: 'fr'}).written, ['<script src="js/i18n/map-app/fr.js"></script>']);
  assert.deepEqual(runLoader({saved: 'en'}).written, []);
  assert.deepEqual(runLoader().written, []);
  assert.deepEqual(runLoader({saved: 'xx'}).written, []);
});

test('the Pages build writes each language file\'s content version into the loader', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'map-language-'));
  try {
    fs.mkdirSync(path.join(output, 'js/i18n/map-app'), {recursive: true});
    fs.copyFileSync(path.join(root, 'js/map-language.js'), path.join(output, 'js/map-language.js'));
    for (const name of fs.readdirSync(packDir)) fs.copyFileSync(path.join(packDir, name), path.join(output, 'js/i18n/map-app', name));
    require('../../tools/dive_site_name_packs.js').build(root, output);
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const result = spawnSync(python, ['-c',
      'import sys; from pathlib import Path; sys.path.insert(0, "tools"); import prepare_pages as p; '
      + 'p.render_language_pack_versions(Path(sys.argv[1]))', output], {cwd: root, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    const built = fs.readFileSync(path.join(output, 'js/map-language.js'), 'utf8');
    const window = {};
    vm.runInNewContext(built, {window, location: {search: ''}, URLSearchParams, localStorage: {getItem: () => null}, document: {write() {}}});
    const version = crypto.createHash('sha256').update(fs.readFileSync(path.join(packDir, 'ko.js'))).digest('hex').slice(0, 16);
    assert.equal(window.DiveAtlasMapLanguage.packUrl('ko'), `js/i18n/map-app/ko.js?v=${version}`);
    const names = crypto.createHash('sha256').update(fs.readFileSync(path.join(output, 'datasets/dive-site-names/en.js'))).digest('hex').slice(0, 16);
    assert.equal(window.DiveAtlasMapLanguage.namesUrl('en'), `datasets/dive-site-names/en.js?v=${names}`);
  } finally {
    fs.rmSync(output, {recursive: true, force: true});
  }
});

test('trip copy is English in its script and each language in that language\'s map file', () => {
  const tripScript = fs.readFileSync(path.join(root, 'js/saved-trips-i18n.js'), 'utf8');
  const load = files => {
    const window = {Intl};
    window.window = window;
    for (const source of files) vm.runInNewContext(source, window);
    return window.DiveAtlasTripCopy;
  };
  const english = load([tripScript]);
  assert.deepEqual([...english.languages].filter(code => code !== 'en' && code !== 'zh-TW').sort(), languages.filter(code => code !== 'en').sort());
  for (const lang of english.languages.filter(code => code !== 'en')) {
    const file = lang === 'zh-TW' ? 'zh' : lang;
    const copy = load([fs.readFileSync(path.join(packDir, `${file}.js`), 'utf8'), tripScript]);
    // Without the language's file, the trip scripts fall back to English.
    assert.equal(english.text(lang, 'myTrips'), english.text('en', 'myTrips'));
    assert.notEqual(copy.text(lang, 'myTrips'), english.text('en', 'myTrips'), lang);
    assert.match(copy.count(lang, 3), /3/);
  }
});
