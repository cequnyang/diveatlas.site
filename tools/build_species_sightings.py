#!/usr/bin/env python3
"""Summarize GBIF occurrence records into datasets/species-sightings.json.

Input is a local, git-ignored cache of GBIF occurrence-search results
(data/gbif-species/<Genus_species>.jsonl.gz plus datasets.json and manifest.json),
fetched once with the filters recorded in its manifest. This script needs no
network access; tools/species_pages.py renders the committed summary.

A record counts for a destination when it lies within RADIUS_KM of one of the
destination's published dive sites. Records whose coordinates are uncertain by
more than MAX_UNCERTAINTY_M are skipped; the limit keeps iNaturalist records of
protected species, whose positions are deliberately blurred to a ~0.2 degree cell.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import re
import statistics
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

try:
    from . import generate_seo_pages as seo
except ImportError:  # run as a script from tools/
    import generate_seo_pages as seo

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "gbif-species"
OUTPUT = ROOT / "datasets" / "species-sightings.json"
SCHEMA = "species-sightings-v1"
RADIUS_KM = 25
MAX_UNCERTAINTY_M = 35_000
# Destinations are ranked by days with a sighting, so one survey logging many rows a day does not dominate.
MIN_DAYS = 10              # sighting days a destination needs to be listed
MIN_DESTINATIONS = 3       # listed destinations a species needs for a page
MONTH_DAYS = 30            # sighting days and months with sightings needed to show the month chart
MONTH_COVERAGE = 6
SIGHTING_BASES = {"HUMAN_OBSERVATION", "OBSERVATION", "OCCURRENCE"}  # not telemetry, specimens or eDNA
TRACKING_TITLE = re.compile(r"track|telemetr|satellite|acoustic|tagging", re.I)
SHARED_DAYS = 0.8          # a destination sharing this share of its sighting days with a busier one is a duplicate
MERGE_DISTANCE_KM = 40     # same rule as the best-diving pages: some places exist under two spellings
MAX_DESTINATIONS = 20
TOP_DATASETS = 5

# name, plural, slug for every species in the cache.
SPECIES = {
    "Rhincodon typus": ("Whale shark", "whale sharks", "whale-shark"),
    "Mobula birostris": ("Oceanic manta ray", "oceanic manta rays", "oceanic-manta-ray"),
    "Mobula alfredi": ("Reef manta ray", "reef manta rays", "reef-manta-ray"),
    "Sphyrna lewini": ("Scalloped hammerhead", "scalloped hammerheads", "scalloped-hammerhead"),
    "Sphyrna mokarran": ("Great hammerhead", "great hammerheads", "great-hammerhead"),
    "Alopias pelagicus": ("Pelagic thresher shark", "pelagic thresher sharks", "pelagic-thresher-shark"),
    "Triaenodon obesus": ("Whitetip reef shark", "whitetip reef sharks", "whitetip-reef-shark"),
    "Chelonia mydas": ("Green sea turtle", "green sea turtles", "green-sea-turtle"),
    "Eretmochelys imbricata": ("Hawksbill sea turtle", "hawksbill sea turtles", "hawksbill-sea-turtle"),
    "Dugong dugon": ("Dugong", "dugongs", "dugong"),
    "Mola mola": ("Ocean sunfish", "ocean sunfish", "ocean-sunfish"),
    "Cheilinus undulatus": ("Humphead wrasse", "humphead wrasse", "humphead-wrasse"),
    "Hippocampus bargibanti": ("Pygmy seahorse", "pygmy seahorses", "pygmy-seahorse"),
    "Synchiropus splendidus": ("Mandarinfish", "mandarinfish", "mandarinfish"),
    # Added 2026-12: more animals divers travel for. Fetch them with tools/fetch_gbif_species.py.
    "Galeocerdo cuvier": ("Tiger shark", "tiger sharks", "tiger-shark"),
    "Carcharodon carcharias": ("Great white shark", "great white sharks", "great-white-shark"),
    "Carcharias taurus": ("Sand tiger shark", "sand tiger sharks", "sand-tiger-shark"),
    "Carcharhinus amblyrhynchos": ("Grey reef shark", "grey reef sharks", "grey-reef-shark"),
    "Carcharhinus melanopterus": ("Blacktip reef shark", "blacktip reef sharks", "blacktip-reef-shark"),
    "Carcharhinus leucas": ("Bull shark", "bull sharks", "bull-shark"),
    "Carcharhinus longimanus": ("Oceanic whitetip shark", "oceanic whitetip sharks", "oceanic-whitetip-shark"),
    "Carcharhinus galapagensis": ("Galapagos shark", "Galapagos sharks", "galapagos-shark"),
    "Carcharhinus falciformis": ("Silky shark", "silky sharks", "silky-shark"),
    "Carcharhinus perezii": ("Caribbean reef shark", "Caribbean reef sharks", "caribbean-reef-shark"),
    "Negaprion brevirostris": ("Lemon shark", "lemon sharks", "lemon-shark"),
    "Ginglymostoma cirratum": ("Nurse shark", "nurse sharks", "nurse-shark"),
    "Stegostoma fasciatum": ("Zebra shark", "zebra sharks", "zebra-shark"),
    "Alopias vulpinus": ("Common thresher shark", "common thresher sharks", "common-thresher-shark"),
    "Prionace glauca": ("Blue shark", "blue sharks", "blue-shark"),
    "Isurus oxyrinchus": ("Shortfin mako shark", "shortfin mako sharks", "shortfin-mako-shark"),
    "Aetobatus narinari": ("Spotted eagle ray", "spotted eagle rays", "spotted-eagle-ray"),
    "Hypanus americanus": ("Southern stingray", "southern stingrays", "southern-stingray"),
    "Taeniura lymma": ("Bluespotted ribbontail ray", "bluespotted ribbontail rays", "bluespotted-ribbontail-ray"),
    "Zalophus californianus": ("California sea lion", "California sea lions", "california-sea-lion"),
    "Zalophus wollebaeki": ("Galapagos sea lion", "Galapagos sea lions", "galapagos-sea-lion"),
    "Arctocephalus pusillus": ("Brown fur seal", "brown fur seals", "brown-fur-seal"),
    "Halichoerus grypus": ("Grey seal", "grey seals", "grey-seal"),
    "Trichechus manatus": ("West Indian manatee", "West Indian manatees", "west-indian-manatee"),
    "Tursiops truncatus": ("Common bottlenose dolphin", "common bottlenose dolphins", "common-bottlenose-dolphin"),
    "Stenella longirostris": ("Spinner dolphin", "spinner dolphins", "spinner-dolphin"),
    "Megaptera novaeangliae": ("Humpback whale", "humpback whales", "humpback-whale"),
    "Caretta caretta": ("Loggerhead sea turtle", "loggerhead sea turtles", "loggerhead-sea-turtle"),
    "Sepia apama": ("Giant cuttlefish", "giant cuttlefish", "giant-cuttlefish"),
    "Metasepia pfefferi": ("Flamboyant cuttlefish", "flamboyant cuttlefish", "flamboyant-cuttlefish"),
    "Enteroctopus dofleini": ("Giant Pacific octopus", "giant Pacific octopuses", "giant-pacific-octopus"),
    "Thaumoctopus mimicus": ("Mimic octopus", "mimic octopuses", "mimic-octopus"),
    "Odontodactylus scyllarus": ("Peacock mantis shrimp", "peacock mantis shrimp", "peacock-mantis-shrimp"),
    "Phycodurus eques": ("Leafy seadragon", "leafy seadragons", "leafy-seadragon"),
    "Phyllopteryx taeniolatus": ("Weedy seadragon", "weedy seadragons", "weedy-seadragon"),
    "Epinephelus itajara": ("Atlantic goliath grouper", "Atlantic goliath groupers", "atlantic-goliath-grouper"),
    "Bolbometopon muricatum": ("Bumphead parrotfish", "bumphead parrotfish", "bumphead-parrotfish"),
    "Rhinomuraena quaesita": ("Ribbon eel", "ribbon eels", "ribbon-eel"),
    "Antennarius commerson": ("Giant frogfish", "giant frogfish", "giant-frogfish"),
}


def _distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p = math.pi / 180
    x = (lon2 - lon1) * p * math.cos((lat1 + lat2) * p / 2)
    return 6371 * math.hypot(x, (lat2 - lat1) * p)


class SiteIndex:
    """Published dive sites on a 0.5 degree grid, for radius lookups."""

    def __init__(self, groups: list[dict]):
        self.cells: dict[tuple[int, int], list[tuple[float, float, str]]] = defaultdict(list)
        for group in groups:
            for site in group["sites"]:
                lat, lon = float(site["lat"]), float(site["lon"])
                self.cells[(math.floor(lat / 0.5), math.floor(lon / 0.5))].append((lat, lon, str(group["path"])))

    def destinations_near(self, lat: float, lon: float) -> set[str]:
        row, col = math.floor(lat / 0.5), math.floor(lon / 0.5)
        found = set()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for site_lat, site_lon, path in self.cells.get((row + dy, col + dx), ()):
                    if path not in found and _distance_km(lat, lon, site_lat, site_lon) <= RADIUS_KM:
                        found.add(path)
        return found


def tracking_datasets(dataset_meta: dict) -> set[str]:
    """Telemetry follows tagged animals rather than recording what divers see; some label it HUMAN_OBSERVATION."""
    def plain(title: str) -> str:  # "télémétrie" -> "telemetrie"
        return unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()

    return {key for key, meta in dataset_meta.items() if TRACKING_TITLE.search(plain(meta.get("title") or ""))}


def summarize_species(records, index: SiteIndex, excluded_datasets: set[str]) -> dict[str, dict]:
    """Per destination: the dates with a sighting (overall and by month) and records per dataset."""
    by_destination: dict[str, dict] = defaultdict(lambda: {"days": set(), "datasets": Counter()})
    for record in records:
        if (record.get("basisOfRecord") not in SIGHTING_BASES or record.get("datasetKey") in excluded_datasets
                or (record.get("coordinateUncertaintyInMeters") or 0) > MAX_UNCERTAINTY_M
                or not record.get("year") or not record.get("month")):
            continue
        day = (record["year"], record["month"], record.get("day"))
        for path in index.destinations_near(record["decimalLatitude"], record["decimalLongitude"]):
            entry = by_destination[path]
            entry["days"].add(day)
            entry["datasets"][record.get("datasetKey")] += 1
    return by_destination


def listed_destinations(by_destination: dict[str, dict], centres: dict[str, tuple[float, float, int]]) -> list[dict]:
    listed = []
    for path, entry in by_destination.items():
        if len(entry["days"]) < MIN_DAYS or path not in centres:
            continue
        months = [0] * 12
        for _, month, _ in entry["days"]:
            months[month - 1] += 1
        listed.append({
            "path": path, "days": len(entry["days"]), "months": months, "_dates": entry["days"],
            "show_months": len(entry["days"]) >= MONTH_DAYS and sum(1 for m in months if m) >= MONTH_COVERAGE,
        })
    # Larger destinations first, then drop any centred within MERGE_DISTANCE_KM of one already kept.
    listed.sort(key=lambda d: (-centres[d["path"]][2], d["path"]))
    kept: list[dict] = []
    for item in listed:
        lat, lon, _ = centres[item["path"]]
        if all(_distance_km(lat, lon, *centres[other["path"]][:2]) >= MERGE_DISTANCE_KM for other in kept):
            kept.append(item)
    # Nested destinations (e.g. a state and one of its islands) share most sightings; keep the busier one.
    kept.sort(key=lambda d: (-d["days"], d["path"]))
    distinct: list[dict] = []
    for item in kept:
        if all(len(item["_dates"] & other["_dates"]) < SHARED_DAYS * item["days"] for other in distinct):
            distinct.append(item)
    for item in distinct:
        del item["_dates"]
    return distinct[:MAX_DESTINATIONS]


def read_records(path: Path):
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        for line in handle:
            yield json.loads(line)


def build(groups: list[dict], cache: Path = CACHE) -> dict:
    manifest = json.loads((cache / "manifest.json").read_text(encoding="utf-8"))
    dataset_meta = json.loads((cache / "datasets.json").read_text(encoding="utf-8"))
    index = SiteIndex(groups)
    excluded = tracking_datasets(dataset_meta)
    centres = {
        str(group["path"]): (statistics.median(float(s["lat"]) for s in group["sites"]),
                             statistics.median(float(s["lon"]) for s in group["sites"]), len(group["sites"]))
        for group in groups if group["sites"]
    }
    species, missing = [], []
    for scientific, (name, plural, slug) in SPECIES.items():
        info = manifest["species"].get(scientific)
        if info is None or not (cache / f"{scientific.replace(' ', '_')}.jsonl.gz").is_file():
            missing.append(scientific)  # not fetched yet: tools/fetch_gbif_species.py
            continue
        by_destination = summarize_species(read_records(cache / f"{scientific.replace(' ', '_')}.jsonl.gz"), index, excluded)
        destinations = listed_destinations(by_destination, centres)
        if len(destinations) < MIN_DESTINATIONS:
            continue
        datasets = Counter()
        for item in destinations:
            datasets.update(by_destination[item["path"]]["datasets"])
        species.append({
            "slug": slug, "name": name, "plural": plural, "scientific": scientific, "gbif_key": info["taxonKey"],
            "fetched": info["fetched_at"][:10],
            "days": sum(d["days"] for d in destinations), "destinations": destinations,
            "datasets": [{"key": key, "title": dataset_meta.get(key, {}).get("title") or key,
                          "license": dataset_meta.get(key, {}).get("license"), "records": count}
                         for key, count in datasets.most_common(TOP_DATASETS)],
            "dataset_count": len(datasets),
        })
    if missing:
        print(f"Not in the GBIF cache, skipped (run tools/fetch_gbif_species.py): {', '.join(missing)}", file=sys.stderr)
    fetched = sorted(info["fetched_at"] for info in manifest["species"].values())
    return {
        "schema": SCHEMA,
        "source": {"name": "GBIF.org occurrence search", "filters": manifest["filters"],
                   "fetched": fetched[-1][:10] if fetched else None,
                   "fetched_first": fetched[0][:10] if fetched else None, "radius_km": RADIUS_KM,
                   "max_uncertainty_m": MAX_UNCERTAINTY_M},
        "species": species,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    args = parser.parse_args()
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)

    def published(path: str) -> bool:
        return (ROOT / path.strip("/") / "index.html").is_file()

    groups = [group for group in seo.destination_groups(candidates) if published(str(group["path"]))]
    for group in groups:
        group["sites"] = [site for site in group["sites"] if published(f'dive-sites/{site["slug"]}')]
    payload = build(groups, args.cache)
    OUTPUT.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({s["slug"]: len(s["destinations"]) for s in payload["species"]}))


if __name__ == "__main__":
    main()
