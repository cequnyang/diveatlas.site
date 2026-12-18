#!/usr/bin/env python3
"""Fetch GBIF occurrence records into the local cache that build_species_sightings.py reads.

For each species in build_species_sightings.SPECIES that the cache does not hold yet
(or every species with --refresh), this script resolves the name to a GBIF taxon,
downloads its occurrence-search results with the cache's filters and writes:

- data/gbif-species/<Genus_species>.jsonl.gz: one record per line, only the fields
  build_species_sightings.py uses;
- data/gbif-species/manifest.json: the shared query filters and, per species, the
  taxon key, record count and fetch time;
- data/gbif-species/datasets.json: title and licence of every contributing dataset.

Species already in the cache are left as they are, so adding species does not change
the figures of the existing pages. Only the observation types that build_species_sightings
counts are requested, which gives the same summary with far fewer records. GBIF's search
API pages to 100,000 records per query, so larger species are fetched by year, and by
month when a single year is still too large.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

try:
    from . import build_species_sightings as sightings
except ImportError:  # run as a script from tools/
    import build_species_sightings as sightings

API = "https://api.gbif.org/v1"
PAGE = 300
SEARCH_CAP = 100_000       # GBIF rejects offset + limit above this
DEFAULT_FILTERS = {"hasCoordinate": "true", "hasGeospatialIssue": "false", "occurrenceStatus": "PRESENT",
                   "year": f"2005,{dt.date.today().year}"}
FIELDS = ("decimalLatitude", "decimalLongitude", "coordinateUncertaintyInMeters", "year", "month", "day",
          "basisOfRecord", "datasetKey")
USER_AGENT = "DiveAtlas species cache builder (https://diveatlas.site)"


def get_json(path: str, params: dict | list | None = None, retries: int = 5) -> dict:
    url = f"{API}/{path}" + (f"?{urllib.parse.urlencode(params, doseq=True)}" if params else "")
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == retries - 1:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == retries - 1:
                raise
        time.sleep(2 ** attempt * 5)
    raise RuntimeError("unreachable")


def resolve_taxon(scientific: str, fetch=get_json) -> dict:
    """The accepted GBIF taxon for an exact species-rank name match."""
    match = fetch("species/match", {"name": scientific, "rank": "SPECIES", "kingdom": "Animalia", "strict": "true"})
    if match.get("matchType") != "EXACT" or match.get("rank") != "SPECIES":
        raise LookupError(f"{scientific}: no exact GBIF species match ({match.get('matchType')})")
    key = match.get("acceptedUsageKey") or match["usageKey"]
    return {"taxonKey": key, "gbifName": match.get("species") or match.get("canonicalName") or scientific,
            "matchedName": match.get("canonicalName") or scientific, "status": match.get("status")}


def query(taxon_key: int, filters: dict, **window) -> list[tuple[str, str]]:
    params = [("taxonKey", str(taxon_key))]
    params += [(key, value) for key, value in filters.items() if not (key == "year" and "year" in window)]
    params += [("basisOfRecord", basis) for basis in sorted(sightings.SIGHTING_BASES)]
    params += [(key, str(value)) for key, value in window.items()]
    return params


def count(params: list[tuple[str, str]], fetch=get_json) -> int:
    return int(fetch("occurrence/search", params + [("limit", "0")])["count"])


def windows(taxon_key: int, filters: dict, fetch=get_json) -> list[dict]:
    """Year ranges (and single months where needed) that each fit under GBIF's paging cap."""
    first, last = (int(part) for part in filters["year"].split(","))
    pending, result = [(first, last)], []
    while pending:
        start, end = pending.pop(0)
        window = {"year": f"{start},{end}"}
        total = count(query(taxon_key, filters, **window), fetch)
        if total <= SEARCH_CAP:
            if total:
                result.append(window)
        elif start < end:
            middle = (start + end) // 2
            pending[:0] = [(start, middle), (middle + 1, end)]
        else:
            for month in range(1, 13):
                window = {"year": str(start), "month": month}
                total = count(query(taxon_key, filters, **window), fetch)
                if total > SEARCH_CAP:
                    raise RuntimeError(f"taxon {taxon_key}: {total} records in {start}-{month:02d}, above the search cap")
                if total:
                    result.append(window)
    return result


def records(taxon_key: int, filters: dict, fetch=get_json, pause: float = 0.2):
    for window in windows(taxon_key, filters, fetch):
        params, offset = query(taxon_key, filters, **window), 0
        while True:
            limit = min(PAGE, SEARCH_CAP - offset)
            page = fetch("occurrence/search", params + [("limit", str(limit)), ("offset", str(offset))])
            for result in page.get("results", []):
                yield {field: result[field] for field in FIELDS if result.get(field) is not None}
            offset += limit
            if page.get("endOfRecords", True) or offset >= SEARCH_CAP:
                break
            time.sleep(pause)


def write_json(path: Path, payload: dict) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def fetch_species(scientific: str, cache: Path, filters: dict, fetch=get_json, pause: float = 0.2) -> tuple[dict, set[str]]:
    taxon = resolve_taxon(scientific, fetch)
    target = cache / f"{scientific.replace(' ', '_')}.jsonl.gz"
    tmp = target.with_suffix(".tmp")
    datasets, total = set(), 0
    with gzip.open(tmp, "wt", encoding="utf-8") as handle:
        for record in records(taxon["taxonKey"], filters, fetch, pause):
            handle.write(json.dumps(record, separators=(",", ":")) + "\n")
            datasets.add(record.get("datasetKey"))
            total += 1
    os.replace(tmp, target)
    entry = {**taxon, "records": total, "basisOfRecord": sorted(sightings.SIGHTING_BASES),
             "fetched_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()}
    return entry, {key for key in datasets if key}


def update_datasets(keys: set[str], dataset_meta: dict, fetch=get_json) -> None:
    for key in sorted(keys - dataset_meta.keys()):
        meta = fetch(f"dataset/{urllib.parse.quote(key)}")
        dataset_meta[key] = {"title": meta.get("title"), "license": meta.get("license")}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=sightings.CACHE)
    parser.add_argument("--refresh", action="store_true", help="refetch species already in the cache")
    parser.add_argument("--species", action="append", help="only this scientific name (repeatable)")
    parser.add_argument("--dry-run", action="store_true", help="list what would be fetched")
    args = parser.parse_args(argv)

    cache: Path = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    manifest_path, datasets_path = cache / "manifest.json", cache / "datasets.json"
    manifest = (json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file()
                else {"filters": DEFAULT_FILTERS, "species": {}})
    dataset_meta = json.loads(datasets_path.read_text(encoding="utf-8")) if datasets_path.is_file() else {}

    wanted = args.species or list(sightings.SPECIES)
    unknown = [name for name in wanted if name not in sightings.SPECIES]
    if unknown:
        parser.error(f"not in build_species_sightings.SPECIES: {', '.join(unknown)}")
    todo = [name for name in wanted if args.refresh or name not in manifest["species"]
            or not (cache / f"{name.replace(' ', '_')}.jsonl.gz").is_file()]
    print(json.dumps({"cached": len(manifest["species"]), "to_fetch": todo}, ensure_ascii=False))
    if args.dry_run:
        return

    failed = {}
    for name in todo:
        try:
            entry, keys = fetch_species(name, cache, manifest["filters"])
            update_datasets(keys, dataset_meta)
        except (LookupError, RuntimeError, urllib.error.URLError) as error:
            failed[name] = str(error)
            print(f"skipped {name}: {error}", file=sys.stderr)
            continue
        manifest["species"][name] = entry
        write_json(datasets_path, dataset_meta)
        write_json(manifest_path, manifest)
        print(json.dumps({name: entry["records"]}))
    if failed:
        raise SystemExit(f"{len(failed)} species not fetched: {', '.join(failed)}")


if __name__ == "__main__":
    main()
