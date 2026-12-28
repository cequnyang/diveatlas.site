'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { visibleSummary } = require('../../js/site-intro-summary.js');

const root = path.resolve(__dirname, '../..');
const OBIS = 'The Ocean Biodiversity Information System (OBIS) has records of 20 species within about 2 km of the site, made between 2018 and 2026.';
const cases = [
  [`Blue Hole, Dahab in Red Sea, Egypt is a marine dive site with drift diving, a reef and a wall. It is a shore-entry dive. ${OBIS}`, 'Blue Hole, Dahab', 'Red Sea, Egypt', OBIS],
  [`A river site with polished rock formations. Tegna is a river dive site with a reef. ${OBIS}`, 'Tegna', '', `A river site with polished rock formations. ${OBIS}`],
  ['Whip corals and gorgonians. Foo in Spain is a dive site with a wall. It is reached by boat. SSI\'s profile gives 20 m.', 'Foo', 'Spain', 'Whip corals and gorgonians. SSI\'s profile gives 20 m.'],
  ['Pilar is a marine dive site with a reef. It is reached by boat.', 'Pilar', '', ''],
  ['West Seal Dog is a dive site with a cave.', 'West Seal Dog', '', ''],
  [`alfasma in Saudi Arabia is a dive site with a reef. ${OBIS}`, 'Alfasma', 'Saudi Arabia', OBIS],
  [`Monito in Puerto Rico / U.S. Virgin Islands, United States is a marine dive site. ${OBIS}`, 'Monito', 'Puerto Rico / U.S. Virgin Islands, United States', OBIS],
  ['Mercers Lake is a lake dive site.', 'Mercers Lake - Redhill', '', ''],
  ['El Faro is a beach-entry dive site on La Palma\'s southern coast.', 'El Faro', '', 'El Faro is a beach-entry dive site on La Palma\'s southern coast.'],
  ['It is listed on the US National Register of Historic Places.', 'Foo', '', 'It is listed on the US National Register of Historic Places.'],
  ['Pilar is a dive site with a reef and a dragon.', 'Pilar', '', 'Pilar is a dive site with a reef and a dragon.'],
  ['Other is a dive site with a reef.', 'Foo', '', 'Other is a dive site with a reef.'],
  ['Foo (the old one) is a dive site with a reef. Bar.', 'Foo (the old one)', '', 'Bar.'],
  ['', 'Foo', '', ''],
];

function python(rows) {
  const code = 'import json,sys; sys.path.insert(0, "tools"); from intro_summary import visible_summary; '
    + 'rows = json.load(sys.stdin); sys.stdout.reconfigure(encoding="utf-8"); '
    + 'sys.stdout.write(json.dumps([visible_summary(*row) for row in rows], ensure_ascii=False))';
  return JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code],
    { cwd: root, input: JSON.stringify(rows), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }));
}

test('the page leaves out only whole template sentences', () => {
  for (const [description, name, place, expected] of cases) assert.equal(visibleSummary(description, name, place), expected, description);
});

test('the browser and the page build agree', () => {
  const rows = cases.map(([description, name, place]) => [description, name, place]);
  assert.deepEqual(python(rows), rows.map(([description, name, place]) => visibleSummary(description, name, place)));
});
