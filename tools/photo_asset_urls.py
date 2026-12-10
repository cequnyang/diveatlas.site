"""Resolve only verified R2 migrations; assignment identity/credits stay local."""
import json,re,hashlib
from pathlib import Path
from functools import lru_cache

@lru_cache(maxsize=8)
def _manifest(root):
 path=root/'datasets/dive-site-photo-r2.json'
 return json.loads(path.read_text('utf8')) if path.exists() else {}

@lru_cache(maxsize=8)
def _mapping(root):
 manifest=_manifest(root)
 if not manifest.get('enabled',True):return {}
 result={}
 for src,item in manifest.get('assets',{}).items():
  if src in manifest.get('held',{}):continue
  if not src.startswith('/assets/dive-sites/') or '..' in src.split('/'):
   raise ValueError('Invalid local photo asset mapping')
  url=item['url']
  if not re.fullmatch(r'https://assets\.diveatlas\.site/site-photos/v1/[a-f0-9]{64}\.(?:jpg|webp|png)',url) or item['sha256'] not in url:
   raise ValueError('Unexpected R2 photo destination')
  result[src]=url
 return result

def photo_asset_url(root,src):
 key='/'+src.lstrip('/') if isinstance(src,str) and not src.startswith(('https://','http://')) else src
 return _mapping(root).get(key,src)

def migrated_photo_paths(root):
 return frozenset(_mapping(root))

def rollback_photo_files(root):
 """An explicit local-URL rollback can package ignored backups when present."""
 manifest=_manifest(root)
 if manifest.get('enabled',True):return []
 return [src.lstrip('/') for src in manifest.get('assets',{}) if (root/src.lstrip('/')).is_file()]

def photo_asset_available(root,src):
 """A verified remote object is sufficient; ignored backups are optional."""
 # Most assignments share verified remote objects. Check the in-memory map
 # first rather than probing absent backup files thousands of times per build.
 return '/'+src.lstrip('/') in _mapping(root) or (root/src.lstrip('/')).is_file()

def photo_asset_size(root,src):
 local=root/src.lstrip('/')
 if local.is_file():return local.stat().st_size
 key='/'+src.lstrip('/')
 if key not in _mapping(root):raise FileNotFoundError(local)
 size=_manifest(root)['assets'][key].get('bytes')
 if not isinstance(size,int) or size<=0:raise ValueError('Missing verified R2 image size')
 return size

def photo_asset_sha256(root,src):
 local=root/src.lstrip('/')
 if local.is_file():return hashlib.sha256(local.read_bytes()).hexdigest()
 key='/'+src.lstrip('/')
 if key not in _mapping(root):raise FileNotFoundError(local)
 return _manifest(root)['assets'][key]['sha256']

def write_storage_ignores(root):
 # Ignore even during a deliberate local-URL rollback: backups are not source.
 keys=sorted(_manifest(root).get('assets',{}))
 for src in keys:
  if not src.startswith('/assets/dive-sites/') or '..' in src.split('/'):
   raise ValueError('Invalid backup ignore path')
 path=root/'assets/dive-sites/.gitignore';path.parent.mkdir(parents=True,exist_ok=True)
 # Only current backups need entries; a clean checkout should not regenerate thousands of absent paths.
 existing=[src for src in keys if (root/src.lstrip('/')).is_file()]
 path.write_text('# Generated from datasets/dive-site-photo-r2.json.\n# Verified R2 payloads are optional ignored local backups, not Git source.\n'+''.join(src.removeprefix('/assets/dive-sites')+'\n' for src in existing),'utf8')

BROWSER_MAP=Path('js/dive-site-photo-asset-urls.js')
# The map is split by the first two characters of each photo's site folder,
# so a page downloads only the pieces for the sites it shows (about 1.4 MB
# compressed as one file; site UUIDs and content hashes barely compress).
BROWSER_SHARDS=Path('js/photo-asset-urls')

def _shard_name(src):
 folder=src.split('/')[3] if src.count('/')>=3 else ''
 name=folder[:2].lower()
 return name if re.fullmatch(r'[a-z0-9]{2}',name) else '_'

BROWSER_MODULE=r"""// Generated from datasets/dive-site-photo-r2.json by tools/photo_asset_urls.py; not tracked in Git.
// Pieces load per site folder: call loadPhotoAssetUrls() (or resolvePhotoAssetUrl)
// before photoAssetUrl(), which only knows the pieces already loaded.
const VERSION = "__VERSION__";
const SHARDS = new Set(__SHARDS__);
const urls = new Map();
const loading = new Map();
const keyOf = src => typeof src === "string" && !/^https?:\/\//i.test(src) ? "/" + src.replace(/^\/+/, "") : src;
const shardOf = key => {
  const folder = typeof key === "string" && key.startsWith("/assets/dive-sites/") ? key.split("/")[3] || "" : null;
  if (folder === null) return null;
  const name = folder.slice(0, 2).toLowerCase();
  return /^[a-z0-9]{2}$/.test(name) ? name : "_";
};
export function photoAssetUrl(src) {
  return urls.get(keyOf(src)) || src;
}
export function loadPhotoAssetUrls(srcs) {
  const names = new Set([].concat(srcs || []).map(src => shardOf(keyOf(src))).filter(name => name && SHARDS.has(name)));
  return Promise.all([...names].map(name => {
    if (!loading.has(name)) {
      loading.set(name, fetch(new URL(`./photo-asset-urls/${name}.json?v=${VERSION}`, import.meta.url))
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then(entries => { for (const [src, url] of Object.entries(entries)) urls.set(src, url); })
        .catch(error => { loading.delete(name); console.warn("Photo URLs unavailable:", name, error); }));
    }
    return loading.get(name);
  })).then(() => undefined);
}
export async function resolvePhotoAssetUrl(src) {
  await loadPhotoAssetUrls([src]);
  return photoAssetUrl(src);
}
"""

def _write_if_changed(path,text):
 path.parent.mkdir(parents=True,exist_ok=True)
 # Leave up-to-date files untouched so servers and caches see no change.
 if not path.is_file() or path.read_text('utf8')!=text:path.write_text(text,'utf8')

def write_browser_url_map(root):
 """Write the ignored browser resolver and its pieces; the Pages build and test server call this."""
 mapping=_mapping(root)
 shards={}
 for src in sorted(mapping):shards.setdefault(_shard_name(src),{})[src]=mapping[src]
 version=hashlib.sha256(json.dumps(mapping,sort_keys=True,separators=(',',':')).encode()).hexdigest()[:12]
 directory=root/BROWSER_SHARDS
 for name,entries in shards.items():
  _write_if_changed(directory/f'{name}.json',json.dumps(entries,ensure_ascii=False,separators=(',',':')))
 if directory.is_dir():
  for stale in directory.glob('*.json'):
   if stale.stem not in shards:stale.unlink()
 text=BROWSER_MODULE.replace('__VERSION__',version).replace('__SHARDS__',json.dumps(sorted(shards),separators=(',',':')))
 _write_if_changed(root/BROWSER_MAP,text)
 return BROWSER_MAP

def browser_url_map_files(root):
 """Every generated resolver file, relative to root, for the Pages output."""
 directory=root/BROWSER_SHARDS
 return [BROWSER_MAP,*sorted(BROWSER_SHARDS/path.name for path in directory.glob('*.json'))] if directory.is_dir() else [BROWSER_MAP]

def write_browser_photo_map(root):
 write_storage_ignores(root)
 return write_browser_url_map(root)

if __name__=='__main__':
 print(write_browser_url_map(Path(__file__).resolve().parents[1]).as_posix())
