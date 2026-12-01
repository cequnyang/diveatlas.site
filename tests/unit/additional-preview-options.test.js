const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const options=JSON.parse(fs.readFileSync(path.join(root,'assets/dive-sites/additional-preview-options.json')));
const hosted=JSON.parse(fs.readFileSync(path.join(root,'datasets/dive-site-photo-r2.json')));
const catalogue={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'datasets/dive-sites.js'),'utf8'),catalogue);
const knownSiteIds=new Set(catalogue.window.DIVE_SITES_DATA.map(row=>row[12]));
function assertSiteJoin(option){
 assert(knownSiteIds.has(option.siteId),'Unknown catalogue site: '+option.siteId);
 // Shared UUID detail routes have no indexed page; their identity comes from the catalogue.
 if(option.slug===null)return;
 assert.equal(typeof option.slug,'string');
 const html=fs.readFileSync(path.join(root,'dive-sites',option.slug,'index.html'),'utf8');
 assert(html.includes('data-site-id="'+option.siteId+'"'),'Static page does not identify '+option.siteId);
}
test('preview-only options retain provenance, local assets, review caveats and stable site joins',()=>{
 const seen=new Set();
 for(const o of options){
  const key=o.siteId+':'+o.originalSha256;assert(!seen.has(key));seen.add(key);
  assert.match(o.src,/^\/assets\/dive-sites\/[a-f0-9-]{36}\/(?:preview-option-[a-f0-9]+|photo-[a-f0-9]+|hero)\.jpg$/);
  assert(fs.existsSync(path.join(root,o.src)) || (hosted.enabled!==false&&!hosted.held?.[o.src]&&hosted.assets[o.src]));
  assertSiteJoin(o);
  assert.equal(o.publication,'NOT_AUTHORIZED');
  assert(o.credit&&o.creditLinks.some(l=>l.label==='Source'));
  assert(o.attributionDetail.includes('NOT been newly verified'));
 }
});
test('site joins support UUID details while rejecting unknown IDs and mismatched static pages',()=>{
 const indexed=options.find(o=>typeof o.slug==='string');
 const shared=options.find(o=>o.slug===null);
 assert(indexed&&shared,'Exercise both indexed and UUID-only detail records');
 assert.doesNotThrow(()=>assertSiteJoin(shared));
 assert.throws(()=>assertSiteJoin({siteId:'00000000-0000-0000-0000-000000000000',slug:null}),/Unknown catalogue site/);
 assert.throws(()=>assertSiteJoin({...shared,slug:indexed.slug}),/Static page does not identify/);
});
test('preview-only registry does not masquerade as hero or thumbnail assignments',()=>{
 const src=fs.readFileSync(path.join(root,'js/dive-site-reviewed-thumbnails.js'),'utf8');
 assert(src.includes('additionalForSite: id => (additionalById.get(id) || []).filter'));
 assert(src.includes('photo.originalSha256 !== byId.get(id)?.originalSha256'));
 assert(src.includes('new Map(reviewedPhotos.map(photo => [photo.siteId, photo]))'));
 assert(!src.includes('reviewedPhotos.push'));
});
