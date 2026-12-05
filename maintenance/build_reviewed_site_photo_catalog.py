"""Validate reviewed hero assignments and rebuild the browser photo data.

The browser index and detail shards (assets/reviewed-photos/, ignored) are
derived by tools/reviewed_photo_browser_data.py; this adds the checks that need
the full local catalogue, then refreshes static detail outputs.

Usage: python maintenance/build_reviewed_site_photo_catalog.py
Requires existing reviewed hero assignments/assets; no network access.
"""
from pathlib import Path
import json
import re
import sys
from photo_assignment_publication import public_assignment

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.refresh_detail_photos import refresh
from tools.generate_seo_pages import load_rows
from tools.photo_asset_urls import photo_asset_available, photo_asset_size, write_browser_photo_map, migrated_photo_paths
from build_photo_site_directory import build as build_directory
from tools.reviewed_photo_browser_data import build as build_browser_data
ASSETS = ROOT / 'assets/dive-sites'


def checked_asset_path(src, migrated, assets_root):
    key='/' + src.lstrip('/')
    if key in migrated:
        # R2 objects do not read local backups. Resolving each absent backup on
        # Windows repeatedly walks missing directories and dominated large builds.
        if any(part in ('.','..') for part in key.split('/')) or not re.fullmatch(r'/assets/dive-sites/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/[^/\\]+',key):
            raise ValueError(f'Unexpected reviewed asset path: {src}')
        return ROOT / key.lstrip('/')
    source=(ROOT / src.lstrip('/')).resolve()
    if not source.is_relative_to(assets_root) or not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',source.parent.name):
        raise ValueError(f'Unexpected reviewed asset path: {src}')
    return source


def build(*, site_ids=None):
    write_browser_photo_map(ROOT)
    migrated=migrated_photo_paths(ROOT)
    assets_root=ASSETS.resolve()
    assignments = json.loads((ASSETS / 'assignments.json').read_text(encoding='utf-8'))
    known_ids = {row[12] for row in load_rows()}
    seen = set()
    for entry in assignments:
        if public_assignment(entry) != entry:
            raise ValueError('Private evidence paths belong in local review records, not published assignments')
        site_id = entry['site_id']
        if not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', site_id) or site_id in seen:
            raise ValueError(f'Invalid or duplicate stable site UUID: {site_id}')
        seen.add(site_id)
        if site_id not in known_ids:
            raise ValueError(f'Unknown dive site: {site_id}')
        if entry['slug'] is not None:
            page = ROOT / 'dive-sites' / entry['slug'] / 'index.html'
            if f'data-site-id="{site_id}"' not in page.read_text(encoding='utf-8'):
                raise ValueError(f'Published permalink does not identify {site_id}')
        source = checked_asset_path(entry['hero'],migrated,assets_root)
        # Several explicitly assigned records can share identical bytes. Storage
        # ownership does not imply a new geographic match or shared attribution.
        if not photo_asset_available(ROOT,entry['hero']):
            raise ValueError(f'Missing shared hero: {source}')
        seen_sources = {entry['hero']}
        for item in entry.get('additional_photos', []):
            if public_assignment(item) != item:
                raise ValueError('Private paths in additional-photo metadata')
            src = item['src']
            checked_asset_path(src,migrated,assets_root)
            if not photo_asset_available(ROOT,src):
                raise ValueError(f'Additional photo is missing or outside its UID: {src}')
            if src in seen_sources:
                raise ValueError(f'Duplicate gallery image for {site_id}: {src}')
            seen_sources.add(src)
    # This separate catalog must not enter DIVE_SITE_PHOTOS: that registry
    # asserts personal ownership and exact-site confidence, unlike context views.
    # The browser files are derived from the JSON sources, not tracked copies.
    browser_data = build_browser_data(ROOT, force=True)
    # The runtime catalog and first-render outputs must advance together.
    # Otherwise newly assigned photos flash an old illustration on arrival.
    refreshed = refresh() if site_ids is None else refresh(site_ids=site_ids)
    build_directory()
    sizes = {src: photo_asset_size(ROOT, src) for src in {item['hero'] for item in assignments}}
    print(json.dumps({'sites': len(assignments), 'browser_data': browser_data, 'detail_refresh': refreshed, 'shared_image_bytes': sum(sizes[item['hero']] for item in assignments)}))


if __name__ == '__main__':
    build()
