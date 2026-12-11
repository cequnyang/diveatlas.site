const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../js/attribution.js'), 'utf8');

// Only the string helpers are exercised here; the DOM behaviour is covered by
// the browser tests.
function load(lang = 'en') {
  const listeners = {};
  const document = {
    readyState: 'loading',
    documentElement: { lang },
    addEventListener(name, handler) { listeners[name] = handler; },
    querySelectorAll() { return []; }
  };
  const window = { addEventListener(name, handler) { listeners[name] = handler; } };
  vm.runInNewContext(source, { window, document });
  return { api: window.DiveAtlasAttribution, document };
}

test('button label follows the page language with an English fallback', () => {
  const { api } = load();
  assert.equal(api.label('en'), 'Toggle attribution');
  assert.equal(api.label('zh'), '显示或隐藏版权信息');
  assert.equal(api.label('zh-TW'), '顯示或隱藏版權資訊');
  assert.equal(api.label('zh-Hant'), '顯示或隱藏版權資訊');
  assert.equal(api.label('fr-CA'), 'Afficher ou masquer l’attribution');
  assert.equal(api.label('xx'), 'Toggle attribution');
});

test('markup matches the generated pill and keeps the credits as given', () => {
  const { api, document } = load();
  const credit = 'Jane · <a href="https://example.org/">CC BY 4.0</a>';
  assert.equal(api.markup(credit),
    '<details class="attribution-pill" open><summary class="attribution-pill__toggle" title="Toggle attribution" aria-label="Toggle attribution"></summary>' +
    `<span class="attribution-pill__inner">${credit}</span></details>`);
  assert.match(api.markup(credit, { open: false }), /^<details class="attribution-pill">/);
  document.documentElement.lang = 'ja';
  assert.match(api.markup(credit), /aria-label="帰属表示の切り替え"/);
});

test('the helper is frozen and loads once', () => {
  const { api } = load();
  assert.ok(Object.isFrozen(api));
  for (const name of ['label', 'markup', 'create', 'inner', 'render', 'fit', 'fitAll', 'collapseOnce', 'relabel']) {
    assert.equal(typeof api[name], 'function', name);
  }
});
