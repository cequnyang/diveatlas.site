// A dive site's score for the current month, taken from the scores computed when the site was built
// (tools/precompute_site_scores.js) instead of from the outlook grid, which is a 1.5 MB download.
//
// A precomputed score is shown only when everything that could make it differ from the grid's own
// answer is known to agree with the data the page will use:
//   - the outlook data version and the scoring version it was computed from are those of the manifest,
//   - it was computed by the code this page runs: the stamp the build puts on the scores (a version made
//     from the sampling code, the land mask and this rule, tools/scoring_inputs_version.js) is the one
//     the page script carries, so scores from before a change to any of them are never shown,
//   - the score bands are the manifest's,
//   - it was computed for these very coordinates (the page's record may be newer than the build),
//   - it holds twelve months.
// Otherwise decide() answers null and the rating card works the score out from the grid, as before.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasPrecomputedScore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BANDS = ['excellent', 'good', 'fair'];
  const microdegrees = value => Math.round(Number(value) * 1e6);

  // The words js/dive-experience-outlook-map.js scoreLabel() gives (tests/unit/site-score-precomputed.test.js compares them).
  function label(score, thresholds) {
    return score >= thresholds.excellent ? 'Excellent' : score >= thresholds.good ? 'Good'
      : score >= thresholds.fair ? 'Fair' : 'Challenging';
  }

  const validScore = value => value === null || (Number.isInteger(value) && value >= 0 && value <= 100);
  const validBands = bands => Boolean(bands) && BANDS.every(key => Number.isFinite(bands[key]));

  // The twelve scores a built page carries on its rating card, as a record; null when it has none.
  function fromAttributes(dataset, location) {
    const months = dataset?.ratingMonths;
    if (typeof months !== 'string' || !dataset.ratingDataVersion || !dataset.ratingScoringVersion || !dataset.ratingInputsVersion) return null;
    const parts = months.split(',');
    if (parts.length !== 12 || parts.some(part => part !== '' && !/^\d{1,3}$/.test(part))) return null;
    const bands = String(dataset.ratingThresholds || '').split(',').map(Number);
    if (bands.length !== 3) return null;
    return {
      outlookDataVersion: dataset.ratingDataVersion,
      scoringVersion: dataset.ratingScoringVersion,
      inputsVersion: dataset.ratingInputsVersion,
      thresholds: { excellent: bands[0], good: bands[1], fair: bands[2] },
      scores: parts.map(part => part === '' ? null : Number(part)),
      // The build wrote these months only for the coordinates the page carries.
      coordinates: [microdegrees(location.lat), microdegrees(location.lng)]
    };
  }

  // { state: 'ready', score, label } | { state: 'unavailable' } | null (work it out from the grid).
  function decide(record, manifest, location, month, inputsVersion) {
    if (!record || !manifest || !Number.isInteger(month) || month < 1 || month > 12) return null;
    if (typeof inputsVersion !== 'string' || !inputsVersion || record.inputsVersion !== inputsVersion) return null;
    if (!record.outlookDataVersion || record.outlookDataVersion !== manifest.dataVersion) return null;
    if (!record.scoringVersion || record.scoringVersion !== manifest.scoringVersion) return null;
    const bands = manifest.scoring?.overallThresholds;
    if (!validBands(bands) || !validBands(record.thresholds) || BANDS.some(key => record.thresholds[key] !== bands[key])) return null;
    if (!Array.isArray(record.coordinates) || record.coordinates.length !== 2 ||
        record.coordinates[0] !== microdegrees(location?.lat) || record.coordinates[1] !== microdegrees(location?.lng)) return null;
    if (!Array.isArray(record.scores) || record.scores.length !== 12 || !record.scores.every(validScore)) return null;
    const score = record.scores[month - 1];
    return score === null ? { state: 'unavailable' } : { state: 'ready', score, label: label(score, bands) };
  }

  return Object.freeze({ decide, fromAttributes, label, microdegrees });
});
