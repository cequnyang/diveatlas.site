const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../js/data-assets.js'), 'utf8');
const R2 = 'https://data.example.com/releases/test/';

function load(page, { site = 'https://diveatlas.example/', base = R2 } = {}) {
  const requested = [];
  class Image { set src(value) { this.value = value; } get src() { return this.value; } }
  const context = {
    DIVEATLAS_DATA_ASSET_BASE_URL: base,
    URL, Request,
    location: new URL(page, site),
    document: { baseURI: new URL(page, site).href, currentScript: { src: new URL('js/data-assets.js', site).href } },
    HTMLImageElement: Image,
    HTMLScriptElement: class {},
    fetch: input => requested.push(typeof input === 'string' ? input : input.url || input.href)
  };
  context.window = context;
  vm.runInNewContext(source, context);
  const ask = input => { context.fetch(input); return requested.at(-1); };
  return { context, ask, Image };
}

for (const page of ['', 'dive-site.html', 'dive-sites/x/', 'regions/a/b/']) {
  test(`/data/ requests reach the data base from /${page}`, () => {
    const { ask, Image } = load(page);
    const origin = 'https://diveatlas.example';
    const want = `${R2}data/waves/metadata.json?v=1`;
    assert.equal(ask('/data/waves/metadata.json?v=1'), want);
    assert.equal(ask(`${origin}/data/waves/metadata.json?v=1`), want);
    assert.equal(ask(new URL('/data/waves/metadata.json?v=1', origin)), want);
    assert.equal(ask(new Request(`${origin}/data/waves/metadata.json?v=1`)), want);
    const image = new Image();
    image.src = '/data/photos/a.webp';
    assert.equal(image.src, `${R2}data/photos/a.webp`);
    // Anything else is left as it was written.
    assert.equal(ask('/datasets/x.json'), '/datasets/x.json');
    assert.equal(ask('https://other.example/data/a.json'), 'https://other.example/data/a.json');
  });
}

test('a site under a subpath keeps rewriting its own data', () => {
  const site = 'https://host.example/atlas/';
  for (const page of ['', 'dive-sites/x/']) {
    const { ask } = load(page, { site });
    assert.equal(ask('/atlas/data/a.json'), `${R2}data/a.json`);
    assert.equal(ask('data/a.json'), `${R2}data/a.json`);
    assert.equal(ask('/elsewhere/data/a.json'), '/elsewhere/data/a.json');
  }
});

test('without a data base, asset paths resolve at the site root from any page', () => {
  const { context } = load('dive-sites/x/', { base: null });
  assert.equal(context.DiveAtlasDataAssets.url('data/a.json'), 'https://diveatlas.example/data/a.json');
});
