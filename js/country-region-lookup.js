// Boundaries load one 10-degree cell at a time from assets/boundary-tiles/,
// built by tools/boundary_tiles.py from the country and maritime datasets:
// a lookup fetches a few KB instead of both whole files (about 2.9 MB).
// The header's URL carries its content hash: Cloudflare keeps /assets/ files for
// a month, and a new build must not be served an old header.
import headerVersion from './boundary-tiles-version.js';

const tileRoot = new URL('../assets/boundary-tiles/', import.meta.url);
const EMPTY_CELL = Object.freeze({
  countries: { type:'FeatureCollection', features:[] },
  zones: { type:'FeatureCollection', features:[], countries:{} }
});
let indexPromise;
const cellPromises = new Map();

async function fetchJson(name) {
  const response = await fetch(new URL(name, tileRoot));
  if (!response.ok) throw new Error(`Boundary request failed (${response.status}).`);
  return response.json();
}

function loadIndex() {
  indexPromise ||= fetchJson(`index.json?v=${headerVersion}`).catch(error => {
    indexPromise = null;
    throw error;
  });
  return indexPromise;
}

// Cell features keep only outer rings, clipped to the cell.
function featureCollection(features) {
  return {
    type:'FeatureCollection',
    features:features.map(feature => ({
      type:'Feature',
      properties:feature.properties,
      geometry:{ type:'MultiPolygon', coordinates:feature.rings.map(ring => [ring]) }
    }))
  };
}

export function boundaryCellKey(point, degrees = 10) {
  const normalized = normalizedPoint(point);
  if (!normalized) return null;
  return `${Math.floor(normalized.latitude / degrees)}_${Math.floor(normalized.longitude / degrees)}`;
}

async function loadCell(point) {
  const index = await loadIndex();
  const key = boundaryCellKey(point, index.degrees);
  if (!key || !index.cells.includes(key)) return EMPTY_CELL;
  if (!cellPromises.has(key)) {
    cellPromises.set(key, fetchJson(`${key}.json?v=${index.version}`).then(cell => ({
      countries:featureCollection(cell.land),
      zones:{ ...featureCollection(cell.sea), countries:cell.countries }
    })).catch(error => {
      cellPromises.delete(key);
      throw error;
    }));
  }
  return cellPromises.get(key);
}

function ringContainsPoint(ring, longitude, latitude) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > latitude) !== (y2 > latitude) &&
        longitude < ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function polygonContainsPoint(rings, longitude, latitude) {
  // Lakes still belong to their surrounding country, so polygon holes are intentionally ignored.
  return Boolean(rings?.[0] && ringContainsPoint(rings[0], longitude, latitude));
}

function geometryContainsPoint(geometry, longitude, latitude) {
  if (geometry?.type === 'Polygon') return polygonContainsPoint(geometry.coordinates, longitude, latitude);
  if (geometry?.type === 'MultiPolygon') {
    return geometry.coordinates.some(polygon => polygonContainsPoint(polygon, longitude, latitude));
  }
  return false;
}

function normalizedPoint(point) {
  if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lng)) return null;
  return { longitude:((point.lng + 180) % 360 + 360) % 360 - 180, latitude:point.lat };
}

export function findCountryAtLocation(point, featureCollection) {
  const normalized = normalizedPoint(point);
  if (!normalized) return null;
  return featureCollection?.features?.find(feature =>
    geometryContainsPoint(feature.geometry, normalized.longitude, normalized.latitude)
  )?.properties || null;
}

function findMaritimeZonesAtLocation(point, featureCollection) {
  const normalized = normalizedPoint(point);
  if (!normalized) return [];
  return (featureCollection?.features || []).filter(feature =>
    geometryContainsPoint(feature.geometry, normalized.longitude, normalized.latitude)
  );
}

function maritimeResult(zones, countries) {
  const contested = zones.filter(zone => zone.properties.kind === 'Overlapping claim');
  if (contested.length) {
    const names = [...new Set(contested.flatMap(zone => zone.properties.sovereignIsos || [])
      .map(iso => countries[iso]?.name || iso))];
    return { kind:'ambiguous', names, zones:contested };
  }
  const joint = zones.filter(zone => zone.properties.kind === 'Joint regime');
  if (joint.length) {
    const names = [...new Set(joint.flatMap(zone => zone.properties.sovereignIsos || [])
      .map(iso => countries[iso]?.name || iso))];
    return { kind:'joint', names, zones:joint };
  }
  const exclusive = zones.filter(zone => zone.properties.kind === '200NM');
  const sovereignIsos = [...new Set(exclusive.flatMap(zone => zone.properties.sovereignIsos || []))];
  if (sovereignIsos.length !== 1) return null;
  const country = countries[sovereignIsos[0]];
  // Some EEZ records include a sovereign ISO and name but no country metadata entry.
  const sovereignNames = [...new Set(exclusive.flatMap(zone => zone.properties.sovereigns || [])
    .map(name => String(name || '').trim()).filter(Boolean))];
  const countryName = country?.name || (sovereignNames.length === 1 ? sovereignNames[0] : '');
  if (!countryName) return null;
  const properties = country?.name ? country : { ...(country || {}), name:countryName };
  const territory = [...new Set(exclusive.flatMap(zone => zone.properties.territories || []))]
    .find(name => name !== countryName);
  return { kind:'maritime', properties, territory };
}

export async function lookupCountryAtLocation(point) {
  const { countries, zones } = await loadCell(point);
  return lookupInBoundaries(point, countries, zones);
}

// The lookup over given land and maritime collections (whole or one cell).
export function lookupInBoundaries(point, countries, zones) {
  const land = findCountryAtLocation(point, countries);
  if (land) return { kind:'land', properties:land };
  return maritimeResult(findMaritimeZonesAtLocation(point, zones), zones.countries) || null;
}
