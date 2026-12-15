// The map catalog, split into 10-degree areas by tools/dive_site_slim_catalog.py
// (data/dive-site-catalog/v1/). Each area lists its rows' catalog positions as
// gaps, their UUIDs as base64 bytes and the rows with [12] left as 0. Decoding
// every area gives back the slim catalog's rows in their original order.
// all.json holds every area, for loading the whole catalog in one request;
// index.json lists the areas, so the map can first load just those in view;
// overview.json holds the zoom 2-6 clusters, for a zoomed-out first view.
const ROOT = 'data/dive-site-catalog/v1/';
const FORMAT = 'diveatlas-catalog-areas-v1';
const OVERVIEW_FORMAT = 'diveatlas-catalog-overview-v1';
const ID_FIELD = 12;
const AREA_DEGREES = 10;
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
  // index.html may have started this file already (#diveSiteCatalogEarly).
  const early = globalThis.DiveAtlasCatalogEarly?.take(path);
  if (early) return early.catch(() => fetchJsonNow(path));
  return fetchJsonNow(path);
}

async function fetchJsonNow(path) {
  // A relative data/ path: js/data-assets.js sends it to the R2 release in production.
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Dive-site catalog ${path}: HTTP ${response.status}`);
  return response.json();
}

export async function loadDiveSiteCatalog({ load = fetchJson } = {}) {
  const catalog = await load(`${ROOT}all.json`);
  if (catalog.format !== FORMAT) throw new Error(`Unsupported dive-site catalog format: ${catalog.format}`);
  const rows = new Array(catalog.sites);
  for (const area of Object.values(catalog.areas)) decodeArea(area, rows);
  for (let position = 0; position < rows.length; position += 1) {
    if (rows[position] === undefined) throw new Error('Dive-site catalog is missing sites.');
  }
  return { rows, evidenceAreas: catalog.evidenceAreas };
}

// The area keys (tools/dive_site_slim_catalog.py area_key) that cover a
// south/west/north/east box, longitudes unwrapped; null past `limit` keys.
export function areaKeysInBounds({ south, west, north, east }, limit) {
  if (!(east - west < 360)) return null;
  const keys = new Set();
  const firstRow = Math.max(-9, Math.floor(south / AREA_DEGREES));
  const lastRow = Math.min(9, Math.floor(north / AREA_DEGREES));
  for (let row = firstRow; row <= lastRow; row += 1) {
    for (let column = Math.floor(west / AREA_DEGREES); column <= Math.floor(east / AREA_DEGREES); column += 1) {
      keys.add(`${row}_${(((column + 18) % 36) + 36) % 36 - 18}`);
      if (keys.size > limit) return null;
    }
  }
  return [...keys];
}

// Loads only the areas (await pickKeys(listed area keys)) names. The rows sit at their
// catalog positions in an array as long as the whole catalog; the rest are empty.
export async function loadDiveSiteAreas(pickKeys, { load = fetchJson } = {}) {
  const index = await load(`${ROOT}index.json`);
  if (index.format !== FORMAT) throw new Error(`Unsupported dive-site catalog format: ${index.format}`);
  const keys = ((await pickKeys(Object.keys(index.areas))) || []).filter(key => Object.hasOwn(index.areas, key));
  const rows = new Array(index.sites);
  await Promise.all(keys.map(async key => {
    if (decodeArea(await load(`${ROOT}${key}.json`), rows) !== index.areas[key]) {
      throw new Error(`Dive-site catalog area ${key} has the wrong number of sites.`);
    }
  }));
  return rows;
}

// The map's zoom 2-6 dive-site clusters (tools/dive_site_slim_catalog.py
// overview): { lods: [{ zooms, cells }], singles: { position: row } }.
export async function loadDiveSiteOverview({ load = fetchJson } = {}) {
  const overview = await load(`${ROOT}overview.json`);
  if (overview.format !== OVERVIEW_FORMAT) throw new Error(`Unsupported dive-site overview format: ${overview.format}`);
  return overview;
}
