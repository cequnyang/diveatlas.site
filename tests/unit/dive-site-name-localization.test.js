const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'dive-site-name-localization.js'), 'utf8');

function localizer(catalog) {
  const sandbox = {DIVE_SITE_NAME_TRANSLATIONS: catalog};
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox);
  return sandbox.DIVE_SITE_NAME_LOCALIZATION.localize;
}

test('site names are never translated word by word', () => {
  const localize = localizer({});
  assert.equal(localize('The Big Cave', 'ja', 'a'), 'The Big Cave');
  assert.equal(localize('The Big Cave', 'zh', 'a'), 'The Big Cave');
  assert.equal(localize('Black Rock', 'es', 'a'), 'Black Rock');
  assert.equal(localize('Punta de la Mona', 'de', 'a'), 'Punta de la Mona');
  assert.equal(localize('Pulau Serenggeh', 'zh', 'a'), 'Pulau Serenggeh');
});

test('a name that is one common descriptor is translated whole', () => {
  const localize = localizer({});
  assert.equal(localize('Coral Garden', 'es', 'a'), 'Jardín de Coral');
  assert.equal(localize('The Blue Hole', 'zh', 'a'), '蓝洞');
  assert.equal(localize('Lighthouse', 'de', 'a'), 'Leuchtturm');
  // Adjectives and directions alone are not names.
  assert.equal(localize('Blue', 'de', 'a'), 'Blue');
  assert.equal(localize('North', 'ja', 'a'), 'North');
});

test('catalog names win: verified, then site-specific, then localized search names', () => {
  const localize = localizer({
    verifiedBySiteId: {v: {zh: {name: '海狼风暴点'}}},
    bySiteId: {s: {de: 'Insel Tifore'}},
    searchNamesBySiteId: {
      v: {zh: '搜索名'},
      c: {ja: 'ビッグケイブ', zh: '大洞穴', 'zh-TW': '大洞穴'},
      t: {zh: '简体', 'zh-TW': '繁體'}
    }
  });
  assert.equal(localize('Barracuda Point', 'zh', 'v'), '海狼风暴点');
  assert.equal(localize('Pulau Tifore', 'de', 's'), 'Insel Tifore');
  assert.equal(localize('The Big Cave', 'ja', 'c'), 'ビッグケイブ');
  assert.equal(localize('The Big Cave', 'zh', 'c'), '大洞穴');
  assert.equal(localize('The Big Cave', 'es', 'c'), 'The Big Cave');
  assert.equal(localize('Twin', 'zh-TW', 't'), '繁體');
  assert.equal(localize('Twin', 'zh_Hant', 't'), '繁體');
  assert.equal(localize('Twin', 'zh', 't'), '简体');
  assert.equal(localize('Twin', 'zh-TW', 'c'), '大洞穴');
});

const zlib = require('node:zlib');
const SITE = '0d11452c-967f-4504-beb0-f1d57794177e';
const drafts = (language, byKey) => ({ schema: 'dive-site-name-drafts-v1', language, keyLength: 8, byKey });

function loadingLocalizer(catalog, files) {
  const events = [];
  const requests = [];
  const sandbox = {
    DIVE_SITE_NAME_TRANSLATIONS: catalog, console,
    document: { documentElement: { lang: 'ja' } },
    DecompressionStream: globalThis.DecompressionStream, Response: globalThis.Response,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    dispatchEvent: event => events.push(event),
    fetch: async url => {
      requests.push(url);
      const language = url.match(/name-drafts\/([^.]+)\.json\.gz/)[1];
      const body = zlib.gzipSync(Buffer.from(JSON.stringify(files[language])));
      return new Response(new Blob([body]).stream());
    }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox);
  return { api: sandbox.DIVE_SITE_NAME_LOCALIZATION, events, requests };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 50));

test('drafted names fill in only below verified, catalogued and researched names', () => {
  const sandbox = { DIVE_SITE_NAME_TRANSLATIONS: {
    verifiedBySiteId: { v: { ja: { name: '検証済み' } } },
    searchNamesBySiteId: { s: { ja: '検索名' } }
  } };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox);
  const { localize, registerDrafts } = sandbox.DIVE_SITE_NAME_LOCALIZATION;
  registerDrafts(drafts('ja', { '0d11452c': 'タオ島ツインズ', 'aaaaaaaa': '草稿', 'bbbbbbbb': '草稿' }));
  assert.equal(localize('Twins', 'ja', SITE), 'タオ島ツインズ');
  assert.equal(localize('Verified', 'ja', 'aaaaaaaa-0000-0000-0000-000000000000'), '草稿');
  assert.equal(localize('Verified', 'ja', 'v'), '検証済み');
  assert.equal(localize('Search', 'ja', 's'), '検索名');
  // No draft for this site or language: the original or a whole-name translation.
  assert.equal(localize('Twins', 'fr', SITE), 'Twins');
  assert.equal(localize('Coral Garden', 'ja', 'cccccccc-0000-0000-0000-000000000000'), 'コーラルガーデン');
  assert.equal(localize('Twins', 'en', SITE), 'Twins');
  assert.throws(() => registerDrafts({ schema: 'other', language: 'ja', keyLength: 8, byKey: {} }));
});

test('a language\'s drafted names load on first use and redraw the page once', async () => {
  const { api, events, requests } = loadingLocalizer({}, {
    ja: drafts('ja', { '0d11452c': 'タオ島ツインズ' }),
    'zh-TW': drafts('zh-TW', { '0d11452c': '濤島雙子礁' })
  });
  assert.equal(api.localize('Twins', 'ja', SITE), 'Twins');
  assert.equal(api.localize('Twins', 'ja', SITE), 'Twins');
  await settle();
  assert.deepEqual(requests, ['/datasets/dive-site-name-drafts/ja.json.gz?v=1']);
  assert.deepEqual(events.map(event => [event.type, event.detail.language]),
    [['diveatlas:site-names-ready', 'ja'], ['diveatlas:language-change', 'ja']]);
  assert.equal(api.localize('Twins', 'ja', SITE), 'タオ島ツインズ');
  // Traditional Chinese locales use their own drafts.
  api.localize('Twins', 'zh-TW', SITE);
  await settle();
  assert.equal(api.localize('Twins', 'zh-TW', SITE), '濤島雙子礁');
});

test('drafts that arrive after the language changed do not redraw', async () => {
  const { api, events } = loadingLocalizer({}, { ja: drafts('ja', {}) });
  api.localize('Twins', 'ja', SITE);
  api.localize('Twins', 'en', SITE);
  await settle();
  assert.deepEqual(events, []);
});

test('the committed draft files are valid, one per language', () => {
  const dir = path.join(__dirname, '..', '..', 'datasets', 'dive-site-name-drafts');
  const { LANGUAGES } = require('../../tools/build_site_name_drafts.js');
  assert.deepEqual(fs.readdirSync(dir).sort(), LANGUAGES.map(language => `${language}.json.gz`).sort());
  for (const language of LANGUAGES) {
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${language}.json.gz`))));
    assert.equal(payload.schema, 'dive-site-name-drafts-v1');
    assert.equal(payload.language, language);
    assert.ok(payload.keyLength >= 8);
    const entries = Object.entries(payload.byKey);
    assert.ok(entries.length > 1000, language);
    for (const [key, name] of entries) {
      assert.match(key, new RegExp(`^[0-9a-f]{${payload.keyLength}}$`));
      assert.ok(typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 120, `${language} ${key}`);
    }
  }
});
