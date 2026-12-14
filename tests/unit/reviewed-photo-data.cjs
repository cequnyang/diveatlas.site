// Build the ignored reviewed-photo browser files (a no-op when current) and
// load them through the same decoder the browser uses.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');

const root = path.resolve(__dirname, '../..');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const dataRoot = path.join(root, 'assets/reviewed-photos');

function runPython(args) {
  const result = spawnSync(python, args, {cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr || result.stdout);
  return result.stdout;
}

let built;
function buildReviewedPhotoData() {
  built ??= JSON.parse(runPython(['tools/reviewed_photo_browser_data.py']));
  return built;
}

function readJson(relative) {
  return JSON.parse(fs.readFileSync(path.join(dataRoot, relative.split('?')[0]), 'utf8'));
}

async function loadReviewedPhotoRegistry({allDetails = false} = {}) {
  buildReviewedPhotoData();
  const records = await import(pathToFileURL(path.join(root, 'js/dive-site-reviewed-photo-records.js')).href);
  const index = readJson('index.json');
  const registry = records.createReviewedPhotoRegistry(index, readJson);
  // Hero rows live in pieces; load every site piece so get() sees all heroes.
  for (const file of fs.readdirSync(path.join(dataRoot, 'site'))) {
    await registry.loadSite(`${file.slice(0, 2)}000000-0000-0000-0000-000000000000`);
  }
  if (allDetails) {
    for (const file of fs.readdirSync(path.join(dataRoot, 'details'))) {
      // Any UUID in the shard selects it; the shard key is its first two digits.
      await registry.loadDetails(`${file.slice(0, 2)}000000-0000-0000-0000-000000000000`);
    }
  }
  return {index, records, registry};
}

// The complete records the browser used to import as a static JS catalog.
let fullRecords;
function fullCatalogRecords() {
  if (fullRecords) return structuredClone(fullRecords);
  const script = [
    'import json,sys',
    'from pathlib import Path',
    'sys.path.insert(0, ".")',
    'from tools.reviewed_photo_browser_data import ROOT, catalog_records',
    'assignments = json.loads(Path("assets/dive-sites/assignments.json").read_text(encoding="utf-8"))',
    'sys.stdout.reconfigure(encoding="utf-8")',
    'print(json.dumps(catalog_records(ROOT, assignments), ensure_ascii=False))'
  ].join('\n');
  fullRecords = JSON.parse(runPython(['-c', script]));
  return structuredClone(fullRecords);
}

module.exports = {buildReviewedPhotoData, dataRoot, fullCatalogRecords, loadReviewedPhotoRegistry, readJson, root};
