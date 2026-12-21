// Shareable dive log links: the logged sites packed into the /dive-log/ link's #log= fragment.
// The fragment never reaches the server, so a shared log needs no account and no storage;
// the receiving page decodes it and shows it read-only.
(function attachDiveLogShare(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDiveLogShare = api;
})(typeof window === 'undefined' ? globalThis : window, function buildDiveLogShare(root) {
  'use strict';
  const VERSION = 1;
  const MAX_SITES = 500;
  const MAX_PAYLOAD = 200000;
  const ID = /^[A-Za-z0-9-]{1,150}$/;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const PARAM = 'log';
  const SPECIES = /^[a-z0-9-]{1,80}$/;
  const MAX_SPECIES = 300;

  const short = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const round = value => Math.round(value * 1e4) / 1e4;

  function toBase64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return root.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(text) {
    if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Not base64url');
    const binary = root.atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }
  const canCompress = () => typeof root.CompressionStream === 'function' && typeof root.DecompressionStream === 'function';
  async function pipe(bytes, Stream) {
    const stream = new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // One compact row per site: id, name, lat, lng, country, region, date.
  function pack(entries) {
    return (Array.isArray(entries) ? entries : []).slice(0, MAX_SITES).map(entry => {
      const row = [entry.id, entry.name, round(entry.lat), round(entry.lng), entry.country || '', entry.region || ''];
      if (entry.date) row.push(entry.date);
      return row;
    });
  }
  function unpackRow(row) {
    if (!Array.isArray(row)) return null;
    const [id, rawName, lat, lng, country, region, date] = row;
    const name = short(rawName, 300);
    if (typeof id !== 'string' || !ID.test(id) || !name || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 360) return null;
    return {
      id, name, lat, lng,
      country: short(country, 120),
      region: short(region, 160),
      date: typeof date === 'string' && DATE.test(date) ? date : null
    };
  }

  // The marine life list travels as species slugs in an optional 'l' field; older pages ignore it.
  const cleanSpecies = list => [...new Set((Array.isArray(list) ? list : [])
    .filter(slug => typeof slug === 'string' && SPECIES.test(slug)))].slice(0, MAX_SPECIES);

  // The fragment value: 'z' + deflated JSON, or 'j' + plain JSON where the browser cannot compress.
  async function encode(entries, species) {
    const payload = {v: VERSION, s: pack(entries)};
    const seen = cleanSpecies(species);
    if (seen.length) payload.l = seen;
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    if (canCompress()) return `z${toBase64Url(await pipe(bytes, root.CompressionStream))}`;
    return `j${toBase64Url(bytes)}`;
  }

  // Resolves to {sites, species} from the link, or null when it is damaged or from a newer format.
  async function decodeLog(value) {
    try {
      const text = String(value || '');
      if (text.length < 2 || text.length > MAX_PAYLOAD) return null;
      let bytes = fromBase64Url(text.slice(1));
      if (text[0] === 'z') {
        if (!canCompress()) return null;
        bytes = await pipe(bytes, root.DecompressionStream);
      } else if (text[0] !== 'j') return null;
      const raw = JSON.parse(new TextDecoder().decode(bytes));
      if (raw?.v !== VERSION || !Array.isArray(raw.s)) return null;
      const seen = new Set();
      const sites = raw.s.slice(0, MAX_SITES).map(unpackRow)
        .filter(entry => entry && !seen.has(entry.id) && seen.add(entry.id));
      return {sites, species: cleanSpecies(raw.l)};
    } catch (_) {
      return null;
    }
  }
  // The sites alone.
  const decode = async value => (await decodeLog(value))?.sites ?? null;

  // The fragment's log= value, or null when the link has none.
  function fromHash(hash) {
    const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    return params.has(PARAM) ? params.get(PARAM) : null;
  }

  async function link(entries, origin, species) {
    return `${origin}/dive-log/#${PARAM}=${await encode(entries, species)}`;
  }

  return Object.freeze({encode, decode, decodeLog, fromHash, link, MAX_SITES, MAX_SPECIES});
});
