// The dive sites a visitor opened most recently on the map, newest first.
// Kept in this browser only (localStorage); the map's empty search menu lists
// them so a returning visitor can get back to a site in one tap.
(function (root) {
  const STORAGE_KEY = 'diveatlas-recent-sites-v1';
  const LIMIT = 8;

  function storageOf(storage) {
    if (storage) return storage;
    try { return root.localStorage || null; } catch (_) { return null; }
  }

  function normalizeId(id) {
    return String(id ?? '').trim().toLowerCase();
  }

  function list(storage) {
    const target = storageOf(storage);
    if (!target) return [];
    try {
      const value = JSON.parse(target.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(value)) return [];
      return [...new Set(value.map(normalizeId).filter(Boolean))].slice(0, LIMIT);
    } catch (_) {
      return [];
    }
  }

  function record(id, storage) {
    const siteId = normalizeId(id);
    const current = list(storage);
    if (!siteId) return current;
    const next = [siteId, ...current.filter(value => value !== siteId)].slice(0, LIMIT);
    const target = storageOf(storage);
    try { target?.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) {}
    return next;
  }

  function clear(storage) {
    const target = storageOf(storage);
    try { target?.removeItem(STORAGE_KEY); } catch (_) {}
  }

  // Map stored ids to catalog indices, skipping sites the catalog no longer has.
  function resolve(ids, indexById) {
    return ids.map(id => indexById.get(id)).filter(index => Number.isInteger(index));
  }

  const api = { STORAGE_KEY, LIMIT, list, record, clear, resolve };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasRecentSites = api;
})(typeof window !== 'undefined' ? window : globalThis);
