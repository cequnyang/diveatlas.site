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

test('outlines decode from offsets in hundredths of a degree, shifted to the shown world copy', () => {
  const entry = { y: -0.56, x: 130.62, h: [-74, -102, -91, 56, -10, 21, 16, 56] };
  assert.deepEqual(labels.decodeHull(entry), [[-1.3, 129.6], [-2.21, 130.16], [-2.31, 130.37], [-2.15, 130.93]]);
  assert.deepEqual(labels.decodeHull(entry, -360)[0], [-1.3, 129.6 - 360]);
  assert.equal(labels.decodeHull({ y: 1, x: 1 }), null);
  assert.equal(labels.decodeHull({ y: 1, x: 1, h: [1, 1, 2, 2] }), null);
  const square = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const rounded = labels.smooth(square);
  assert.equal(rounded.length, 16);
  assert.ok(rounded.every(([a, b]) => a > 0 && a < 1 && b > 0 && b < 1 || a === 0 || b === 0 || a === 1 || b === 1));
});

test('the preview card sits beside its label, clear of markers and other labels when it can be', () => {
  const anchor = { left: 400, top: 300, right: 480, bottom: 333 };
  const card = { w: 240, h: 160 };
  const free = labels.placeCard(anchor, card, { width: 1200, height: 800 });
  assert.equal(free.left, 488);
  const marker = { left: 500, top: 300, right: 540, bottom: 340 };
  const left = labels.placeCard(anchor, card, { width: 1200, height: 800, obstacles: [marker] });
  assert.equal(left.left, 400 - 8 - 240);
  // At the right edge it stays on the map and never covers its own label.
  const edge = labels.placeCard({ left: 1100, top: 300, right: 1190, bottom: 333 }, card, { width: 1200, height: 800 });
  assert.ok(edge.left + card.w <= 1192 && edge.left + card.w <= 1100);
  // Covering a label beats covering a marker.
  const everywhere = [{ left: 488, top: 200, right: 730, bottom: 335 }, { left: 150, top: 200, right: 392, bottom: 335 }, { left: 320, top: 340, right: 560, bottom: 510 }];
  const spot = labels.placeCard(anchor, card, { width: 1200, height: 800, obstacles: everywhere.slice(0, 2), labels: everywhere.slice(2) });
  assert.equal(spot.top, 341);
});

test('country lookup keys read as names', () => {
  assert.equal(labels.titleCase('saudi arabia'), 'Saudi Arabia');
  assert.equal(labels.titleCase('bonaire sint eustatius and saba'), 'Bonaire Sint Eustatius and Saba');
});

test('label sizes in the code match the label CSS', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /\.destination-map-label__name \{ font-size:14px; line-height:17px; font-weight:600; letter-spacing:\.2px;/);
  assert.match(html, /\.destination-map-label__meta \{ font-size:11px; line-height:14px; font-weight:600;/);
  assert.match(html, /\.destination-map-label a \{[^}]*padding:1px 3px;/);
  assert.equal(labels.LABEL_HEIGHT, 17 + 14 + 2);
});
