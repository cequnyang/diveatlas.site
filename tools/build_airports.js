#!/usr/bin/env node
// Builds datasets/airports.json, the airports dive site pages list under
// "Nearest airports", from OurAirports' public-domain airports.csv:
//   curl -LO https://davidmegginson.github.io/ourairports-data/airports.csv
//   node tools/build_airports.js airports.csv
// Kept: open airports with scheduled passenger flights and an IATA code.

const fs = require('node:fs');
const path = require('node:path');

const SIZES = { large_airport: 0, medium_airport: 1, small_airport: 2 };
const OUTPUT = path.resolve(__dirname, '..', 'datasets', 'airports.json');

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function buildAirports(csvText) {
  const [header, ...rows] = parseCsv(csvText);
  const col = Object.fromEntries(header.map((name, index) => [name, index]));
  const seen = new Set();
  const airports = [];
  for (const row of rows) {
    const size = SIZES[row[col.type]];
    const iata = (row[col.iata_code] || '').trim().toUpperCase();
    const lat = Number(row[col.latitude_deg]);
    const lon = Number(row[col.longitude_deg]);
    if (size === undefined || row[col.scheduled_service] !== 'yes' || !/^[A-Z]{3}$/.test(iata) || seen.has(iata)) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    seen.add(iata);
    airports.push([iata, Number(lat.toFixed(4)), Number(lon.toFixed(4)), size,
      row[col.name].trim(), (row[col.municipality] || '').trim(), (row[col.iso_country] || '').trim()]);
  }
  airports.sort((a, b) => a[0].localeCompare(b[0]));
  return {
    schema: 'airports-v1',
    source: 'OurAirports (https://ourairports.com/data/), public domain',
    fields: ['iata', 'lat', 'lon', 'size', 'name', 'municipality', 'country'],
    sizes: ['large', 'medium', 'small'],
    airports,
  };
}

if (require.main === module) {
  const input = process.argv[2];
  if (!input) {
    console.error('Usage: node tools/build_airports.js <airports.csv>');
    process.exit(2);
  }
  const data = buildAirports(fs.readFileSync(input, 'utf8'));
  const json = JSON.stringify(data).replace(/\],\[/g, '],\n[');
  fs.writeFileSync(OUTPUT, `${json}\n`);
  console.log(`Wrote ${data.airports.length} airports to ${path.relative(process.cwd(), OUTPUT)}`);
}

module.exports = { buildAirports, parseCsv };
