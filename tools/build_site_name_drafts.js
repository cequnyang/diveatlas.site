#!/usr/bin/env node
// Builds datasets/dive-site-name-drafts/<lang>.json.gz from the hourly drafting
// job's output (data/.build/site-name-drafts/output/batch-NNN.json, written by
// the "diveatlas-site-name-drafts" scheduled task under its RULES.md).
//
// Each draft is a site-specific AI-drafted display name. The browser shows one
// only when no verified, catalogued or researched search name exists for that
// site and language (js/dive-site-name-localization.js). A null draft means the
// original name stays, so it is left out.
//
//   node tools/build_site_name_drafts.js [input-dir]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const LANGUAGES = ['zh', 'zh-TW', 'ja', 'ko', 'ru', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'no', 'id'];
const SCHEMA = 'dive-site-name-drafts-v1';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function collect(inputDir) {
  const byLanguage = Object.fromEntries(LANGUAGES.map(language => [language, {}]));
  const seen = new Set();
  const files = fs.readdirSync(inputDir).filter(name => /^batch-\d{3}\.json$/.test(name)).sort();
  if (!files.length) throw new Error(`No batch-NNN.json files in ${inputDir}`);
  for (const file of files) {
    for (const entry of JSON.parse(fs.readFileSync(path.join(inputDir, file), 'utf8'))) {
      if (!ID.test(entry?.id || '')) throw new Error(`${file}: bad id ${entry?.id}`);
      if (seen.has(entry.id)) throw new Error(`${file}: duplicate id ${entry.id}`);
      seen.add(entry.id);
      for (const language of LANGUAGES) {
        if (!Object.prototype.hasOwnProperty.call(entry.names || {}, language)) throw new Error(`${file}: ${entry.id} lacks ${language}`);
        const name = entry.names[language];
        if (name === null) continue;
        if (typeof name !== 'string' || !name.trim() || name.length > 120) throw new Error(`${file}: ${entry.id} has a bad ${language} name`);
        byLanguage[language][entry.id] = name.trim();
      }
    }
  }
  return { byLanguage, ids: [...seen] };
}

// Random UUIDs barely compress, so names are keyed by the shortest prefix of the
// dash-free ID (at least 8 hex digits) that is unique across every known site:
// the full dataset when it is present locally, else the drafted sites.
const key = (id, keyLength) => id.replace(/-/g, '').slice(0, keyLength);

function knownSiteIds(draftIds) {
  const dataset = path.join(ROOT, 'datasets', 'dive-sites.js');
  if (!fs.existsSync(dataset)) return draftIds;
  const context = { window: {} };
  require('node:vm').runInNewContext(fs.readFileSync(dataset, 'utf8'), context);
  const ids = (context.window.DIVE_SITES_DATA || []).map(site => String(site?.[12] || '').trim()).filter(Boolean);
  const missing = draftIds.filter(id => !ids.includes(id));
  if (missing.length) throw new Error(`${missing.length} drafted sites are not in datasets/dive-sites.js, e.g. ${missing[0]}`);
  return ids;
}

function uniqueKeyLength(ids) {
  for (let keyLength = 8; keyLength <= 32; keyLength += 1) {
    if (new Set(ids.map(id => key(id, keyLength))).size === ids.length) return keyLength;
  }
  throw new Error('Site IDs are not unique');
}

function write(byLanguage, outputDir, keyLength) {
  fs.mkdirSync(outputDir, { recursive: true });
  for (const language of LANGUAGES) {
    const byKey = Object.fromEntries(Object.entries(byLanguage[language])
      .map(([id, name]) => [key(id, keyLength), name]).sort(([a], [b]) => (a < b ? -1 : 1)));
    const json = JSON.stringify({ schema: SCHEMA, language, keyLength, byKey });
    // mtime 0 keeps the gzip bytes identical for identical input.
    fs.writeFileSync(path.join(outputDir, `${language}.json.gz`), zlib.gzipSync(Buffer.from(json), { level: 9, mtime: 0 }));
    console.log(`${language}: ${Object.keys(byKey).length} names`);
  }
}

if (require.main === module) {
  const inputDir = path.resolve(process.argv[2] || path.join(ROOT, 'data', '.build', 'site-name-drafts', 'output'));
  const { byLanguage, ids } = collect(inputDir);
  const keyLength = uniqueKeyLength(knownSiteIds(ids));
  write(byLanguage, path.join(ROOT, 'datasets', 'dive-site-name-drafts'), keyLength);
  console.log(`${ids.length} sites, ${keyLength}-digit keys`);
}

module.exports = { LANGUAGES, SCHEMA, collect, key };
