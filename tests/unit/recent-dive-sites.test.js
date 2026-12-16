const test = require('node:test');
const assert = require('node:assert/strict');
const recent = require('../../js/recent-dive-sites');

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

test('records sites newest first without duplicates', () => {
  const storage = memoryStorage();
  recent.record('A-1', storage);
  recent.record('b-2', storage);
  recent.record('a-1', storage);
  assert.deepEqual(recent.list(storage), ['a-1', 'b-2']);
});

test('keeps only the most recent sites', () => {
  const storage = memoryStorage();
  for (let index = 0; index < recent.LIMIT + 3; index += 1) recent.record(`site-${index}`, storage);
  const ids = recent.list(storage);
  assert.equal(ids.length, recent.LIMIT);
  assert.equal(ids[0], `site-${recent.LIMIT + 2}`);
});

test('ignores empty ids and unreadable storage', () => {
  const storage = memoryStorage({ [recent.STORAGE_KEY]: '{not json' });
  assert.deepEqual(recent.list(storage), []);
  assert.deepEqual(recent.record('  ', storage), []);
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  assert.deepEqual(recent.record('x', throwing), ['x']);
  assert.deepEqual(recent.list(throwing), []);
});

test('clear removes the list', () => {
  const storage = memoryStorage();
  recent.record('a', storage);
  recent.clear(storage);
  assert.deepEqual(recent.list(storage), []);
});

test('resolve keeps order and skips sites the catalog no longer has', () => {
  const index = new Map([['a', 4], ['c', 0]]);
  assert.deepEqual(recent.resolve(['c', 'b', 'a'], index), [0, 4]);
});

test('every map language pack translates the recent-sites text', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const directory = path.join(__dirname, '../../js/i18n/map-app');
  for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(directory, file), 'utf8');
    for (const key of ['recentSitesTitle', 'recentSitesClear', 'recentSitesClearLabel']) {
      assert.match(text, new RegExp(`RECENT_SITES_COPY: \\{[^}]*${key}:'[^']+'`), `${file} ${key}`);
    }
  }
});
