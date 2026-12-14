"""Split the country and maritime boundaries into small per-area files.

Usage: python tools/boundary_tiles.py [--force]

Sources (tracked in Git, built by tools/build_location_boundaries.py):
  datasets/country-boundaries.geojson.gz   land countries
  datasets/maritime-zones-v12.geojson.gz   EEZs, joint regimes, overlapping claims

Outputs (ignored; rebuilt by tools/prepare_pages.py and the test server):
  assets/boundary-tiles/index.json
      Format, cell size, version and the cells that hold any boundary.
  assets/boundary-tiles/<lat>_<lng>.json
      One 10-degree cell: every land and maritime polygon that reaches it,
      clipped to the cell, with the properties and country metadata the
      lookup in js/country-region-lookup.js returns.

The browser looks up one point at a time, so it fetches one cell (a few KB)
instead of both whole files (about 2.9 MB). Only outer rings are kept: the
lookup ignores holes, so a lake still belongs to its country.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORMAT = 'diveatlas-boundary-tiles-v1'
OUTPUT = Path('assets/boundary-tiles')
VERSION_MODULE = Path('js/boundary-tiles-version.js')
LAND = Path('datasets/country-boundaries.geojson.gz')
SEA = Path('datasets/maritime-zones-v12.geojson.gz')
SOURCES = (LAND, SEA, Path('tools/boundary_tiles.py'))
DEGREES = 10
DECIMALS = 4


def cell_key(lat_index: int, lng_index: int) -> str:
    """Matches areaKey() in js/country-region-lookup.js for points in the cell."""
    return f'{lat_index}_{lng_index}'


def outer_rings(geometry: dict) -> list[list[list[float]]]:
    if geometry.get('type') == 'Polygon':
        return [geometry['coordinates'][0]] if geometry['coordinates'] else []
    if geometry.get('type') == 'MultiPolygon':
        return [polygon[0] for polygon in geometry['coordinates'] if polygon]
    return []


def clip(ring: list[list[float]], x0: float, y0: float, x1: float, y1: float) -> list[list[float]]:
    """Sutherland-Hodgman clip of a ring to a rectangle.

    Concave rings can leave zero-width spurs along the cell edge; they add an
    even number of crossings, so even-odd tests inside the cell are unchanged.
    """
    def cut(points, inside, intersect):
        out = []
        for index, current in enumerate(points):
            previous = points[index - 1]
            if inside(current):
                if not inside(previous):
                    out.append(intersect(previous, current))
                out.append(current)
            elif inside(previous):
                out.append(intersect(previous, current))
        return out

    def at_x(x):
        return lambda a, b: [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]

    def at_y(y):
        return lambda a, b: [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y]

    points = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else list(ring)
    for inside, intersect in (
        (lambda p: p[0] >= x0, at_x(x0)), (lambda p: p[0] <= x1, at_x(x1)),
        (lambda p: p[1] >= y0, at_y(y0)), (lambda p: p[1] <= y1, at_y(y1)),
    ):
        if not points:
            break
        points = cut(points, inside, intersect)
    rounded = []
    for x, y in points:
        point = [round(x, DECIMALS), round(y, DECIMALS)]
        if not rounded or rounded[-1] != point:
            rounded.append(point)
    return rounded if len(rounded) >= 3 else []


def cells_of(ring: list[list[float]]):
    xs = [point[0] for point in ring]
    ys = [point[1] for point in ring]
    for lat_index in range(math.floor(min(ys) / DEGREES), math.floor(max(ys) / DEGREES) + 1):
        for lng_index in range(math.floor(min(xs) / DEGREES), math.floor(max(xs) / DEGREES) + 1):
            yield lat_index, lng_index


def split(land: dict, sea: dict) -> dict[str, dict]:
    """{cell key: {'land': [...], 'sea': [...], 'countries': {...}}}"""
    cells: dict[str, dict] = {}
    for layer, collection in (('land', land), ('sea', sea)):
        for feature in collection['features']:
            pieces: dict[str, list] = {}
            for ring in outer_rings(feature['geometry']):
                if len(ring) < 4:
                    continue
                for lat_index, lng_index in cells_of(ring):
                    x0, y0 = lng_index * DEGREES, lat_index * DEGREES
                    clipped = clip(ring, x0, y0, x0 + DEGREES, y0 + DEGREES)
                    if clipped:
                        pieces.setdefault(cell_key(lat_index, lng_index), []).append(clipped)
            for key, rings in pieces.items():
                cell = cells.setdefault(key, {'land': [], 'sea': [], 'countries': {}})
                cell[layer].append({'properties': feature['properties'], 'rings': rings})
                if layer == 'sea':
                    for iso in feature['properties'].get('sovereignIsos') or []:
                        if iso in sea.get('countries', {}):
                            cell['countries'][iso] = sea['countries'][iso]
    return {key: cells[key] for key in sorted(cells)}


def dumps(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def source_hashes(root: Path) -> dict[str, str]:
    return {path.as_posix(): hashlib.sha256((root / path).read_bytes()).hexdigest()
            for path in SOURCES if (root / path).is_file()}


def is_current(root: Path) -> bool:
    try:
        built = json.loads((root / OUTPUT / 'index.json').read_text(encoding='utf-8')).get('sources')
    except (OSError, ValueError):
        return False
    return built == source_hashes(root)


def generated_files(root: Path) -> list[Path]:
    """Repository-relative paths of the current outputs, for the Pages build."""
    base = root / OUTPUT
    files = sorted(path.relative_to(root) for path in base.glob('*.json') if path.is_file())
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


def build(root: Path = ROOT, *, force: bool = False) -> dict:
    result = build_outputs(root, force=force)
    write_version_module(root)
    return result


def build_outputs(root: Path = ROOT, *, force: bool = False) -> dict:
    output = root / OUTPUT
    if not force and is_current(root):
        return {'built': False, 'output': OUTPUT.as_posix()}
    if not (root / LAND).is_file() or not (root / SEA).is_file():
        return {'built': False, 'output': OUTPUT.as_posix(), 'missing_sources': True}
    with gzip.open(root / LAND, 'rt', encoding='utf-8') as handle:
        land = json.load(handle)
    with gzip.open(root / SEA, 'rt', encoding='utf-8') as handle:
        sea = json.load(handle)
    cells = {key: dumps(value) for key, value in split(land, sea).items()}
    digest = hashlib.sha256()
    for key, payload in cells.items():
        digest.update(key.encode() + b'\0' + payload)
    index = {'format': FORMAT, 'degrees': DEGREES, 'version': digest.hexdigest()[:16],
             'cells': list(cells), 'sources': source_hashes(root)}

    # Assemble beside the live folder, then swap, as the reviewed-photo build does.
    staging = output.with_name(output.name + f'.tmp-{os.getpid()}')
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    for key, payload in cells.items():
        (staging / f'{key}.json').write_bytes(payload)
    (staging / 'index.json').write_bytes(dumps(index))
    retired = output.with_name(output.name + f'.old-{os.getpid()}')
    try:
        if output.exists():
            output.rename(retired)
        staging.rename(output)
    except OSError:
        shutil.rmtree(staging, ignore_errors=True)
        if not is_current(root):
            raise
    shutil.rmtree(retired, ignore_errors=True)
    sizes = sorted(len(gzip.compress(payload, 9)) for payload in cells.values())
    return {'built': True, 'output': OUTPUT.as_posix(), 'cells': len(cells),
            'median_gzip_bytes': sizes[len(sizes) // 2] if sizes else 0,
            'largest_gzip_bytes': sizes[-1] if sizes else 0}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--force', action='store_true', help='rebuild even when the sources are unchanged')
    args = parser.parse_args()
    print(json.dumps(build(ROOT, force=args.force)))


if __name__ == '__main__':
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    main()
