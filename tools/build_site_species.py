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
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

try:
    from . import build_species_sightings as sightings
    from . import generate_seo_pages as seo
except ImportError:  # run as a script from tools/
    import build_species_sightings as sightings
    import generate_seo_pages as seo

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "datasets" / "site-species.json"
SCHEMA = "site-species-v1"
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=sightings.CACHE)
    args = parser.parse_args()
    sites = list(dict.fromkeys(published_sites()))
    payload = build(sites, args.cache)
    OUTPUT.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"sites_published": len(sites), "sites_with_species": len(payload["sites"]),
                      "species": len(payload["species"]), "bytes": OUTPUT.stat().st_size}))


if __name__ == "__main__":
    main()
