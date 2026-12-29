#!/usr/bin/env node
// One version for everything that decides what score a place gets, taken from the files themselves:
// the browser's sampling code, the land mask, the build's sampling code and the rule that decides
// whether a precomputed score may be shown. Precomputed scores (the shards and the static pages) and the
// rating card are each stamped with it, and the card shows a precomputed score only when the two
// stamps are equal. Change any of these files and every stamp made before no longer matches, so a page
// or shard from before the change, in a cache or in an old deployment, falls back to sampling the grid;
// nobody has to raise a version number.
//
//   node tools/scoring_inputs_version.js        prints the version
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
// Their paths are part of the hash, so renaming one changes it too.
const FILES = [
  'js/dive-experience-outlook-map.js',
  'datasets/dive-experience-land-mask-v1.bin.gz',
  'tools/build_site_monthly_ratings.js',
  'tools/precompute_site_scores.js',
  'js/site-score-precomputed.js'
];

function scoringInputsVersion(root = ROOT) {
  const hash = crypto.createHash('sha256');
  for (const name of FILES) {
    let bytes = fs.readFileSync(path.join(root, name));
    // A checkout with Windows line endings is the same source.
    if (name.endsWith('.js')) bytes = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    hash.update(`${name}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

module.exports = { scoringInputsVersion, FILES };
if (require.main === module) console.log(scoringInputsVersion());
