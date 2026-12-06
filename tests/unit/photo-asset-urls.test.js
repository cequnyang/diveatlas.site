const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
test('verified R2 browser resolver preserves local holds and already resolved URLs',()=>{
 // The resolver is an ignored build output; generate it from the tracked manifest.
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'photo-asset-urls-'));
 try{
  fs.mkdirSync(path.join(root,'datasets'));
  fs.copyFileSync('datasets/dive-site-photo-r2.json',path.join(root,'datasets/dive-site-photo-r2.json'));
  execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
   ['-c','import sys;from pathlib import Path;from tools.photo_asset_urls import write_browser_url_map;write_browser_url_map(Path(sys.argv[1]))',root]);
  const context={};vm.runInNewContext(fs.readFileSync(path.join(root,'js/dive-site-photo-asset-urls.js'),'utf8').replace('export function','function'),context);
  const manifest=JSON.parse(fs.readFileSync('datasets/dive-site-photo-r2.json','utf8'));
  for(const [src,item] of Object.entries(manifest.assets)){
   if(manifest.held?.[src])continue;
   assert.equal(context.photoAssetUrl(src),item.url);
   assert.equal(context.photoAssetUrl(src.slice(1)),item.url);
   assert.equal(context.photoAssetUrl(item.url),item.url);
  }
  assert.equal(context.photoAssetUrl('/assets/dive-sites/held/hero.jpg'),'/assets/dive-sites/held/hero.jpg');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
