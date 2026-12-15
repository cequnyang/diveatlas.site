const test = require('node:test');
const assert = require('node:assert/strict');
const share = require('../../js/dive-log-share.js');

const entry = (id, name, extra = {}) => ({id, name, lat: -8.27654321, lng: 115.59, country: 'Indonesia', region: 'Bali',
  date: null, loggedAt: 1, updatedAt: 2, ...extra});

test('a shared dive log link round-trips the sites, rounded and without local bookkeeping', async () => {
  const entries = [entry('a1', 'Tulamben Wreck', {date: '2025-04-12'}), entry('b2', 'Blue Corner 青い', {country: '', region: ''})];
  const value = await share.encode(entries);
  assert.match(value, /^z[A-Za-z0-9_-]+$/);
  assert.deepEqual(await share.decode(value), [
    {id: 'a1', name: 'Tulamben Wreck', lat: -8.2765, lng: 115.59, country: 'Indonesia', region: 'Bali', date: '2025-04-12'},
    {id: 'b2', name: 'Blue Corner 青い', lat: -8.2765, lng: 115.59, country: '', region: '', date: null}
  ]);
});

test('the link lives in the /dive-log/ fragment and is read back from it', async () => {
  const url = await share.link([entry('a1', 'Manta Point')], 'https://diveatlas.site');
  assert.ok(url.startsWith('https://diveatlas.site/dive-log/#log=z'));
  const value = share.fromHash(new URL(url).hash);
  assert.equal((await share.decode(value))[0].name, 'Manta Point');
  assert.equal(share.fromHash(''), null);
  assert.equal(share.fromHash('#other=1'), null);
});

test('plain JSON links decode, and damaged or foreign links give null', async () => {
  const json = Buffer.from(JSON.stringify({v: 1, s: [['a1', 'Site', 1, 2, 'X', 'Y'], ['bad id', 'Nope', 1, 2], ['a1', 'Dup', 1, 2]]}))
    .toString('base64url');
  assert.deepEqual(await share.decode(`j${json}`), [{id: 'a1', name: 'Site', lat: 1, lng: 2, country: 'X', region: 'Y', date: null}]);
  const good = await share.encode([entry('a1', 'Site')]);
  assert.equal(await share.decode(good.slice(0, -6)), null);
  assert.equal(await share.decode('zno+base64'), null);
  assert.equal(await share.decode(''), null);
  assert.equal(await share.decode(`j${Buffer.from(JSON.stringify({v: 2, s: []})).toString('base64url')}`), null);
});

test('a long log stays a usable link and is capped', async () => {
  const many = Array.from({length: share.MAX_SITES + 20}, (_, i) =>
    entry(`site-${i}`, `Dive site number ${i}`, {lat: (i % 170) - 85, lng: i % 360, date: '2024-01-01'}));
  const value = await share.encode(many);
  assert.equal((await share.decode(value)).length, share.MAX_SITES);
  const hundred = await share.encode(many.slice(0, 100));
  assert.ok(hundred.length < 4000, `100 sites took ${hundred.length} characters`);
});
