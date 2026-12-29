// The dive-site popup's twelve months: each month's rating and its typical water
// temperature, clarity and wave height, from datasets/site-months/ (written by
// tools/build_site_monthly_ratings.js). One shard is requested when a popup opens.
(function (root) {
  'use strict';
  const DATA_ROOT = '/datasets/site-months/';
  // The shards' content hash, written by the build that writes them.
  const DATA_VERSION = '?v=4bc69af87d11f4ea';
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
  // Which months are best here: each month's points short of the site's own best,
  // as the season bar's four shades, strongest first. A year within FLAT points
  // has no best month, and all stand alike.
  const SHADES = [[2, 'excellent'], [5, 'good'], [10, 'fair'], [Infinity, 'challenging']];
  const FLAT = 4;
  const rated = scores => scores.filter(score => score != null);
  const flat = scores => Math.max(...rated(scores)) - Math.min(...rated(scores)) <= FLAT;
  function shades(scores) {
    const best = Math.max(...rated(scores)), even = flat(scores);
    return scores.map(score => score == null ? null : even ? SHADES[0][1] : SHADES.find(([short]) => best - score <= short)[1]);
  }
  // The strongest months as a bitmask (bit 0 = January); none for a flat year.
  function bestMonths(scores) {
    if (flat(scores)) return 0;
    return shades(scores).reduce((mask, shade, index) => shade === SHADES[0][1] ? mask | (1 << index) : mask, 0);
  }
  // Narrow month names; numbers where a language has none of one character.
  function initials(lang) {
    const format = new Intl.DateTimeFormat(lang || 'en', { month: 'narrow', timeZone: 'UTC' });
    const names = Array.from({ length: 12 }, (_, index) => format.format(Date.UTC(2024, index, 15)));
    return names.every(name => Array.from(name).length === 1) ? names : names.map((_, index) => String(index + 1));
  }

  // A shard that does not arrive is given up on after the same limits as the rating grid's files
  // (js/dive-site-rating-card.js): this long for a first answer, this long without more of the body.
  const ANSWER_LIMIT_MS = 45000;
  const STALL_LIMIT_MS = 15000;
  async function fetchJson(url) {
    const controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), ANSWER_LIMIT_MS);
    try {
      const response = await root.fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), STALL_LIMIT_MS);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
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
  // Known to have no score in any month: nothing for the monthly popup to show.
  const unscored = siteId => Boolean(files.get(shardName(siteId))?.none.includes(key(siteId)));
  // A failed load answers null, and is tried again the next time.
  function load(siteId) {
    const name = shardName(siteId);
    if (!requests.has(name)) {
      failed.delete(name);
      requests.set(name, fetchJson(`${DATA_ROOT}${name}${DATA_VERSION}`)
        .then(data => { files.set(name, data); return data; })
        .catch(error => { requests.delete(name); failed.add(name); throw error; }));
    }
    return requests.get(name).then(shard => decode(shard, siteId)).catch(() => null);
  }

  // What a page needs to show the site's score without the outlook grid (js/site-score-precomputed.js):
  // the data the scores were computed from and where the site was. A site with no score has twelve nulls.
  // null when the site is not in the data.
  function record(shard, siteId) {
    const name = key(siteId);
    const data = decode(shard, siteId);
    if (!data && !shard.none?.includes(name)) return null;
    const at = shard.coordinates?.[name];
    return {
      outlookDataVersion: shard.outlookDataVersion, scoringVersion: shard.scoringVersion, inputsVersion: shard.inputsVersion,
      thresholds: shard.thresholds,
      scores: data ? data.scores : Array(12).fill(null), coordinates: Array.isArray(at) ? at : null
    };
  }
  // The same request as load(); null when the shard cannot be read.
  function loadRecord(siteId) {
    return load(siteId).then(() => record(files.get(shardName(siteId)), siteId)).catch(() => null);
  }

  const api = { DATA_VERSION, ANSWER_LIMIT_MS, STALL_LIMIT_MS, KEY_LENGTH, decode, record, shades, bestMonths, initials, peek, unscored, load, loadRecord };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteMonths = api;
})(typeof window === 'object' ? window : globalThis);
