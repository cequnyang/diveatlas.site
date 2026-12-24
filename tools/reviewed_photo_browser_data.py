#!/usr/bin/env python3
"""Derive the browser's reviewed-photo files from the tracked photo sources.

Usage: python tools/reviewed_photo_browser_data.py [--force]

Sources (tracked in Git):
  assets/dive-sites/assignments.json              UUID-bound hero assignments
  assets/dive-sites/additional-preview-options.json  preview-only options
  datasets/dive-site-photo-r2.json                verified R2 image URLs

Outputs (ignored; rebuilt by tools/prepare_pages.py and the test server):
  assets/reviewed-photos/index.json
      A small header: format, asset base, versions and the map areas that
      have photos. No photo rows, so every page can afford it at startup.
  assets/reviewed-photos/{area,site,slug}/<key>.json
      The hero rows (only what cards, map popups and short credits render
      synchronously), written three ways so a page loads only the piece it
      needs: area/<lat>_<lng>.json holds the sites in one 10-degree map cell
      (the map loads the cells it shows), site/<xx>.json the sites whose UUID
      starts with xx (detail pages), and slug/<k>.json maps page slugs to
      UUIDs (cards that link to /dive-sites/<slug>/).
  assets/reviewed-photos/details/<xx>.json
      Per-site attribution detail, supporting photos and preview-only options,
      sharded by the first two hex digits of the site UUID. Fetched when a
      preview opens (or up front on that site's detail page).
  assets/reviewed-photos/entry/<xx>.json
      The assignment fields that the detail-page hero credit shows, keyed by
      site UUID and sharded like details/. The browser never downloads
      assignments.json itself.

The index records the source hashes, so an up-to-date build is a no-op.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import math
import os
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from tools.photo_asset_urls import photo_asset_url  # noqa: E402

FORMAT = 'diveatlas-reviewed-photos-v2'
PIECE_FORMAT = 'diveatlas-reviewed-photos-piece-v1'
OUTPUT = Path('assets/reviewed-photos')
VERSION_MODULE = Path('js/reviewed-photos-version.js')
DIVE_SITES = Path('datasets/dive-sites.js')
AREA_DEGREES = 10
SLUG_SHARDS = 64
ASSIGNMENTS = Path('assets/dive-sites/assignments.json')
ADDITIONAL = Path('assets/dive-sites/additional-preview-options.json')
PHOTO_R2_MAP = Path('datasets/dive-site-photo-r2.json')
SOURCES = (ASSIGNMENTS, ADDITIONAL, PHOTO_R2_MAP, DIVE_SITES, Path('tools/reviewed_photo_browser_data.py'))
ASSET_BASE = 'https://assets.diveatlas.site/site-photos/v1/'
LOCATION_CONFIDENCE = 'source-supported; not independently verified'
PUBLICATION = 'NOT_AUTHORIZED'
UUID = re.compile(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}')
# Preview-only fields the browser reads; review bookkeeping stays in the source.
ADDITIONAL_BROWSER_FIELDS = ('src', 'alt', 'label', 'credit', 'creditLinks', 'creditSuffix',
                             'attributionDetail', 'originalSha256')
# What js/dive-site-reviewed-images.js reads from an assignment.
ENTRY_FIELDS = ('role', 'label', 'creator', 'creator_links', 'source_page', 'licence',
                'licence_url', 'alt', 'name', 'credit_context')


def catalog_record(root: Path, entry: dict) -> dict:
    """Return the complete browser record for one assignment.

    This is the record shape the site has always used; the index and detail
    shards split it, and the browser joins them back together.
    """
    site_id = entry['site_id']
    creator, licence = entry['creator'], entry['licence']
    label = '' if entry.get('hide_context_label') else entry['label']
    links = [
        {'label': 'Source', 'url': entry['source_page']},
        {'label': licence, 'url': entry['licence_url']},
    ]
    for item in entry.get('creator_links', []):
        if item not in links:
            links.insert(0, item)
    if 'Diego Delso' in creator and not any(item['url'] == 'http://delso.photo' for item in links):
        links.insert(0, {'label': 'delso.photo', 'url': 'http://delso.photo'})
    src = photo_asset_url(root, entry['hero'])
    photo = {
        'siteId': site_id, 'slug': entry['slug'],
        'src': src, 'fullSrc': src,
        'originalSha256': entry.get('original_sha256'),
        'alt': entry.get('alt', entry['name'] + ' — ' + label.lower() + ', as described by the source.'),
        'label': label, 'credit': (f'{label} · ' if label else '') + f'{creator} · {licence} · Cropped/resized',
        'creator': creator, 'license': licence, 'source': 'reviewed-context',
        'sourcePage': entry['source_page'], 'licenceUrl': entry['licence_url'], 'links': links,
        'locationConfidence': LOCATION_CONFIDENCE,
        'publication': PUBLICATION,
    }
    if entry.get('attribution_detail'):
        photo['attributionDetail'] = entry['attribution_detail']
    additional = entry.get('additional_photos', [])
    if additional:
        # The first option always remains the current hero. Extra images
        # are preview choices, never replacements for cards or map markers.
        options = [dict(photo)]
        for item in additional:
            extra_src = photo_asset_url(root, item['src'])
            extra_links = list(item.get('creator_links', [])) + [
                {'label': 'Source', 'url': item['source_page']},
                {'label': item['licence'], 'url': item['licence_url']},
            ]
            options.append({
                'src': extra_src, 'fullSrc': extra_src, 'alt': item['alt'],
                'creator': item['creator'], 'license': item['licence'],
                'sourcePage': item['source_page'], 'licenceUrl': item['licence_url'],
                'links': extra_links, 'label': item.get('label', ''),
                'role': item.get('role', 'additional'),
                'credit': item['creator'] + ' · ' + item['licence'] + ' · Resized',
                **({'attributionDetail': item['attribution_detail']} if item.get('attribution_detail') else {}),
            })
        photo['photos'] = options
    return photo


def catalog_records(root: Path, assignments: list[dict]) -> list[dict]:
    return [catalog_record(root, entry) for entry in assignments]


def additional_browser_record(root: Path, option: dict) -> dict:
    record = {key: option[key] for key in ADDITIONAL_BROWSER_FIELDS if key in option}
    record['src'] = photo_asset_url(root, option['src'])
    return record


def shard_key(site_id: str) -> str:
    if not UUID.fullmatch(site_id):
        raise ValueError(f'Reviewed photos need a stable site UUID: {site_id!r}')
    return site_id[:2]


def encode(root: Path, assignments: list[dict], additional: list[dict]) -> tuple[dict, dict[str, dict]]:
    """Split full records into the startup index and per-shard details."""
    records = catalog_records(root, assignments)
    creators: dict[str, int] = {}
    licences: dict[tuple[str, str], int] = {}
    rows = []
    shards: dict[str, dict] = {}

    def site_details(site_id: str) -> dict:
        return shards.setdefault(shard_key(site_id), {}).setdefault(site_id, {})

    for record in records:
        standard = [{'label': 'Source', 'url': record['sourcePage']},
                    {'label': record['license'], 'url': record['licenceUrl']}]
        if record['links'][-2:] != standard:
            raise ValueError(f"Unexpected credit link order for {record['siteId']}")
        if record['fullSrc'] != record['src'] or record['locationConfidence'] != LOCATION_CONFIDENCE \
                or record['publication'] != PUBLICATION or record['source'] != 'reviewed-context':
            raise ValueError(f"Record cannot be encoded compactly: {record['siteId']}")
        creator = creators.setdefault(record['creator'], len(creators))
        licence = licences.setdefault((record['license'], record['licenceUrl']), len(licences))
        src = record['src']
        if src.startswith(ASSET_BASE):
            src = src[len(ASSET_BASE):]
        elif not src.startswith('/'):
            raise ValueError(f"Unexpected reviewed photo URL: {record['src']}")
        extra_links = [[item['label'], item['url']] for item in record['links'][:-2]]
        rows.append([
            record['siteId'], record['slug'], src, creator, licence, record['label'],
            None if record['alt'] == record['label'] else record['alt'],
            record['sourcePage'], extra_links or None,
        ])
        hero = {key: record[key] for key in ('originalSha256', 'attributionDetail') if record.get(key) is not None}
        if hero:
            site_details(record['siteId'])['hero'] = hero
        if record.get('photos'):
            # photos[0] repeats the hero; the browser rebuilds it from the index row.
            site_details(record['siteId'])['photos'] = [
                {key: value for key, value in option.items() if key != 'fullSrc'}
                for option in record['photos'][1:]
            ]
    for option in additional:
        site_details(option['siteId']).setdefault('additional', []).append(additional_browser_record(root, option))

    shards = {key: dict(sorted(value.items())) for key, value in sorted(shards.items())}
    index = {
        'format': FORMAT,
        'assetBase': ASSET_BASE,
        'creators': list(creators),
        'licences': [list(item) for item in licences],
        # [siteId, slug, src, creator#, licence#, label, alt (null = label), sourcePage, extra links]
        'photos': rows,
    }
    return index, shards


def entry_files(assignments: list[dict]) -> dict[str, bytes]:
    """{relative path: bytes} of the per-site assignment fields, by UUID prefix."""
    groups: dict[str, dict] = {}
    for entry in assignments:
        site_id = entry['site_id']
        # The first assignment of a site wins, as in the full list.
        groups.setdefault(shard_key(site_id), {}).setdefault(
            site_id, {key: entry[key] for key in ENTRY_FIELDS if key in entry})
    return {f'entry/{key}.json': dumps(dict(sorted(value.items()))) for key, value in sorted(groups.items())}


def area_key(lat: float, lng: float) -> str:
    """The 10-degree cell of a point; js/dive-site-reviewed-photo-records.js matches it."""
    lng = ((lng + 180) % 360) - 180
    return f'{math.floor(lat / AREA_DEGREES)}_{math.floor(lng / AREA_DEGREES)}'


def slug_key(slug: str) -> str:
    """FNV-1a of the slug's UTF-16 code units, as the browser computes it."""
    data = slug.encode('utf-16-le')
    value = 0x811c9dc5
    for offset in range(0, len(data), 2):
        value ^= data[offset] | data[offset + 1] << 8
        value = (value * 0x01000193) & 0xffffffff
    return f'{value % SLUG_SHARDS:02x}'


def site_coordinates(root: Path) -> dict[str, tuple[float, float]]:
    """UUID -> (lat, lng) from the map's own site dataset (fields 1, 2 and 12)."""
    path = root / DIVE_SITES
    if not path.is_file():
        return {}
    text = path.read_text(encoding='utf-8')
    rows = json.loads(text[text.index('=', text.index('DIVE_SITES_DATA')) + 1:].strip().rstrip(';'))
    return {row[12]: (row[1], row[2]) for row in rows
            if isinstance(row, list) and len(row) > 12 and isinstance(row[12], str)
            and isinstance(row[1], (int, float)) and isinstance(row[2], (int, float))}


def split_index(index: dict, coordinates: dict[str, tuple[float, float]]) -> tuple[dict, dict[str, bytes]]:
    """Split the hero rows into area, site and slug pieces.

    Each piece carries its own creator and licence tables, so it decodes on
    its own. Returns the header fields and {relative path: bytes}.
    """
    groups: dict[str, list] = {}
    slugs: dict[str, dict[str, str]] = {}
    for row in index['photos']:
        site_id, slug = row[0], row[1]
        groups.setdefault(f'site/{shard_key(site_id)}', []).append(row)
        if site_id in coordinates:
            groups.setdefault(f'area/{area_key(*coordinates[site_id])}', []).append(row)
        if slug:
            slugs.setdefault(f'slug/{slug_key(slug)}', {})[slug] = site_id

    def piece(rows: list) -> dict:
        creators: dict[int, int] = {}
        licences: dict[int, int] = {}
        local = []
        for row in rows:
            out = list(row)
            out[3] = creators.setdefault(row[3], len(creators))
            out[4] = licences.setdefault(row[4], len(licences))
            local.append(out)
        return {'format': PIECE_FORMAT,
                'creators': [index['creators'][item] for item in creators],
                'licences': [index['licences'][item] for item in licences],
                'photos': local}

    files = {f'{key}.json': dumps(piece(rows)) for key, rows in sorted(groups.items())}
    files.update({f'{key}.json': dumps(dict(sorted(value.items()))) for key, value in sorted(slugs.items())})
    header = {
        'format': FORMAT,
        'assetBase': index['assetBase'],
        'areaDegrees': AREA_DEGREES,
        'slugShards': SLUG_SHARDS,
        'heroes': len(index['photos']),
        'areas': sorted(key[len('area/'):-len('.json')] for key in files if key.startswith('area/')),
    }
    return header, files


def dumps(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def source_hashes(root: Path) -> dict[str, str]:
    return {path.as_posix(): hashlib.sha256((root / path).read_bytes()).hexdigest()
            for path in SOURCES if (root / path).is_file()}


def is_current(root: Path, output: Path | None = None) -> bool:
    index = (output or root / OUTPUT) / 'index.json'
    try:
        built = json.loads(index.read_text(encoding='utf-8')).get('sources')
    except (OSError, ValueError):
        return False
    return built == source_hashes(root)


def generated_files(root: Path) -> list[Path]:
    """Repository-relative paths of the current outputs, for the Pages build."""
    base = root / OUTPUT
    files = sorted(path.relative_to(root) for path in base.rglob('*.json') if path.is_file())
    return files + [VERSION_MODULE] if (root / VERSION_MODULE).is_file() else files

def write_version_module(root: Path) -> None:
    """Name the header's content in a small module the browser imports.

    The header keeps its name across builds and Cloudflare holds files under
    /assets/ for a month, so the browser asks for index.json?v=<this hash>:
    a new header gets a new URL. /js/ follows the origin's 10 minutes.
    """
    index = root / OUTPUT / 'index.json'
    if not index.is_file():
        return
    version = hashlib.sha256(index.read_bytes()).hexdigest()[:16]
    text = (f'// Generated by tools/{Path(__file__).name}; not tracked in Git.\n'
            f'// Content hash of {(OUTPUT / "index.json").as_posix()}, for its URL.\n'
            f"export default '{version}';\n")
    module = root / VERSION_MODULE
    if not module.is_file() or module.read_text(encoding='utf-8') != text:
        module.parent.mkdir(parents=True, exist_ok=True)
        module.write_text(text, encoding='utf-8', newline='\n')


@contextlib.contextmanager
def build_lock(root: Path):
    """Let one process at a time check, build and swap this tree's outputs.

    An OS file lock, so a killed build frees it. The file lives in the temp
    folder, outside the tree that prepare_pages.py packages.
    """
    name = hashlib.sha256(os.path.normcase(str(root.resolve())).encode()).hexdigest()[:16]
    with open(Path(tempfile.gettempdir()) / f'diveatlas-reviewed-photos-{name}.lock', 'a+b') as handle:
        handle.seek(0)
        if os.name == 'nt':
            import msvcrt
            # LK_LOCK gives up after ten seconds, so poll instead.
            while True:
                try:
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    time.sleep(0.1)
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX)
            yield  # closing the file releases the lock


def build(root: Path = ROOT, *, force: bool = False) -> dict:
    # A process that waited here finds the output current and swaps nothing.
    with build_lock(root):
        result = build_outputs(root, force=force)
        write_version_module(root)
    return result


def build_outputs(root: Path = ROOT, *, force: bool = False) -> dict:
    output = root / OUTPUT
    if not force and is_current(root, output):
        return {'built': False, 'output': OUTPUT.as_posix()}
    sources = source_hashes(root)
    assignments = json.loads((root / ASSIGNMENTS).read_text(encoding='utf-8'))
    # A fixture or fresh tree may have assignments but no preview-only options yet.
    additional_path = root / ADDITIONAL
    additional = json.loads(additional_path.read_text(encoding='utf-8')) if additional_path.is_file() else []
    full_index, shards = encode(root, assignments, additional)
    shard_bytes = {key: dumps(value) for key, value in shards.items()}
    digest = hashlib.sha256()
    for key, payload in shard_bytes.items():
        digest.update(key.encode() + b'\0' + payload)
    index, pieces = split_index(full_index, site_coordinates(root))
    entries = entry_files(assignments)
    pieces.update(entries)
    pieces_digest = hashlib.sha256()
    for key, payload in pieces.items():
        pieces_digest.update(key.encode() + b'\0' + payload)
    index['detailsVersion'] = digest.hexdigest()[:16]
    index['piecesVersion'] = pieces_digest.hexdigest()[:16]
    index['sources'] = sources
    index_bytes = dumps(index)

    # Assemble beside the live folder, then swap, so a server never sees an
    # index whose shards are only partly written.
    staging = output.with_name(output.name + f'.tmp-{os.getpid()}')
    shutil.rmtree(staging, ignore_errors=True)
    (staging / 'details').mkdir(parents=True)
    for key, payload in shard_bytes.items():
        (staging / 'details' / f'{key}.json').write_bytes(payload)
    for key, payload in pieces.items():
        (staging / key).parent.mkdir(exist_ok=True)
        (staging / key).write_bytes(payload)
    (staging / 'index.json').write_bytes(index_bytes)
    retired = output.with_name(output.name + f'.old-{os.getpid()}')
    try:
        if output.exists():
            output.rename(retired)
        staging.rename(output)
    except OSError:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    shutil.rmtree(retired, ignore_errors=True)
    return {
        'built': True,
        'output': OUTPUT.as_posix(),
        'heroes': index['heroes'],
        'additional': len(additional),
        'index_bytes': len(index_bytes),
        'areas': len(index['areas']),
        'largest_piece_bytes': max(map(len, pieces.values()), default=0),
        'detail_shards': len(shard_bytes),
        'detail_bytes': sum(len(payload) for payload in shard_bytes.values()),
        'largest_shard_bytes': max(map(len, shard_bytes.values()), default=0),
        'entry_shards': len(entries),
        'entry_bytes': sum(map(len, entries.values())),
        'largest_entry_bytes': max(map(len, entries.values()), default=0),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--force', action='store_true', help='rebuild even when the sources are unchanged')
    args = parser.parse_args()
    print(json.dumps(build(ROOT, force=args.force)))


if __name__ == '__main__':
    main()
