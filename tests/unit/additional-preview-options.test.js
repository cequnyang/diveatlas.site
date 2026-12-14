const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {pathToFileURL}=require('node:url');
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
  const identity=o.originalSha256||o.originalSha1||hosted.assets[o.src]?.sha256||o.src;
  const key=o.siteId+':'+identity;assert(!seen.has(key));seen.add(key);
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
 const src=fs.readFileSync(path.join(root,'js/dive-site-reviewed-photo-records.js'),'utf8');
 assert(src.includes('additionalForSite: id => (additionalById.get(id) || []).filter'));
 // Hero maps fill only from hero pieces, never from preview-only options.
 assert(src.includes('for (const photo of decodeReviewedPhotoPiece(piece, index.assetBase))'));
 assert.equal(src.match(/byId\.set\(/g).length,1);
 assert(!src.includes('reviewedPhotos.push'));
});
test('unknown original hashes keep distinct previews while the hero is shown once',async()=>{
 const {createReviewedPhotoRegistry}=await import(pathToFileURL(path.join(root,'js/dive-site-reviewed-photo-records.js')).href);
 const site='11111111-2222-3333-4444-555555555555';
 const index={format:'diveatlas-reviewed-photos-v2',assetBase:'https://assets.example/',detailsVersion:'test',piecesVersion:'p',areas:[]};
 const piece={format:'diveatlas-reviewed-photos-piece-v1',
  creators:['Creator'],licences:[['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/']],
  photos:[[site,'site','hero.jpg',0,0,'Label',null,'https://source.example/hero',null]]};
 const shard={[site]:{additional:[
  {src:'https://assets.example/hero.jpg',originalSha256:null},
  {src:'https://assets.example/another.jpg',originalSha256:null},
  {src:'https://assets.example/reencoded.jpg',originalSha256:null,creditLinks:[{label:'Source',url:'https://source.example/hero'}]},
 ]}};
 const requested=[];
 const registry=createReviewedPhotoRegistry(index,file=>{requested.push(file);return file.startsWith('site/')?piece:shard;});
 assert.equal(registry.get(site),null,'heroes wait for their piece');
 await registry.loadSite(site);
 const hero=registry.get(site);
 assert.deepEqual(registry.additionalForSite(site),[],'options wait for the detail shard');
 await registry.loadDetails(site);
 assert.deepEqual(requested,['site/11.json?v=p','details/11.json?v=test']);
 assert.deepEqual(Array.from(registry.additionalForSite(site),photo=>photo.src),['https://assets.example/another.jpg']);
 assert.equal(registry.get(site),hero);
 assert.equal(hero.src,'https://assets.example/hero.jpg');
 assert.equal(registry.photoForLink('/dive-sites/site/','https://diveatlas.site'),hero);
 assert.equal(registry.photoForLink('/dive-site.html?id=name-'+site,'https://diveatlas.site'),hero);
 assert.equal(registry.photoForLink('https://elsewhere.example/dive-sites/site/','https://diveatlas.site'),null);
});
