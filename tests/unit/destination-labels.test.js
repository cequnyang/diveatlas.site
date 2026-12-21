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

test('labels keep 10px from each other and 6px from markers, and stop at the cap', () => {
  const row = Array.from({ length: 20 }, (_, i) => item(`d${i}`, 60 + i * 40, 300, 100 - i));
  const placed = labels.placeLabels(row, { width: 1000, height: 600 });
  for (const a of placed) for (const b of placed) {
    if (a === b) continue;
    const A = boxOf(a), B = boxOf(b);
    const gapX = Math.max(B.left - A.right, A.left - B.right), gapY = Math.max(B.top - A.bottom, A.top - B.bottom);
    assert.ok(Math.max(gapX, gapY) >= labels.LABEL_GAP, `${a.id} too close to ${b.id}`);
  }
  const marker = { left: 200, top: 190, right: 240, bottom: 230 };
  const [near] = labels.placeLabels([item('a', 220, 210, 5)], { width: 800, height: 600, obstacles: [marker] });
  const box = boxOf(near);
  assert.ok(Math.max(box.left - marker.right, marker.left - box.right, box.top - marker.bottom, marker.top - box.bottom) >= labels.MARKER_GAP);
  const many = Array.from({ length: 30 }, (_, i) => item(`m${i}`, 40 + (i % 6) * 150, 40 + Math.floor(i / 6) * 110, 50 - i));
  assert.equal(labels.placeLabels(many, { width: 1000, height: 700, maxLabels: 12 }).length, 12);
  assert.deepEqual(labels.placeLabels(many, { width: 1000, height: 700, maxLabels: 6 }).map(entry => entry.id), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
});

test('dense destinations gather under the nearest label within 120px as +N, largest first', () => {
  const widthFor = (entry, more) => 60 + (more ? 4 + 8 * String(more).length + 8 : 0);
  const items = [
    item('big', 300, 300, 90), item('two', 300, 420, 40), item('near', 310, 440, 20), item('mid', 300, 340, 15),
    item('far', 700, 300, 10), item('lost', 300, 590, 5), item('off', -50, 300, 1)
  ];
  // Room for two labels: the rest gather under the nearest one or stay hidden.
  const placed = labels.layoutLabels(items, { width: 800, height: 620, maxLabels: 2, widthFor });
  const group = id => placed.find(entry => entry.id === id).group.map(other => other.id);
  assert.deepEqual(placed.map(entry => entry.id).sort(), ['big', 'two']);
  assert.deepEqual(group('big'), ['mid']);
  assert.deepEqual(group('two'), ['near']);
  // A label with a group is sized for its "+N".
  assert.equal(placed[0].item.w, widthFor(null, 1));
  // Too far from any label (far, lost), or off the map (off): hidden.
  assert.ok(!placed.flatMap(entry => entry.group).some(other => ['lost', 'off', 'far'].includes(other.id)));
  const one = labels.layoutLabels(items, { width: 800, height: 620, maxLabels: 1, widthFor });
  assert.deepEqual(one[0].group.map(other => other.id), ['two', 'mid']);
});

test('only destinations within 150 km of a label join its +N group, however close they look', () => {
  const at = (id, x, y, rank, lat, lng) => ({ ...item(id, x, y, rank), lat, lng });
  // Roatan (Honduras) and Providencia Island (Colombia) are ~600 km apart but 90px apart at a low zoom.
  const roatan = at('roatan', 300, 300, 50, 16.35, -86.5);
  const providencia = at('providencia', 330, 380, 10, 13.35, -81.37);
  assert.ok(labels.kmBetween(roatan, providencia) > 500);
  let placed = labels.layoutLabels([roatan, providencia], { width: 800, height: 620, maxLabels: 1 });
  assert.deepEqual(placed.map(entry => entry.id), ['roatan']);
  assert.deepEqual(placed[0].group, []);
  // A neighbour 60 km away does join it.
  const utila = at('utila', 330, 380, 10, 16.1, -86.9);
  assert.ok(labels.kmBetween(roatan, utila) < labels.ATTACH_KM);
  placed = labels.layoutLabels([roatan, utila], { width: 800, height: 620, maxLabels: 1 });
  assert.deepEqual(placed[0].group.map(other => other.id), ['utila']);
});

test('country lookup keys read as names', () => {
  assert.equal(labels.titleCase('saudi arabia'), 'Saudi Arabia');
  assert.equal(labels.titleCase('bonaire sint eustatius and saba'), 'Bonaire Sint Eustatius and Saba');
});

test('label sizes in the code match the label CSS', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /\.destination-map-label__name \{ font-size:12px; line-height:15px; font-weight:600; letter-spacing:\.1px;/);
  assert.match(html, /\.destination-map-label__more \{ font-size:11px; line-height:15px; font-weight:600;/);
  assert.match(html, /\.destination-map-label a \{[^}]*gap:4px;[^}]*padding:1px 3px;/);
  assert.match(html, /\.destination-map-label a::before \{[^}]*width:6px; height:6px;[^}]*box-shadow:0 0 0 1\.5px var\(--destination-label-halo\)/);
  assert.match(html, /--destination-label-ink:var\(--primary\)/);
  assert.equal(labels.LABEL_HEIGHT, 15 + 2);
});
