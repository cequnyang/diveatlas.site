'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const labels = require('../../js/destination-labels.js');

const root = path.resolve(__dirname, '../..');
const item = (id, x, y, rank, w = 60) => ({ id, x, y, rank, w, h: 12 });
// A placed label's box: its dot and text together.
const boxOf = placed => placed.box;
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('labels have no zoom gate: they show whenever the dive-site layer does, from the map minimum to its maximum', () => {
  assert.equal(labels.visibleAtZoom, undefined);
  assert.equal(labels.MIN_ZOOM, undefined);
  assert.equal(labels.MAX_ZOOM, undefined);
  const code = fs.readFileSync(path.join(root, 'js/destination-labels.js'), 'utf8');
  assert.doesNotMatch(code, /visibleAtZoom|MIN_ZOOM|MAX_ZOOM/);
  const app = fs.readFileSync(path.join(root, 'js/map-app.js'), 'utf8');
  const gate = app.slice(app.indexOf('function syncDestinationLabels'), app.indexOf('function syncDestinationLabels') + 400);
  assert.doesNotMatch(gate, /getZoom/);
});

test('the destination with more sites wins a contested spot, and no labels overlap', () => {
  const items = [item('small', 200, 200, 3), item('big', 205, 202, 40), item('mid', 210, 198, 12), item('far', 600, 400, 5)];
  const placed = labels.placeLabels(items, { width: 800, height: 600 });
  assert.equal(placed[0].id, 'big');
  assert.ok(placed.some(entry => entry.id === 'far'));
  for (const a of placed) for (const b of placed) if (a !== b) assert.ok(!overlap(boxOf(a), boxOf(b)), `${a.id} overlaps ${b.id}`);
});

test('labels keep clear of markers and the map edge, or are left out', () => {
  const marker = { left: 240, top: 180, right: 280, bottom: 220 };
  const [placed] = labels.placeLabels([item('a', 200, 200, 5)], { width: 800, height: 600, obstacles: [marker] });
  assert.ok(placed && !overlap(boxOf(placed), marker));
  // A marker on the destination's own point covers the dot: nothing is shown.
  assert.deepEqual(labels.placeLabels([item('a', 200, 200, 5)], { width: 800, height: 600, obstacles: [{ left: 180, top: 180, right: 220, bottom: 220 }] }), []);
  const walled = [{ left: 0, top: 0, right: 800, bottom: 600 }];
  assert.deepEqual(labels.placeLabels([item('a', 200, 200, 5)], { width: 800, height: 600, obstacles: walled }), []);
  assert.deepEqual(labels.placeLabels([item('edge', 2, 2, 5, 300)], { width: 100, height: 100 }), []);
});

test('the map imports the label code lazily, at an idle moment, once the dive layer is on', () => {
  const app = fs.readFileSync(path.join(root, 'js/map-app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(app, /import\('\.\/destination-labels\.js\?v=\d+'\)/);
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
  const marker = { left: 250, top: 190, right: 290, bottom: 230 };
  const [near] = labels.placeLabels([item('a', 220, 210, 5)], { width: 800, height: 600, obstacles: [marker] });
  const box = boxOf(near);
  assert.ok(Math.max(box.left - marker.right, marker.left - box.right, box.top - marker.bottom, marker.top - box.bottom) >= labels.MARKER_GAP);
  const many = Array.from({ length: 30 }, (_, i) => item(`m${i}`, 40 + (i % 6) * 150, 40 + Math.floor(i / 6) * 110, 50 - i));
  assert.equal(labels.placeLabels(many, { width: 1000, height: 700, maxLabels: 10 }).length, 10);
  assert.deepEqual(labels.placeLabels(many, { width: 1000, height: 700, maxLabels: 5 }).map(entry => entry.id), ['m0', 'm1', 'm2', 'm3', 'm4']);
  assert.equal(labels.MAX_LABELS, 10);
  assert.equal(labels.MAX_LABELS_COMPACT, 5);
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

test('a destination under a cluster has no dot: its name stands 4px outside the cluster, in the same four places', () => {
  const cluster = { left: 380, top: 280, right: 420, bottom: 320, pad: 6, kind: 'marker', icon: true };
  const at = { id: 'raja', x: 400, y: 300, w: 70, h: 12, rank: 100, anchor: cluster };
  assert.equal(labels.ANCHOR_GAP, 4);
  // Right: 4px past the edge, vertically centred on the cluster.
  assert.deepEqual(labels.textRect(at, 'right'), { left: 424, top: 294, right: 494, bottom: 306 });
  assert.equal(labels.textRect(at, 'left').right, 376);
  const above = labels.textRect(at, 'above');
  assert.equal(above.bottom, 276);
  assert.equal((above.left + above.right) / 2, 400);
  assert.equal(labels.textRect(at, 'below').top, 324);
  // No dot: the label's box is the text alone.
  assert.deepEqual(labels.labelBox(at, 'right'), labels.textRect(at, 'right'));
  // Its own cluster is no obstacle (the text is 4px from it, inside the 6px pad), another marker still is.
  const [first] = labels.placeLabels([at], { width: 800, height: 600, obstacles: [cluster] });
  assert.equal(first.side, 'right');
  const other = { left: 440, top: 280, right: 480, bottom: 320, pad: 6, kind: 'marker', icon: true };
  const [moved] = labels.placeLabels([at], { width: 800, height: 600, obstacles: [cluster, other] });
  assert.equal(moved.side, 'left');
  // Nowhere to stand: hidden.
  const walls = ['right', 'left', 'above', 'below'].map(side => ({ ...labels.textRect(at, side), pad: 0 }));
  assert.deepEqual(labels.placeLabels([at], { width: 800, height: 600, obstacles: [cluster, ...walls] }), []);
  // The other rules still apply to it: chrome keeps 8px.
  const chrome = { left: 424 - 8 + 1, top: 200, right: 600, bottom: 400, pad: 8, kind: 'chrome' };
  assert.equal(labels.placeLabels([at], { width: 800, height: 600, obstacles: [cluster, chrome] })[0].side, 'left');
});

test('destinations under one cluster show one name, the biggest, with the others behind it as +N', () => {
  const cluster = { left: 380, top: 280, right: 420, bottom: 320, pad: 6, kind: 'marker', icon: true };
  const under = (id, rank, x = 400, y = 300) => ({ ...item(id, x, y, rank, 70), anchor: cluster });
  const widthFor = (entry, more) => 70 + (more ? 4 + 8 * String(more).length : 0);
  const items = [under('small', 5), under('raja', 112), under('mid', 20), item('elsewhere', 150, 150, 40, 70)];
  const placed = labels.layoutLabels(items, { width: 800, height: 600, obstacles: [cluster], widthFor });
  const names = placed.map(entry => entry.id).sort();
  assert.deepEqual(names, ['elsewhere', 'raja']);
  const raja = placed.find(entry => entry.id === 'raja');
  assert.deepEqual(raja.group.map(entry => entry.id), ['mid', 'small']);
  // The name is sized for its +2 and stands against the cluster.
  assert.equal(raja.item.w, widthFor(null, 2));
  assert.equal(raja.left, cluster.right + labels.ANCHOR_GAP);
  // Another cluster's destinations are a separate name.
  const second = { left: 100, top: 100, right: 140, bottom: 140, pad: 6, kind: 'marker', icon: true };
  const both = labels.layoutLabels([under('a', 9), { ...item('b', 120, 120, 8, 70), anchor: second }], { width: 800, height: 600, obstacles: [cluster, second], widthFor });
  assert.deepEqual(both.map(entry => entry.group.length), [0, 0]);
  // Names compete with dot labels in one ranking and cap.
  const capped = labels.layoutLabels([under('raja', 112), item('plain', 600, 100, 50, 70)], { width: 800, height: 600, obstacles: [cluster], maxLabels: 1, widthFor });
  assert.deepEqual(capped.map(entry => entry.id), ['raja']);
});

test('country lookup keys read as names', () => {
  assert.equal(labels.titleCase('saudi arabia'), 'Saudi Arabia');
  assert.equal(labels.titleCase('bonaire sint eustatius and saba'), 'Bonaire Sint Eustatius and Saba');
});

test('label sizes in the code match the label CSS', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // 12px names (11px on phones), line-height 1, weight 600, .01em tracking; "+N" 11px / 500.
  assert.match(html, /\.destination-map-label \.destination-map-label__text \{[^}]*padding:7px 4px; margin:0;[^}]*font-size:12px; line-height:1;/);
  assert.match(html, /\.destination-map-label--compact \.destination-map-label__text \{ font-size:11px; \}/);
  assert.match(html, /\.destination-map-label__name \{[^}]*line-height:1; font-weight:600; letter-spacing:\.01em;[^}]*text-shadow:var\(--destination-label-halo\)/);
  assert.match(html, /\.destination-map-label__more \{ font-size:11px; line-height:1; font-weight:600; font-variant-numeric:tabular-nums; color:inherit; text-shadow:var\(--destination-label-halo\); \}/);
  // The dot: 7px, 1.5px ring in the panel colour, a 0.5px edge outside it; 9px when hovered or selected.
  assert.match(html, /\.destination-map-label__dot \{[^}]*width:7px; height:7px;[^}]*box-shadow:0 0 0 1\.5px var\(--destination-dot-ring\), 0 0 0 2px rgb\(15 23 42 \/ 25%\)/);
  assert.match(html, /\.destination-map-label\.is-active \.destination-map-label__dot \{ width:9px; height:9px;/);
  // Thin halo only, the text colours of the design, and a hit area of 24px or more.
  assert.match(html, /--destination-label-halo:0 0 1px var\(--panel-solid\), 0 0 1px var\(--panel-solid\), 0 0 2px var\(--panel-solid\);/);
  assert.match(html, /--destination-label-ink:color-mix\(in srgb, var\(--primary\) 80%, #0B1F44\)/);
  assert.match(html, /--destination-dot:#7AB0FF; --destination-dot-ring:#0E1A22; --destination-label-ink:#9CC3FF;/);
  assert.match(html, /\.destination-map-label__dot::after \{[^}]*width:24px; height:24px;/);
  // The code's constants match: dot 7px plus its ring, 5px / 4px from the dot, 8px between labels.
  assert.equal(labels.DOT_BOX, 10);
  assert.equal(labels.LABEL_GAP, 8);
  assert.equal(labels.MARKER_GAP, 6);
  assert.equal(labels.CHROME_GAP, 8);
  assert.equal(labels.BASEMAP_GAP, 3);
});

test('the name goes right of the fixed dot, then left, above and below, and the dot never moves', () => {
  const at = { id: 'a', x: 200, y: 200, w: 60, h: 12, rank: 1 };
  assert.deepEqual(labels.SIDES, ['right', 'left', 'above', 'below']);
  // Text starts 5px right of the 7px dot, vertically centred.
  assert.deepEqual(labels.textRect(at, 'right'), { left: 208.5, top: 194, right: 268.5, bottom: 206 });
  // Ends 5px left of the dot.
  assert.equal(labels.textRect(at, 'left').right, 191.5);
  // Centred above and below with a 4px gap.
  const above = labels.textRect(at, 'above');
  assert.equal(above.bottom, 200 - 3.5 - 4);
  assert.equal((above.left + above.right) / 2, 200);
  assert.equal(labels.textRect(at, 'below').top, 200 + 3.5 + 4);
  const place = obstacles => labels.placeLabels([at], { width: 800, height: 600, obstacles });
  const wall = (left, top, right, bottom) => ({ left, top, right, bottom, pad: 0 });
  assert.equal(place([])[0].side, 'right');
  // Something on the right: left; then also on the left: above; then below.
  assert.equal(place([wall(260, 180, 300, 220)])[0].side, 'left');
  assert.equal(place([wall(260, 180, 300, 220), wall(100, 180, 150, 220)])[0].side, 'above');
  assert.equal(place([wall(260, 180, 300, 220), wall(100, 180, 150, 220), wall(170, 150, 230, 185)])[0].side, 'below');
  // Nothing fits (or the dot itself is covered): the dot and the text are both left out.
  assert.deepEqual(place([wall(260, 180, 300, 220), wall(100, 180, 150, 220), wall(170, 150, 230, 185), wall(170, 215, 230, 250)]), []);
  assert.deepEqual(place([wall(190, 190, 210, 210)]), []);
  // The anchor is the destination's own point whichever side is used.
  for (const side of labels.SIDES) {
    const box = labels.labelBox(at, side);
    assert.ok(box.left <= 195 && box.right >= 205 && box.top <= 195 && box.bottom >= 205, side);
  }
});

test('obstacles keep their own pads: markers 6, chrome 8, basemap text 3, other labels 8', () => {
  const at = { id: 'a', x: 200, y: 200, w: 60, h: 12, rank: 1 };
  const gapBetween = (a, b) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
  const withObstacle = pad => {
    // A box exactly `pad` px from the right-hand spot's text: it is just clear.
    const wall = { left: 268.5 + pad, top: 150, right: 330, bottom: 250, pad };
    const [placed] = labels.placeLabels([at], { width: 800, height: 600, obstacles: [wall] });
    const closer = { ...wall, left: wall.left - 0.5 };
    const [moved] = labels.placeLabels([at], { width: 800, height: 600, obstacles: [closer] });
    return { placed, moved, wall };
  };
  for (const [pad, name] of [[labels.MARKER_GAP, 'marker'], [labels.CHROME_GAP, 'chrome'], [labels.BASEMAP_GAP, 'basemap']]) {
    const { placed, moved, wall } = withObstacle(pad);
    assert.equal(placed.side, 'right', `${name}: clear at ${pad}px stays on the right`);
    assert.ok(gapBetween(placed.box, wall) >= pad, name);
    assert.equal(moved.side, 'left', `${name}: 0.5px closer than ${pad}px moves it`);
  }
  // Two labels keep 8px between their boxes.
  const placed = labels.placeLabels([at, { ...at, id: 'b', y: 226, rank: 0 }], { width: 800, height: 600 });
  assert.equal(placed.length, 2);
  assert.ok(gapBetween(placed[0].box, placed[1].box) >= labels.LABEL_GAP);
});
