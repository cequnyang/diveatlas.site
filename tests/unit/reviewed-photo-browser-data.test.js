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

test('hero pieces carry card and credit fields without the attribution detail', async () => {
  const {index, registry} = await loadReviewedPhotoRegistry();
  const sample = fullCatalogRecords().find(record => record.photos?.length && record.attributionDetail);
  assert.ok(sample, 'exercise a hero with supporting photos and collection credit');
  const text = fs.readFileSync(path.join(root, `assets/reviewed-photos/site/${sample.siteId.slice(0, 2)}.json`), 'utf8');
  assert.ok(!text.includes('attributionDetail') && !text.includes('identityStatus') && !text.includes('rightsStatus'));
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

test('the startup header is small and lists the map areas with photos', () => {
  buildReviewedPhotoData();
  const text = fs.readFileSync(path.join(root, 'assets/reviewed-photos/index.json'), 'utf8');
  assert.ok(text.length < 8 * 1024, `${text.length} bytes`);
  const index = JSON.parse(text);
  assert.equal(index.photos, undefined);
  assert.ok(index.areas.length > 50);
  assert.equal(typeof index.piecesVersion, 'string');
  // The browser asks for the header by its content hash; /assets/ files stay
  // at the edge for a month, so a new header needs a new URL.
  const version = require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 16);
  const module = fs.readFileSync(path.join(root, 'js/reviewed-photos-version.js'), 'utf8');
  assert.match(module, new RegExp(`^export default '${version}';$`, 'm'));
});

test('area, site and slug pieces agree with the full records and the map coordinates', async () => {
  const {index, records, registry} = await loadReviewedPhotoRegistry();
  const vm = require('node:vm');
  const context = {window: {}};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'datasets/dive-sites.js'), 'utf8'), context);
  const coordinates = new Map(context.window.DIVE_SITES_DATA.map(site => [site[12], site]));
  const expected = fullCatalogRecords();
  let checked = 0;
  for (const record of expected.filter((_, position) => position % 97 === 0)) {
    const site = coordinates.get(record.siteId);
    // The browser computes the same area from the site's own coordinates.
    const key = records.areaKey(site[1], site[2], index.areaDegrees);
    const area = JSON.parse(fs.readFileSync(path.join(root, `assets/reviewed-photos/area/${key}.json`), 'utf8'));
    assert.ok(area.photos.some(row => row[0] === record.siteId), `${record.siteId} in area ${key}`);
    if (record.slug) {
      const slugs = JSON.parse(fs.readFileSync(path.join(root, `assets/reviewed-photos/slug/${records.slugShardKey(record.slug, index.slugShards)}.json`), 'utf8'));
      assert.equal(slugs[record.slug], record.siteId);
    }
    checked++;
  }
  assert.ok(checked > 100);
  // Area pieces decode to the same heroes as site pieces.
  const fresh = records.createReviewedPhotoRegistry(index, require('./reviewed-photo-data.cjs').readJson);
  const sample = expected[0];
  const site = coordinates.get(sample.siteId);
  assert.equal(fresh.known(sample.siteId), false);
  // A wrapped world copy of the marker resolves through the same area piece.
  assert.deepEqual(await fresh.loadFor(sample.siteId, site[1], site[2] + 360), registry.get(sample.siteId));
  assert.equal(fresh.known(sample.siteId), true);
  assert.ok(!fresh.known('ffffffff-0000-0000-0000-000000000000'));
  // Away from its area (a moved or fixture marker) the site piece answers.
  const elsewhere = records.createReviewedPhotoRegistry(index, require('./reviewed-photo-data.cjs').readJson);
  assert.deepEqual(await elsewhere.loadFor(sample.siteId, -89, 0), registry.get(sample.siteId));
});

test('a card link resolves its hero through the slug and site pieces', async () => {
  const {index, records} = await loadReviewedPhotoRegistry();
  const sample = fullCatalogRecords().find(record => record.slug);
  const fresh = records.createReviewedPhotoRegistry(index, require('./reviewed-photo-data.cjs').readJson);
  const origin = 'https://diveatlas.site';
  assert.equal(fresh.photoForLink(`/dive-sites/${sample.slug}/`, origin), null);
  const photo = await fresh.loadLink(`/dive-sites/${sample.slug}/`, origin);
  assert.equal(photo.siteId, sample.siteId);
  assert.equal(fresh.photoForLink(`/dive-sites/${sample.slug}/`, origin), photo);
  assert.equal(await fresh.loadLink(`/dive-site.html?id=x-${sample.siteId}`, origin), photo);
  assert.equal(await fresh.loadLink('https://example.com/dive-sites/x/', origin), null);
});

test('per-site entry files hold exactly what the hero credit reads from the assignment list', () => {
  buildReviewedPhotoData();
  const assignments = JSON.parse(fs.readFileSync(path.join(root, 'assets/dive-sites/assignments.json'), 'utf8'));
  const fields = ['role', 'label', 'creator', 'creator_links', 'source_page', 'licence', 'licence_url', 'alt', 'name', 'credit_context'];
  const expected = new Map();
  for (const entry of assignments) {
    if (!expected.has(entry.site_id)) {
      expected.set(entry.site_id, Object.fromEntries(fields.filter(key => key in entry).map(key => [key, entry[key]])));
    }
  }
  const directory = path.join(root, 'assets/reviewed-photos/entry');
  let count = 0;
  for (const file of fs.readdirSync(directory)) {
    const bytes = fs.readFileSync(path.join(directory, file));
    assert.ok(require('node:zlib').gzipSync(bytes).length <= 40 * 1024, `${file} is over 40 KB gzipped`);
    for (const [siteId, entry] of Object.entries(JSON.parse(bytes))) {
      assert.equal(siteId.slice(0, 2), file.slice(0, 2), siteId);
      assert.deepEqual(entry, expected.get(siteId), siteId);
      count++;
    }
  }
  assert.equal(count, expected.size);
  // The hero component reads nothing from an entry that the files leave out.
  const component = fs.readFileSync(path.join(root, 'js/dive-site-reviewed-images.js'), 'utf8');
  for (const [, field] of component.matchAll(/\bentry\.([a-z_]+)/g)) assert.ok(fields.includes(field), field);
});

test('no browser script fetches the whole assignment list', () => {
  for (const file of fs.readdirSync(path.join(root, 'js'), {recursive: true})) {
    if (!String(file).endsWith('.js')) continue;
    const text = fs.readFileSync(path.join(root, 'js', String(file)), 'utf8');
    assert.ok(!/assignments\.json['"`?]/.test(text), String(file));
  }
});
