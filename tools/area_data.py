#!/usr/bin/env python3
"""The split area data of /regions/?area= and /compare/, built from regions/area-index.json.

    python tools/area_data.py                  write regions/area-data/
    python tools/area_data.py --output FOLDER  write the same files somewhere else

regions/area-data/ is an ignored build output (tools/prepare_pages.py and
tools/serve_test_site.js build it):

    area/<name>.json        one area: what its page shows, with its first 30 sites
    sites/<name>.<n>.json   every site of an area with more than 30, 300 to a file
    root.json               the top-level areas, for an area key that is not there
    destinations.json       the destinations of /compare/, without their sites

<name> is the 64-bit FNV-1a hash of the area key, which js/region-browse.js and
js/destination-comparison-data.js compute for themselves. Photos come from
datasets/area-photos-published.json (tools/region_thumbs.py).

A site row is [site_id, name, lat, lon, region, country, photo, photo credit,
features]: the last three are the site card's, as the dive-site search catalog
has them (tools/export_dive_site_details.py), and a site the catalog leaves out
has none. A photo with no "/" in it is a file name under the file's photo_base.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

if __package__:
    from . import export_dive_site_details as export
else:
    import export_dive_site_details as export

ROOT = Path(__file__).resolve().parents[1]
AREA_INDEX = Path("regions/area-index.json")
PHOTOS = Path("datasets/area-photos-published.json")
OUTPUT = Path("regions/area-data")
# js/region-browse.js and js/destination-comparison-data.js have the same numbers.
PAGE_SIZE = 30
CHUNK_SIZE = 300
# Nearly every card photo is under this address; the rows leave it out.
PHOTO_BASE = "https://assets.diveatlas.site/site-photos/v1/"
# The destinations and the name order come from the pages' own JavaScript, so
# neither is written twice.
NODE_HELPER = """
const api = require(process.argv[1]);
let text = '';
process.stdin.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => {
  const index = JSON.parse(text);
  process.stdout.write(JSON.stringify({
    destinations: api.buildDestinations(index).map(api.compactDestination),
    order: [...index.areas].sort((a, b) => a.label.localeCompare(b.label, 'en')).map(area => area.key),
  }));
});
"""


def file_name(key: str) -> str:
    value = 0xCBF29CE484222325
    for byte in key.encode("utf-8"):
        value = ((value ^ byte) * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return f"{value:016x}"


def file_names(keys) -> dict[str, str]:
    names: dict[str, str] = {}
    owners: dict[str, str] = {}
    for key in keys:
        name = file_name(key)
        if name in owners:
            raise SystemExit(f"Area keys {owners[name]} and {key} share the data file name {name}")
        owners[name] = key
        names[key] = name
    return names


def javascript_view(index_text: str, root: Path) -> dict:
    result = subprocess.run(
        ["node", "-e", NODE_HELPER, str(root / "js/destination-comparison-data.js")],
        input=index_text, capture_output=True, text=True, encoding="utf-8",
    )
    if result.returncode:
        raise SystemExit(f"Could not list the comparison destinations: {result.stderr}")
    return json.loads(result.stdout)


def position_summary(sites: list[dict]) -> tuple[list[float], list[float]] | tuple[None, None]:
    """[minLat, maxLat, minLon, maxLon] and the mean [lat, lon]."""
    if not sites:
        return None, None
    lats = [site["lat"] for site in sites]
    lons = [site["lon"] for site in sites]
    # Added one by one, as the browser did: Python 3.12's sum() rounds differently.
    lat_total = lon_total = 0.0
    for lat, lon in zip(lats, lons):
        lat_total += lat
        lon_total += lon
    return ([min(lats), max(lats), min(lons), max(lons)],
            [lat_total / len(sites), lon_total / len(sites)])


def row_photo(url: str) -> str:
    if url.startswith(PHOTO_BASE):
        return url[len(PHOTO_BASE):]
    # Any other address says where it is from, so it cannot be taken for a file name.
    return url if not url or url.startswith(("https://", "http://")) else "/" + url.lstrip("/")


def site_cards() -> dict[str, list]:
    """The photo, photo credit and features of every site's card, keyed by site ID."""
    base, fallback = export.load_fallback_photos()
    records = export.public_records(export.load_rows(), export.load_photos(), export.load_summaries(),
                                    base, fallback, located=False)
    return {site["site_id"]: [row_photo(site.get("photo", "")), site.get("photo_credit", ""), site["features"]]
            for site in export.recommendation_catalog(records)["sites"]}


def site_row(site: dict, cards: dict[str, list]) -> list:
    return [site["site_id"], site["name"], site["lat"], site["lon"], site.get("region"), site.get("country"),
            *cards.get(site["site_id"], [])]


def child_entry(area: dict, photo: dict | None) -> dict:
    entry = {"key": area["key"], "label": area["label"], "count": len(area["site_indices"])}
    if photo:
        entry["alt"] = photo["alt"]
        if photo.get("thumb"):
            entry["thumb"] = photo["thumb"]
        else:
            entry["photo"] = photo["photo"]
    return entry


def dump(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"


def build(root: Path = ROOT) -> dict[str, str]:
    """Every file of the data folder, keyed by its path inside it."""
    index_text = (root / AREA_INDEX).read_text(encoding="utf-8")
    index = json.loads(index_text)
    photos = json.loads((root / PHOTOS).read_text(encoding="utf-8"))
    view = javascript_view(index_text, root)
    all_sites = index["sites"]
    by_key = {area["key"]: area for area in index["areas"]}
    names = file_names(by_key)
    cards = site_cards()
    rank = {key: at for at, key in enumerate(view["order"])}
    children: dict[str | None, list[dict]] = {}
    for area in index["areas"]:
        children.setdefault(area.get("parent") or None, []).append(area)

    def listed(parent: str | None) -> list[dict]:
        ordered = sorted(children.get(parent, []), key=lambda area: (area["key"] not in photos, rank[area["key"]]))
        return [child_entry(area, photos.get(area["key"])) for area in ordered]

    files = {"root.json": dump({"schema": "diveatlas-region-root-v1", "children": listed(None)}),
             "destinations.json": dump({"schema": "diveatlas-compare-list-v1",
                                        "destinations": view["destinations"]})}
    for key, area in by_key.items():
        sites = [all_sites[at] for at in area["site_indices"]]
        ancestors, seen, parent = [], {key}, area.get("parent")
        while parent in by_key and parent not in seen:
            seen.add(parent)
            ancestors.insert(0, {"key": parent, "label": by_key[parent]["label"]})
            parent = by_key[parent].get("parent")
        bounds, mean = position_summary(sites)
        payload = {"schema": "diveatlas-region-area-v1", "key": key, "kind": area["kind"], "label": area["label"],
                   "ancestors": ancestors, "count": len(sites), "bounds": bounds, "mean": mean}
        photo = photos.get(key)
        if photo:
            payload["photo"] = {name: value for name, value in photo.items() if name != "thumb"}
        payload["children"] = listed(key)
        payload["photo_base"] = PHOTO_BASE
        payload["sites"] = [site_row(site, cards) for site in sites[:PAGE_SIZE]]
        files[f"area/{names[key]}.json"] = dump(payload)
        if len(sites) > PAGE_SIZE:
            for at in range(0, len(sites), CHUNK_SIZE):
                files[f"sites/{names[key]}.{at // CHUNK_SIZE}.json"] = dump(
                    {"schema": "diveatlas-region-sites-v1", "key": key, "photo_base": PHOTO_BASE,
                     "sites": [site_row(site, cards) for site in sites[at:at + CHUNK_SIZE]]})
    return files


def write_files(files: dict[str, str], folder: Path) -> None:
    """Writes what changed and removes what is no longer built."""
    for name, text in files.items():
        path, data = folder / name, text.encode("utf-8")
        if path.is_file() and path.read_bytes() == data:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for path in folder.rglob("*.json"):
        if path.relative_to(folder).as_posix() not in files:
            path.unlink()


def write(root: Path = ROOT) -> list[Path]:
    """Builds regions/area-data/ and returns its files, relative to the repository."""
    files = build(root)
    write_files(files, root / OUTPUT)
    return [OUTPUT / name for name in sorted(files)]


def main() -> None:
    args = sys.argv[1:]
    folder = Path(args[args.index("--output") + 1]) if "--output" in args else ROOT / OUTPUT
    files = build()
    write_files(files, folder)
    print(f"{len(files):,} area data files, {sum(len(t.encode('utf-8')) for t in files.values()):,} bytes at {folder}")


if __name__ == "__main__":
    main()
