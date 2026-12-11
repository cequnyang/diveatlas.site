#!/usr/bin/env node
// Precompute what the browser translates on static dive-site pages, so the
// site-i18n Worker can serve /<lang>/dive-sites/<slug>/ without loading the
// full translation catalogs (Workers free plan: 10 ms CPU per request).
//
// Usage: node tools/build_page_translations.js <sites.json> <output-dir> <lang,lang,...>
//   sites.json: [{"id": "<uuid>", "name": "<English name>", "summary": "<English summary>",
//                 "languages": ["zh", ...]}]  (the versions its page declares in hreflang)
// Writes, under <output-dir>, for each listed language:
//   i18n/v1/ui/<lang>.json            fixed page UI text: {English: translated}
//   i18n/v1/sites/<lang>/<xx>.json    {uuid: [localized name, translated summary]} for the
//                                     sites with that version, sharded by the UUID's first two hex digits
//
// The translations are the browser's own: js/dive-site-detail-i18n.js rows,
// js/dive-site-name-localization.js with datasets/dive-site-name-translations.js and
// datasets/dive-site-name-drafts/<lang>.json.gz,
// and datasets/dive-site-summary-translations/<lang>.json.gz.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PREFIX = path.join('i18n', 'v1');

function detailI18n() {
  const source = fs.readFileSync(path.join(ROOT, 'js', 'dive-site-detail-i18n.js'), 'utf8').replace(/\r\n/g, '\n');
  const languagesMatch = source.match(/const languages = (\[[^\]]*\]);/);
  const start = source.indexOf('const rows = [');
  const end = source.indexOf('\n  ];\n', start);
  if (!languagesMatch || start < 0 || end < 0) throw new Error('Could not find the detail-page translation table.');
  const languages = vm.runInNewContext(languagesMatch[1]);
  const rows = vm.runInNewContext(source.slice(start + 'const rows = '.length, end + 4));
  return { languages, rows };
}

function nameLocalizer() {
  const sandbox = { console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['datasets/dive-site-name-translations.js', 'js/dive-site-name-localization.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  }
  if (!sandbox.DIVE_SITE_NAME_LOCALIZATION) throw new Error('Name localization did not initialize.');
  // The browser fetches drafted names per language; register them all here.
  const draftDir = path.join(ROOT, 'datasets', 'dive-site-name-drafts');
  for (const file of fs.existsSync(draftDir) ? fs.readdirSync(draftDir).filter(name => name.endsWith('.json.gz')) : []) {
    sandbox.DIVE_SITE_NAME_LOCALIZATION.registerDrafts(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(draftDir, file))).toString('utf8')));
  }
  return sandbox.DIVE_SITE_NAME_LOCALIZATION;
}

function summaries(language) {
  const file = path.join(ROOT, 'datasets', 'dive-site-summary-translations', `${language}.json.gz`);
  if (!fs.existsSync(file)) return {};
  const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  if (payload.schema !== 'dive-site-summary-translations-v1' || payload.language !== language) {
    throw new Error(`Unexpected summary translation dataset for ${language}.`);
  }
  return payload.byEnglish || {};
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`);
}

function main() {
  const [sitesFile, outputDir, languageList] = process.argv.slice(2);
  if (!sitesFile || !outputDir || !languageList) {
    throw new Error('Usage: build_page_translations.js <sites.json> <output-dir> <lang,lang,...>');
  }
  const sites = JSON.parse(fs.readFileSync(sitesFile, 'utf8'));
  const { languages, rows } = detailI18n();
  const published = languageList.split(',').filter(Boolean);
  const unknown = published.filter(language => !languages.includes(language));
  if (unknown.length) throw new Error(`Unknown page languages: ${unknown.join(', ')}`);
  const localizer = nameLocalizer();
  const summary = { languages: published, sites: sites.length, uiStrings: rows.length, versions: {} };

  for (const language of published) {
    const index = languages.indexOf(language);
    const ui = {};
    for (const [source, values] of rows) {
      if (typeof values[index] === 'string' && values[index]) ui[source] = values[index];
    }
    writeJson(path.join(outputDir, OUTPUT_PREFIX, 'ui', `${language}.json`), ui);

    const byEnglish = summaries(language);
    const shards = new Map();
    let versions = 0;
    for (const site of sites) {
      if (!Array.isArray(site.languages) || !site.languages.includes(language)) continue;
      const id = String(site.id).toLowerCase();
      const name = localizer.localize(site.name, language, id) || site.name;
      const english = site.summary || '';
      const text = english && typeof byEnglish[english] === 'string' && byEnglish[english].trim() ? byEnglish[english] : null;
      // tools/page_languages.py declares a version only when this translation exists.
      if (!text) throw new Error(`${id} declares ${language} but its summary has no ${language} translation.`);
      versions += 1;
      const prefix = id.slice(0, 2);
      if (!shards.has(prefix)) shards.set(prefix, {});
      shards.get(prefix)[id] = [name, text];
    }
    // Every prefix gets a file, so the Worker can treat a missing file as an error.
    for (let value = 0; value < 256; value += 1) {
      const prefix = value.toString(16).padStart(2, '0');
      writeJson(path.join(outputDir, OUTPUT_PREFIX, 'sites', language, `${prefix}.json`), shards.get(prefix) || {});
    }
    summary.versions[language] = versions;
  }
  console.log(JSON.stringify(summary));
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
