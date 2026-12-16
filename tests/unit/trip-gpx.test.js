'use strict';

// js/trip-gpx.js turns a saved trip into GPX 1.1 waypoints for map and GPS apps.
const assert = require('node:assert/strict');
const test = require('node:test');
const {toGpx, fileName} = require('../../js/trip-gpx.js');

const trip = {
  name: 'Bali <Oct> & "Nusa"',
  sites: [
    {id: 'a1b2', name: 'Manta Point', lat: -8.795, lng: 115.5267, location: 'Nusa Penida, Indonesia'},
    {id: 'c 3', name: 'Liberty \u0001Wreck', lat: -8.2741, lng: 115.593},
    {id: 'bad', name: 'No position', lat: NaN, lng: 0}
  ]
};

test('each located site becomes a waypoint with its name, place and DiveAtlas link', () => {
  const gpx = toGpx(trip, {now: new Date('2026-12-15T19:00:00.123Z')});
  assert.match(gpx, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1" /);
  assert.match(gpx, /xmlns="http:\/\/www.topografix.com\/GPX\/1\/1"/);
  assert.match(gpx, /<metadata>\n {4}<name>Bali &lt;Oct&gt; &amp; &quot;Nusa&quot;<\/name>/);
  assert.match(gpx, /<time>2026-12-15T19:00:00Z<\/time>/);
  assert.equal(gpx.match(/<wpt /g).length, 2);
  assert.match(gpx, /<wpt lat="-8.795" lon="115.5267">\n {4}<name>Manta Point<\/name>\n {4}<desc>Nusa Penida, Indonesia<\/desc>/);
  assert.match(gpx, /<link href="https:\/\/diveatlas.site\/\?site=a1b2&amp;lat=-8.795&amp;lng=115.5267&amp;z=14">/);
  // Control characters are invalid XML 1.0, so they are dropped; ids are URL-encoded.
  assert.match(gpx, /<wpt lat="-8.2741" lon="115.593">\n {4}<name>Liberty Wreck<\/name>\n {4}<link href="https:\/\/diveatlas.site\/\?site=c%203&amp;/);
  assert.doesNotMatch(gpx, /No position|\u0001/);
  assert.match(gpx, /<\/gpx>\n$/);
});

test('a trip without sites is still a valid, empty GPX file', () => {
  const gpx = toGpx({name: 'Empty', sites: []});
  assert.doesNotMatch(gpx, /<wpt/);
  assert.match(gpx, /<name>Empty<\/name>[\s\S]*<\/gpx>/);
});

test('file names keep the trip name without characters file systems reject', () => {
  assert.equal(fileName({name: 'Bali / Oct: "best"'}), 'Bali Oct best.gpx');
  assert.equal(fileName({name: '琉球 ダイビング'}), '琉球 ダイビング.gpx');
  assert.equal(fileName({name: ' <>|? '}), 'DiveAtlas trip.gpx');
});
