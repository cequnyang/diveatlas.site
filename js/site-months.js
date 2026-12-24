// The dive-site popup's twelve months: each month's rating and its typical water
// temperature, clarity and wave height, from datasets/site-months/ (written by
// tools/build_site_monthly_ratings.js). One shard is requested when a popup opens.
(function (root) {
  'use strict';
  const DATA_ROOT = '/datasets/site-months/';
  // The shards' content hash, written by the build that writes them.
  const DATA_VERSION = '?v=c0081c90281fb8f9';
  const KEY_LENGTH = 13;
  const key = siteId => String(siteId).slice(0, KEY_LENGTH).toLowerCase();
  const shardName = siteId => `${String(siteId).slice(0, 2).toLowerCase()}.json`;

  // Twelve values stored as differences from the month before that has one.
  function twelve(differences, from, scale) {
    let previous = 0;
    return differences.slice(from, from + 12).map(difference => {
      if (difference == null) return null;
      previous += difference;
      return previous * scale;
    });
  }
  // null when the site is not in the data.
  function decode(shard, siteId) {
    const stored = shard.sites?.[key(siteId)];
    if (!stored) return null;
    const [temperature, clarity, waves] = shard.scales;
    return {
      thresholds: shard.thresholds,
      scores: twelve(stored, 0, 1),
      temperature: twelve(stored, 12, temperature),
      clarity: twelve(stored, 24, clarity),
      waves: twelve(stored, 36, waves)
    };
  }
  // The outlook's own bands.
  function level(score, thresholds) {
    if (score == null) return null;
    return score >= thresholds.excellent ? 'Excellent' : score >= thresholds.good ? 'Good'
      : score >= thresholds.fair ? 'Fair' : 'Challenging';
  }
  // Narrow month names; numbers where a language has none of one character.
  function initials(lang) {
    const format = new Intl.DateTimeFormat(lang || 'en', { month: 'narrow', timeZone: 'UTC' });
    const names = Array.from({ length: 12 }, (_, index) => format.format(Date.UTC(2024, index, 15)));
    return names.every(name => Array.from(name).length === 1) ? names : names.map((_, index) => String(index + 1));
  }

  const files = new Map();
  const requests = new Map();
  const failed = new Set();
  // undefined while unknown; null when there is nothing to show.
  function peek(siteId) {
    const shard = files.get(shardName(siteId));
    if (shard) return decode(shard, siteId);
    return failed.has(shardName(siteId)) ? null : undefined;
  }
  // A failed load answers null, and is tried again the next time.
  function load(siteId) {
    const name = shardName(siteId);
    if (!requests.has(name)) {
      failed.delete(name);
      requests.set(name, root.fetch(`${DATA_ROOT}${name}${DATA_VERSION}`)
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then(data => { files.set(name, data); return data; })
        .catch(error => { requests.delete(name); failed.add(name); throw error; }));
    }
    return requests.get(name).then(shard => decode(shard, siteId)).catch(() => null);
  }

  const api = { DATA_VERSION, KEY_LENGTH, decode, level, initials, peek, load };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteMonths = api;
})(typeof window === 'object' ? window : globalThis);
