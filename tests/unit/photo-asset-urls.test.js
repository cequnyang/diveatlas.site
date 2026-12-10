const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {pathToFileURL,fileURLToPath}=require('node:url');
test('verified R2 browser resolver loads per-site pieces and preserves local holds and resolved URLs',async()=>{
 // The resolver is an ignored build output; generate it from the tracked manifest.
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'photo-asset-urls-'));
 const originalFetch=globalThis.fetch;
 const fetched=[];
 try{
  fs.mkdirSync(path.join(root,'datasets'));
  fs.copyFileSync('datasets/dive-site-photo-r2.json',path.join(root,'datasets/dive-site-photo-r2.json'));
  execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
   ['-c','import sys;from pathlib import Path;from tools.photo_asset_urls import write_browser_url_map;write_browser_url_map(Path(sys.argv[1]))',root]);
  const manifest=JSON.parse(fs.readFileSync('datasets/dive-site-photo-r2.json','utf8'));
  const live=Object.entries(manifest.assets).filter(([src])=>!manifest.held?.[src]);
  // Every live entry is in exactly one piece, named after its site folder.
  const pieces=fs.readdirSync(path.join(root,'js/photo-asset-urls'));
  const merged=Object.assign({},...pieces.map(file=>JSON.parse(fs.readFileSync(path.join(root,'js/photo-asset-urls',file),'utf8'))));
  assert.equal(Object.keys(merged).length,live.length);
  assert.ok(fs.statSync(path.join(root,'js/dive-site-photo-asset-urls.js')).size<10000);
  // Serve the pieces from disk to the generated browser module.
  globalThis.fetch=async url=>{fetched.push(String(url));return new Response(fs.readFileSync(fileURLToPath(String(url).split('?')[0])));};
  const resolver=await import(pathToFileURL(path.join(root,'js/dive-site-photo-asset-urls.js')).href);
  const [src,item]=live[0];
  assert.equal(resolver.photoAssetUrl(src),src,'nothing is known before its piece loads');
  assert.equal(await resolver.resolvePhotoAssetUrl(src.slice(1)),item.url);
  assert.equal(fetched.length,1);
  await resolver.loadPhotoAssetUrls(live.map(([key])=>key));
  for(const [key,entry] of live){
   assert.equal(resolver.photoAssetUrl(key),entry.url);
   assert.equal(resolver.photoAssetUrl(key.slice(1)),entry.url);
   assert.equal(resolver.photoAssetUrl(entry.url),entry.url);
  }
  assert.equal(fetched.length,pieces.length,'each piece is fetched once');
  await resolver.loadPhotoAssetUrls(['https://example.com/a.jpg','/assets/other/x.jpg']);
  assert.equal(fetched.length,pieces.length,'URLs and other folders fetch nothing');
  assert.equal(resolver.photoAssetUrl('/assets/dive-sites/held/hero.jpg'),'/assets/dive-sites/held/hero.jpg');
 }finally{globalThis.fetch=originalFetch;fs.rmSync(root,{recursive:true,force:true});}
});
