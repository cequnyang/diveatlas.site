'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const labels = require('../../js/destination-labels.js');

const root = path.resolve(__dirname, '../..');
const item = (id, x, y, rank, w = 60) => ({ id, x, y, rank, w, h: 18 });
const boxOf = placed => ({ left: placed.left, top: placed.top, right: placed.left + placed.item.w, bottom: placed.top + placed.item.h });
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('labels show from zoom 5 up to, not including, zoom 10', () => {
  assert.deepEqual([4.9, 5, 7.5, 9.9, 10].map(labels.visibleAtZoom), [false, true, true, true, false]);
});

test('the destination with more sites wins a contested spot, and no labels overlap', () => {
  const items = [item('small', 200, 200, 3), item('big', 205, 202, 40), item('mid', 210, 198, 12), item('far', 600, 400, 5)];
  const placed = labels.placeLabels(items, { width: 800, height: 600 });
  assert.equal(placed[0].id, 'big');
  assert.ok(placed.some(entry => entry.id === 'far'));
  for (const a of placed) for (const b of placed) if (a !== b) assert.ok(!overlap(boxOf(a), boxOf(b)), `${a.id} overlaps ${b.id}`);
});

test('labels keep clear of markers and the map edge, or are left out', () => {
  const marker = { left: 180, top: 180, right: 220, bottom: 220 };
  const [placed] = labels.placeLabels([item('a', 200, 200, 5)], { width: 800, height: 600, obstacles: [marker] });
  assert.ok(placed && !overlap(boxOf(placed), marker));
  const walled = [{ left: 0, top: 0, right: 800, bottom: 600 }];
  assert.deepEqual(labels.placeLabels([item('a', 200, 200, 5)], { width: 800, height: 600, obstacles: walled }), []);
  assert.deepEqual(labels.placeLabels([item('edge', 2, 2, 5, 300)], { width: 100, height: 100 }), []);
});

test('the map imports the label code lazily and only from zoom 5', () => {
  const app = fs.readFileSync(path.join(root, 'js/map-app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(app, /import\('\.\/destination-labels\.js\?v=\d+'\)/);
  assert.match(app, /map\.getZoom\(\) < 5/);
  assert.doesNotMatch(html, /<script[^>]*destination-labels/);
});

test('one label per name nearby, and combined names show their first part', () => {
  const named = (id, x, rank, name) => ({ ...item(id, x, 200, rank), name });
  const placed = labels.placeLabels([named('usa', 200, 46, 'California'), named('usa-long', 260, 4, 'California'), named('far', 700, 3, 'California')], { width: 900, height: 600 });
  assert.deepEqual(placed.map(entry => entry.id).sort(), ['far', 'usa']);
  assert.equal(labels.shortName('Gili Islands | Lombok'), 'Gili Islands');
  assert.equal(labels.shortName('Raja Ampat'), 'Raja Ampat');
});
