const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const career = require('../../js/dive-career.js');
const lifeList = require('../../js/life-list.js');
const share = require('../../js/dive-log-share.js');

const root = path.resolve(__dirname, '..', '..');
const site = (id, country, region, extra = {}) => ({id, name: id, lat: 0, lng: 0, country, region, date: null, ...extra});
const catalog = career.catalogFrom({species: [
  {slug: 'whale-shark', name: 'Whale shark', destinations: [{path: '/regions/philippines/cebu/', days: 112}, {path: '/regions/maldives/maldives/', days: 99}]},
  {slug: 'reef-manta-ray', name: 'Reef manta ray', destinations: [{path: '/regions/maldives/maldives/', days: 150}, {path: '/regions/indonesia/bali/', days: 40}]},
  {slug: 'mola', name: 'Ocean sunfish', destinations: [{path: '/regions/indonesia/bali/', days: 30}]},
  {slug: 'Bad Slug', name: 'Nope', destinations: []}
]});

test('logged sites map to destination paths with the SEO generator slug rule', () => {
  assert.equal(career.destinationPath(site('a', 'Indonesia', 'Bali')), '/regions/indonesia/bali/');
  assert.equal(career.destinationPath(site('a', 'Curaçao', 'Côte d’Or Reef')), '/regions/curacao/cote-dor-reef/');
  assert.equal(career.destinationPath(site('a', '', 'Red Sea')), '/regions/red-sea/');
  assert.equal(career.destinationPath(site('a', 'Egypt', '')), '');
});

test('the catalog keeps valid species and lists those recorded at a site, most recorded first', () => {
  assert.deepEqual(catalog.map(item => item.slug), ['whale-shark', 'reef-manta-ray', 'mola']);
  assert.deepEqual(career.speciesAt(catalog, site('m', 'Maldives', 'Maldives')).map(item => [item.slug, item.days]),
    [['reef-manta-ray', 150], ['whale-shark', 99]]);
  assert.deepEqual(career.speciesAt(catalog, site('x', 'Palau', 'Koror')), []);
});

test('suggestions skip seen species, count each destination once and name the best site', () => {
  const entries = [site('b1', 'Indonesia', 'Bali'), site('b2', 'Indonesia', 'Bali'), site('m1', 'Maldives', 'Maldives')];
  const likely = career.suggestions(catalog, entries, ['whale-shark']);
  assert.deepEqual(likely.map(item => [item.slug, item.score, item.site.id]), [['reef-manta-ray', 190, 'm1'], ['mola', 30, 'b1']]);
  assert.equal(career.suggestions(catalog, entries, [], 1).length, 1);
});

test('the footprint counts countries, regions and the span of dated dives', () => {
  const summary = career.footprint([
    site('a', 'Indonesia', 'Bali', {date: '2019-05-01'}), site('b', 'Indonesia', 'Komodo', {date: '2024-10-02'}),
    site('c', 'Palau', 'Koror'), site('d', '', '')
  ]);
  assert.deepEqual(summary, {sites: 4, countries: [{name: 'Indonesia', sites: 2}, {name: 'Palau', sites: 1}], regions: 3, years: [2019, 2024]});
  assert.equal(career.footprint([]).years, null);
});

test('the stored life list drops bad rows and duplicates', () => {
  const list = lifeList.parse(JSON.stringify({version: 1, species: [
    {slug: 'whale-shark', seenAt: 5, sites: ['a1', 'a1', 'bad id']}, {slug: 'whale-shark'}, {slug: 'BAD'}, null
  ]}));
  assert.deepEqual(list, [{slug: 'whale-shark', seenAt: 5, sites: ['a1']}]);
  assert.deepEqual(lifeList.parse('{"version":2,"species":[]}'), []);
  assert.deepEqual(lifeList.parse('not json'), []);
});

test('life list copy exists in every dive log language and fills its placeholders', () => {
  assert.equal(lifeList.text('fr', 'count', {seen: 3, total: 50}), '3 espèces sur 50');
  assert.equal(lifeList.text('xx', 'add'), 'I’ve seen it');
  const diveLogCopy = fs.readFileSync(path.join(root, 'js/dive-log-i18n.js'), 'utf8');
  const diveLogLanguages = [...diveLogCopy.matchAll(/^\s+'?([a-zA-Z-]+)'?: \{add:/gm)].map(match => match[1]);
  assert.deepEqual([...lifeList.languages].sort(), diveLogLanguages.sort());
  for (const language of lifeList.languages) {
    for (const key of ['add', 'on', 'title', 'count', 'likely', 'likelyAt', 'footprint', 'years', 'sharedTitle', 'atDive', 'all']) {
      assert.notEqual(lifeList.text(language, key), key, `${language}.${key}`);
    }
  }
});

test('a shared dive log link carries the life list, and old links still decode', async () => {
  const value = await share.encode([site('a1', 'Indonesia', 'Bali')], ['whale-shark', 'whale-shark', 'BAD', 'mola']);
  const decoded = await share.decodeLog(value);
  assert.deepEqual(decoded.species, ['whale-shark', 'mola']);
  assert.equal(decoded.sites[0].id, 'a1');
  assert.equal((await share.decode(value))[0].id, 'a1');
  const old = await share.encode([site('a1', 'Indonesia', 'Bali')]);
  assert.deepEqual((await share.decodeLog(old)).species, []);
  const url = await share.link([site('a1', 'Indonesia', 'Bali')], 'https://diveatlas.site', ['mola']);
  assert.ok(url.startsWith('https://diveatlas.site/dive-log/#log=z'));
});

test('every species page carries the seen-it toggle and the map page does not load it', () => {
  const dirs = fs.readdirSync(path.join(root, 'species'), {withFileTypes: true}).filter(entry => entry.isDirectory());
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    const html = fs.readFileSync(path.join(root, 'species', dir.name, 'index.html'), 'utf8');
    assert.ok(html.includes(`data-life-list-species="${dir.name}"`), dir.name);
    assert.ok(html.includes('/js/life-list.js?v='), dir.name);
  }
  // The map page's first load never pulls in the dive career code.
  const map = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(!map.includes('dive-career') && !map.includes('life-list.js'));
});
