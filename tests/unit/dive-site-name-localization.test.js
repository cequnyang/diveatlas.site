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
