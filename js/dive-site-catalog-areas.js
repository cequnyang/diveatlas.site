// The map catalog, split into 10-degree areas by tools/dive_site_slim_catalog.py
// (data/dive-site-catalog/v1/). Each area lists its rows' catalog positions as
// gaps, their UUIDs as base64 bytes and the rows with [12] left as 0. Decoding
// every area gives back the slim catalog's rows in their original order.
const ROOT = 'data/dive-site-catalog/v1/';
const FORMAT = 'diveatlas-catalog-areas-v1';
const ID_FIELD = 12;
const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'));

function uuidAt(bytes, offset) {
  let hex = '';
  for (let index = 0; index < 16; index += 1) {
    hex += HEX[bytes[offset + index]];
    if (index === 3 || index === 5 || index === 7 || index === 9) hex += '-';
  }
  return hex;
}

function base64Bytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// Writes one area's rows into their catalog positions; returns how many.
export function decodeArea(area, rows) {
  const ids = base64Bytes(area.ids);
  if (area.order.length !== area.rows.length || ids.length !== area.rows.length * 16) {
    throw new Error('Dive-site catalog area is inconsistent.');
  }
  let position = -1;
  area.rows.forEach((row, index) => {
    position += area.order[index];
    if (position >= rows.length || rows[position] !== undefined) throw new Error('Dive-site catalog positions overlap.');
    row[ID_FIELD] = uuidAt(ids, index * 16);
    rows[position] = row;
  });
  return area.rows.length;
}

async function fetchJson(path) {
  // A relative data/ path: js/data-assets.js sends it to the R2 release in production.
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Dive-site catalog ${path}: HTTP ${response.status}`);
  return response.json();
}

export async function loadDiveSiteCatalog({ load = fetchJson } = {}) {
  const index = await load(`${ROOT}index.json`);
  if (index.format !== FORMAT) throw new Error(`Unsupported dive-site catalog format: ${index.format}`);
  const rows = new Array(index.sites);
  await Promise.all(Object.entries(index.areas).map(async ([key, count]) => {
    if (decodeArea(await load(`${ROOT}${key}.json`), rows) !== count) {
      throw new Error(`Dive-site catalog area ${key} has the wrong number of sites.`);
    }
  }));
  for (let position = 0; position < rows.length; position += 1) {
    if (rows[position] === undefined) throw new Error('Dive-site catalog is missing sites.');
  }
  return { rows, evidenceAreas: index.evidenceAreas };
}
