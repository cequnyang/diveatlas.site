const test = require('node:test');
const assert = require('node:assert/strict');
const { distanceKm, nearestAirports, roundKm, directionsUrl } = require('../../js/site-airports.js');
const { buildAirports, parseCsv } = require('../../tools/build_airports.js');

// [iata, lat, lon, size (0 large, 1 medium, 2 small), name, municipality, country]
const ROWS = [
  ['CZM', 20.5224, -86.9256, 0, 'Cozumel International Airport', 'Cozumel', 'MX'],
  ['CUN', 21.0365, -86.8771, 0, 'Cancún International Airport', 'Cancún', 'MX'],
  ['TQO', 20.0503, -87.6064, 0, 'Tulum Airport', 'Tulum', 'MX'],
  ['CTM', 18.5047, -88.3268, 1, 'Chetumal International Airport', 'Chetumal', 'MX'],
  ['RJM', -0.4194, 130.7731, 2, 'Marinda Airport', 'Waisai', 'ID'],
  ['SOQ', -0.8946, 131.2876, 1, 'Domine Eduard Osok Airport', 'Sorong', 'ID'],
  ['AMQ', -3.7103, 128.0890, 0, 'Pattimura International Airport', 'Ambon', 'ID'],
];

test('distanceKm is the great-circle distance', () => {
  assert.equal(Math.round(distanceKm(0, 0, 0, 1)), 111);
  assert.equal(distanceKm(10, 20, 10, 20), 0);
  assert.equal(Math.round(distanceKm(51.47, -0.4543, 40.6413, -73.7781)), 5540);
});

test('lists the three closest airports within 400 km, nearest first', () => {
  const chosen = nearestAirports(ROWS, 20.4, -86.95);
  assert.deepEqual(chosen.map(airport => airport.iata), ['CZM', 'CUN', 'TQO']);
  assert.ok(chosen[0].km < chosen[1].km && chosen[1].km < chosen[2].km);
});

test('adds the closest major airport when only smaller ones are near', () => {
  const chosen = nearestAirports(ROWS, -0.55, 130.7);
  assert.deepEqual(chosen.map(airport => airport.iata), ['RJM', 'SOQ', 'AMQ']);
  assert.equal(chosen.at(-1).size, 0);
  assert.ok(chosen.at(-1).km > 400);
});

test('a remote site still names its closest airport, an empty ocean none', () => {
  const remote = nearestAirports(ROWS, 15, -80);
  assert.equal(remote.length, 1);
  assert.ok(remote[0].km > 400 && remote[0].km <= 1500);
  assert.deepEqual(nearestAirports(ROWS, -40, -30), []);
  assert.deepEqual(nearestAirports(ROWS, Number.NaN, 0), []);
  assert.deepEqual(nearestAirports(null, 0, 0), []);
});

test('distances are rounded to a readable step', () => {
  assert.equal(roundKm(0.2), 1);
  assert.equal(roundKm(7.6), 8);
  assert.equal(roundKm(43), 45);
  assert.equal(roundKm(172), 170);
});

test('directions go from the airport to the dive site', () => {
  assert.equal(directionsUrl({ lat: 20.5224, lon: -86.9256 }, 20.4, -86.95),
    'https://www.google.com/maps/dir/?api=1&origin=20.5224%2C-86.9256&destination=20.4%2C-86.95');
});

test('the build keeps open airports with scheduled flights and an IATA code', () => {
  const csv = [
    '"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","continent","iso_country","iso_region","municipality","scheduled_service","icao_code","iata_code"',
    '1,"MMCZ","large_airport","Cozumel International Airport",20.522399,-86.925598,15,"NA","MX","MX-ROO","Cozumel","yes","MMCZ","CZM"',
    '2,"X1","small_airport","Strip, ""North""",1,2,0,"NA","MX","MX-ROO","Town","yes",,"ABC"',
    '3,"X2","medium_airport","No flights",1,2,0,"NA","MX","MX-ROO","Town","no",,"DEF"',
    '4,"X3","heliport","Pad",1,2,0,"NA","MX","MX-ROO","Town","yes",,"GHI"',
    '5,"X4","closed","Old field",1,2,0,"NA","MX","MX-ROO","Town","yes",,"JKL"',
    '6,"X5","medium_airport","No code",1,2,0,"NA","MX","MX-ROO","Town","yes",,',
    '7,"X6","medium_airport","Duplicate code",1,2,0,"NA","MX","MX-ROO","Town","yes",,"CZM"',
  ].join('\n');
  assert.deepEqual(parseCsv('a,"b,c"\n"d""e",f')[1], ['d"e', 'f']);
  const data = buildAirports(csv);
  assert.equal(data.schema, 'airports-v1');
  assert.deepEqual(data.airports, [
    ['ABC', 1, 2, 2, 'Strip, "North"', 'Town', 'MX'],
    ['CZM', 20.5224, -86.9256, 0, 'Cozumel International Airport', 'Cozumel', 'MX'],
  ]);
});

test('the published dataset is well formed', () => {
  const data = require('../../datasets/airports.json');
  assert.equal(data.schema, 'airports-v1');
  assert.ok(data.airports.length > 3000);
  const codes = new Set();
  for (const [iata, lat, lon, size, name, , country] of data.airports) {
    assert.match(iata, /^[A-Z]{3}$/);
    assert.ok(!codes.has(iata));
    codes.add(iata);
    assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    assert.ok([0, 1, 2].includes(size));
    assert.ok(name);
    assert.match(country, /^[A-Z]{2}$|^$/);
  }
});
