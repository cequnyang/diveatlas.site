const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {buildReviewedPhotoData, fullCatalogRecords, loadReviewedPhotoRegistry, root} = require('./reviewed-photo-data.cjs');

const options = JSON.parse(fs.readFileSync(path.join(root, 'assets/dive-sites/additional-preview-options.json'), 'utf8'));
const hosted = JSON.parse(fs.readFileSync(path.join(root, 'datasets/dive-site-photo-r2.json'), 'utf8'));
const displayURL = src => hosted.enabled === false ? src : hosted.assets[src]?.url || src;

test('index plus detail shards rebuild exactly the former full photo records', async () => {
  const expected = fullCatalogRecords();
  const {registry} = await loadReviewedPhotoRegistry({allDetails: true});
  assert.equal(expected.length > 1000, true);
  for (const record of expected) assert.deepEqual(registry.get(record.siteId), record, record.siteId);
});

test('startup index carries card and credit fields without the attribution detail', async () => {
  const {index, registry} = await loadReviewedPhotoRegistry();
  const text = fs.readFileSync(path.join(root, 'assets/reviewed-photos/index.json'), 'utf8');
  assert.ok(!text.includes('attributionDetail') && !text.includes('identityStatus') && !text.includes('rightsStatus'));
  const sample = fullCatalogRecords().find(record => record.photos?.length && record.attributionDetail);
  assert.ok(sample, 'exercise a hero with supporting photos and collection credit');
  const hero = registry.get(sample.siteId);
  for (const key of ['siteId', 'slug', 'src', 'fullSrc', 'alt', 'label', 'credit', 'creator', 'license', 'sourcePage', 'licenceUrl', 'links']) {
    assert.deepEqual(hero[key], sample[key], key);
  }
  assert.equal(hero.attributionDetail, undefined);
  assert.equal(hero.photos, undefined);
  assert.equal(registry.detailsLoaded(sample.siteId), false);
  await registry.loadDetails(sample.siteId);
  assert.equal(registry.detailsLoaded(sample.siteId), true);
  assert.deepEqual(hero, sample);
  assert.equal(typeof index.detailsVersion, 'string');
});

test('preview-only options load per site with resolved image URLs and their credits', async () => {
  const {registry} = await loadReviewedPhotoRegistry({allDetails: true});
  const bySite = new Map();
  for (const option of options) {
    if (!bySite.has(option.siteId)) bySite.set(option.siteId, []);
    bySite.get(option.siteId).push(option);
  }
  let shown = 0;
  for (const [siteId, expected] of bySite) {
    const hero = registry.get(siteId);
    const actual = registry.additionalForSite(siteId);
    // The hero itself may be one of the options; it is shown only once.
    assert.ok(actual.length <= expected.length);
    for (const photo of actual) {
      const source = expected.find(option => displayURL(option.src) === photo.src);
      assert.ok(source, `${siteId}: ${photo.src}`);
      assert.equal(photo.siteId, siteId);
      assert.deepEqual(photo.creditLinks, source.creditLinks);
      assert.equal(photo.attributionDetail, source.attributionDetail);
      assert.equal(photo.credit, source.credit);
      assert.notEqual(photo.src, hero?.src);
      shown++;
    }
  }
  assert.ok(shown > 1000);
});

test('an unchanged source tree does not rebuild the browser files', () => {
  buildReviewedPhotoData();
  const {spawnSync} = require('node:child_process');
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const result = spawnSync(python, ['tools/reviewed_photo_browser_data.py'], {cwd: root, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).built, false);
});
