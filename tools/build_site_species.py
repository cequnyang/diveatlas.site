#!/usr/bin/env python3
"""Summarize GBIF occurrence records per dive site into datasets/site-species.json.

Reads the same local, git-ignored cache as tools/build_species_sightings.py
(data/gbif-species/*.jsonl.gz) and applies the same rules: only sighting-type
records, no telemetry datasets, one count per distinct day. A record counts for a
dive site when it lies within RADIUS_KM of the site and its own coordinate
uncertainty is no larger than that radius (a blurred position says nothing about
a particular site). Each site keeps its TOP_N species with the most sighting
days, and only species with at least MIN_DAYS days. The committed dataset lets
the page build (tools/detail_page_extras.py) run without the cache.

Dataset layout, kept small because every published site has an entry:
  species: [[slug, name, scientific], ...]
  sites:   {site slug: [[species index, days] or [species index, days, [12 monthly day counts]], ...]}

The browser (js/site-species.js) cannot load that file whole, so --shards derives
datasets/site-species/ from it without the cache: index.json (source and, per
species with a published page, its name, photo, and the names in other languages
that tools/species_names.py accepts from datasets/species-common-names.json) and one <xx>.json per first
two hex digits of the live site id:
  sites: {site id: [[species slug, days], ...]}
A species with monthly counts has two more values: the season (0 "most months",
[busy months 1-12], or null when neither is clear) and the months with a record
as a 12-bit number, January the lowest bit.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

try:
    from . import build_species_sightings as sightings
    from . import generate_seo_pages as seo
    from . import species_names
    from .destination_species import season
except ImportError:  # run as a script from tools/
    import build_species_sightings as sightings
    import generate_seo_pages as seo
    import species_names
    from destination_species import season

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "datasets" / "site-species.json"
SCHEMA = "site-species-v1"
SHARDS = Path("datasets/site-species")
SHARD_SCHEMA = "site-species-shards-v1"
PROFILES = Path("datasets/species-profiles.json")
NAMES = Path("datasets/species-common-names.json")
THUMBNAIL_WIDTH = 500      # every photo was checked to load at this width on 2026-12-22
PHOTO_FIELDS = ("src", "width", "height", "title", "creator", "source_page", "license", "license_url")
RADIUS_KM = 10
MAX_UNCERTAINTY_M = RADIUS_KM * 1000
MIN_DAYS = 5               # sighting days a species needs near a site to be listed
TOP_N = 6                  # species kept per site
MONTH_DAYS = 20            # sighting days, and months with sightings, needed to keep the month chart
MONTH_COVERAGE = 5
CELL = 0.5                 # degrees; 10 km fits inside a 3x3 block of cells below about 60 degrees latitude


class SiteGrid:
    """Published dive sites on a 0.5 degree grid, for radius lookups."""

    def __init__(self, sites: list[tuple[str, float, float]], radius_km: float = RADIUS_KM):
        self.radius_km = radius_km
        self.cells: dict[tuple[int, int], list[tuple[float, float, str]]] = defaultdict(list)
        for slug, lat, lon in sites:
            self.cells[(math.floor(lat / CELL), math.floor(lon / CELL))].append((lat, lon, slug))

    def near(self, lat: float, lon: float) -> list[str]:
        row, col = math.floor(lat / CELL), math.floor(lon / CELL)
        # Cells are narrower in longitude towards the poles, so look further sideways there.
        reach = 1 + int(1 / max(math.cos(math.radians(min(abs(lat) + 1, 85))), 0.1))
        found = []
        for dy in (-1, 0, 1):
            for dx in range(-reach, reach + 1):
                for site_lat, site_lon, slug in self.cells.get((row + dy, col + dx), ()):
                    if sightings._distance_km(lat, lon, site_lat, site_lon) <= self.radius_km:
                        found.append(slug)
        return found


def summarize(records, grid: SiteGrid, excluded_datasets: set[str],
              max_uncertainty_m: float = MAX_UNCERTAINTY_M) -> dict[str, set[tuple]]:
    """Per site: the distinct (year, month, day) dates with a sighting of one species."""
    days: dict[str, set[tuple]] = defaultdict(set)
    for record in records:
        if (record.get("basisOfRecord") not in sightings.SIGHTING_BASES
                or record.get("datasetKey") in excluded_datasets
                or (record.get("coordinateUncertaintyInMeters") or 0) > max_uncertainty_m
                or not record.get("year") or not record.get("month")
                or record.get("decimalLatitude") is None or record.get("decimalLongitude") is None):
            continue
        day = (record["year"], record["month"], record.get("day"))
        for slug in grid.near(record["decimalLatitude"], record["decimalLongitude"]):
            days[slug].add(day)
    return days


def month_counts(dates: set[tuple]) -> list[int]:
    months = [0] * 12
    for _, month, _ in dates:
        months[month - 1] += 1
    return months


def entries_for_species(days_by_site: dict[str, set[tuple]], min_days: int = MIN_DAYS) -> dict[str, tuple[int, list[int] | None]]:
    """Sites where the species was seen on enough days: (days, monthly counts when the chart is meaningful)."""
    entries = {}
    for slug, dates in days_by_site.items():
        if len(dates) < min_days:
            continue
        months = month_counts(dates)
        chart = months if len(dates) >= MONTH_DAYS and sum(1 for count in months if count) >= MONTH_COVERAGE else None
        entries[slug] = (len(dates), chart)
    return entries


def top_species(per_site: dict[str, list[tuple[int, int, list[int] | None]]], top_n: int = TOP_N) -> dict[str, list]:
    """Keep each site's top_n species by days; ties go to the lower species index (the table is name-ordered)."""
    sites = {}
    for slug, found in per_site.items():
        found.sort(key=lambda item: (-item[1], item[0]))
        sites[slug] = [[index, days] if chart is None else [index, days, chart] for index, days, chart in found[:top_n]]
    return sites


def build(sites: list[tuple[str, float, float]], cache: Path = sightings.CACHE) -> dict:
    manifest = json.loads((cache / "manifest.json").read_text(encoding="utf-8"))
    dataset_meta = json.loads((cache / "datasets.json").read_text(encoding="utf-8"))
    grid = SiteGrid(sites)
    excluded = sightings.tracking_datasets(dataset_meta)
    table, per_site = [], defaultdict(list)
    for scientific, (name, _plural, slug) in sorted(sightings.SPECIES.items(), key=lambda item: item[1][2]):
        path = cache / f"{scientific.replace(' ', '_')}.jsonl.gz"
        if scientific not in manifest["species"] or not path.is_file():
            print(f"Not in the GBIF cache, skipped: {scientific}", file=sys.stderr)
            continue
        entries = entries_for_species(summarize(sightings.read_records(path), grid, excluded))
        if not entries:
            continue
        index = len(table)
        table.append([slug, name, scientific])
        for site_slug, (days, chart) in entries.items():
            per_site[site_slug].append((index, days, chart))
    fetched = sorted(info["fetched_at"] for info in manifest["species"].values())
    return {
        "schema": SCHEMA,
        "source": {"name": "GBIF.org occurrence search", "filters": manifest["filters"],
                   "fetched": fetched[-1][:10] if fetched else None, "radius_km": RADIUS_KM,
                   "max_uncertainty_m": MAX_UNCERTAINTY_M, "min_days": MIN_DAYS, "top_n": TOP_N},
        "species": table,
        "sites": dict(sorted(top_species(per_site).items())),
    }


def published_sites() -> list[tuple[str, float, float]]:
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)
    return [(str(site["slug"]), float(site["lat"]), float(site["lon"])) for site in candidates
            if (ROOT / "dive-sites" / str(site["slug"]) / "index.html").is_file()]


def thumbnail(photo: dict) -> dict:
    """The photo's fields, pointing at Wikimedia's 500 px thumbnail instead of the stored 960 px one."""
    fields = {key: photo[key] for key in PHOTO_FIELDS if photo.get(key)}
    src, width = str(fields.get("src", "")), int(fields.get("width") or 0)
    if width <= THUMBNAIL_WIDTH:
        return fields
    if "/960px-" in src:
        smaller = src.replace("/960px-", f"/{THUMBNAIL_WIDTH}px-", 1)
    else:  # an original no wider than the stored size: ask for its thumbnail
        match = re.match(r"(https://upload\.wikimedia\.org/wikipedia/commons/)([0-9a-f]/[0-9a-f]{2}/)([^/?]+)", src)
        if not match:
            return fields
        smaller = f"{match[1]}thumb/{match[2]}{match[3]}/{THUMBNAIL_WIDTH}px-{match[3]}"
    fields.update(src=smaller, width=THUMBNAIL_WIDTH, height=round(THUMBNAIL_WIDTH * int(fields["height"]) / width))
    return fields


def species_index(payload: dict, root: Path = ROOT) -> dict:
    """Species that have a published page, with the photo from their profile."""
    profiles_path = root / PROFILES
    profiles = json.loads(profiles_path.read_text(encoding="utf-8"))["species"] if profiles_path.is_file() else {}
    names_path = root / NAMES
    common = json.loads(names_path.read_text(encoding="utf-8"))["species"] if names_path.is_file() else {}
    species = {}
    for slug, name, scientific in payload["species"]:
        if not (root / "species" / slug / "index.html").is_file():
            continue
        photo = profiles.get(scientific, {}).get("photo")
        names = species_names.names_for(scientific, name, common.get(scientific))
        species[slug] = {"name": name, **({"names": names} if names else {}),
                         **({"photo": thumbnail(photo)} if photo else {})}
    source = payload["source"]
    return {"schema": SHARD_SCHEMA,
            "source": {"fetched": source["fetched"], "year": str(source["filters"]["year"]).split(",")[0],
                       "radius_km": source["radius_km"]},
            "species": species}


def shard_entry(payload: dict, index: dict, entry: list) -> list | None:
    slug = payload["species"][entry[0]][0]
    if slug not in index["species"]:
        return None
    compact = [slug, entry[1]]
    if len(entry) > 2:
        kind, peaks = season(entry[2])
        busy = [month + 1 for month in peaks] if kind == "peak" else 0 if kind == "spread" else None
        compact += [busy, sum(1 << month for month, count in enumerate(entry[2]) if count)]
    return compact


def site_shards(payload: dict, live: dict[str, str], slugs: dict[str, str], root: Path = ROOT) -> dict[str, dict]:
    """File name to content. live maps each live site id to its canonical id; slugs maps ids to page slugs."""
    index = species_index(payload, root)
    # A merged record without a static page of its own borrows a member's: they share one position.
    group_slug: dict[str, str] = {}
    for site_id, canonical in sorted(live.items()):
        if site_id in slugs and (canonical not in group_slug or site_id == canonical):
            group_slug[canonical] = slugs[site_id]
    shards: dict[str, dict] = defaultdict(dict)
    for site_id, canonical in sorted(live.items()):
        entries = [shard_entry(payload, index, entry) for entry in payload["sites"].get(group_slug.get(canonical), ())]
        entries = [entry for entry in entries if entry]
        if entries:
            shards[site_id[:2]][site_id] = entries
    files = {f"{prefix}.json": {"schema": SHARD_SCHEMA, "sites": sites} for prefix, sites in sorted(shards.items())}
    return {"index.json": index, **files}


def live_site_ids(rows: list, summaries: dict) -> dict[str, str]:
    """Every id the live page serves, with the canonical id it shows (the row filter of
    export_dive_site_details.public_records, which also needs files that are not committed)."""
    counts = Counter(seo.row_value(row, 12).lower() for row in rows)
    metadata = seo.record_policy.normalize_records(rows, summaries)
    live = {}
    for row in rows:
        site_id = seo.row_value(row, 12).lower()
        if not seo.UUID_RE.fullmatch(site_id) or counts[site_id] != 1 or not seo.row_value(row, 0):
            continue
        lat, lon = row[1:3]
        if (isinstance(lat, bool) or isinstance(lon, bool)
                or not isinstance(lat, (int, float)) or not isinstance(lon, (int, float))
                or not (-90 <= lat <= 90 and -180 <= lon <= 180)):
            continue
        live[site_id] = metadata[site_id].get("canonical_id") or site_id
    return live


def catalog_ids() -> tuple[dict[str, str], dict[str, str]]:
    """(live site id -> canonical id, site id -> static page slug), from the committed catalog."""
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    live = live_site_ids(rows, summaries)
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)
    slugs = {str(site["site_id"]): str(site["slug"]) for site in candidates
             if (ROOT / "dive-sites" / str(site["slug"]) / "index.html").is_file()}
    return live, slugs


def serialize(content: dict) -> str:
    return json.dumps(content, separators=(",", ":"), ensure_ascii=False) + "\n"


def write_shards() -> dict:
    payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
    live, slugs = catalog_ids()
    files = site_shards(payload, live, slugs)
    folder = ROOT / SHARDS
    folder.mkdir(parents=True, exist_ok=True)
    for stale in folder.glob("*.json"):
        if stale.name not in files:
            stale.unlink()
    for name, content in files.items():
        (folder / name).write_text(serialize(content), encoding="utf-8", newline="\n")
    grouped = {canonical for site_id, canonical in live.items() if site_id in slugs}
    return {"shard_files": len(files) - 1, "live_sites": len(live),
            "live_sites_without_static_slug": sum(1 for canonical in live.values() if canonical not in grouped),
            "live_sites_with_species": sum(len(content.get("sites", ())) for name, content in files.items() if name != "index.json"),
            "bytes": sum((folder / name).stat().st_size for name in files)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=sightings.CACHE)
    parser.add_argument("--shards", action="store_true",
                        help="only rebuild datasets/site-species/ from the committed dataset (no GBIF cache)")
    args = parser.parse_args()
    if args.shards:
        print(json.dumps(write_shards()))
        return
    sites = list(dict.fromkeys(published_sites()))
    payload = build(sites, args.cache)
    OUTPUT.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"sites_published": len(sites), "sites_with_species": len(payload["sites"]),
                      "species": len(payload["species"]), "bytes": OUTPUT.stat().st_size}))
    print(json.dumps(write_shards()))


if __name__ == "__main__":
    main()
