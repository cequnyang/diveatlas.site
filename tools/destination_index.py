#!/usr/bin/env python3
"""Small lookup from a map site's country + region to its destination landing page.

The map loads regions/destination-index.json lazily (first popup, first search)
so a site popup or area search result can link to /regions/<country>/<region>/.
A destination is a (country, region) pair with enough sites to get a page, so a
site belongs to at most one destination through its own country and region
fields; no geometry is needed.

Entry fields (keyed by normalized "country|region", the same normalisation as
js/area-search.js):
  p  destination path after /regions/ without the trailing slash, including any
     collision suffix (the page is /regions/<p>/)
  n  region name (the country is part of the lookup key and the site record)
  s  published site count
  y, x  centre latitude, longitude (median of site coordinates, 2 decimals)
  m  optional bitmask of the best months (bit 0 = January), when the monthly
     ratings cover the destination and the good season is narrower than the year
  sp optional top species slugs by days sighted; the species page is /species/<slug>/
"""
from __future__ import annotations

import json
import re
import statistics
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "regions" / "destination-index.json"
SCHEMA = "destination-index-v1"
TOP_SPECIES = 3
MAX_BEST_MONTHS = 7


def index_key(country: object, region: object) -> str:
    """Mirror normalize() in js/area-search.js, joined by a pipe."""
    def normalize(value: object) -> str:
        text = unicodedata.normalize("NFD", str(value or ""))
        text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
        return re.sub(r"[\W_]+", " ", text).strip()
    return f"{normalize(country)}|{normalize(region)}"


def best_month_mask(sites: list[dict], ratings: dict[str, list], min_sites: int, margin: float,
                    score_of) -> int:
    scored = [scores for site in sites if (scores := score_of(site, ratings))]
    if len(scored) < min_sites:
        return 0
    medians = []
    for month in range(12):
        values = [scores[month] for scores in scored if scores[month] is not None]
        if len(values) < min_sites:
            return 0
        medians.append(statistics.median(values))
    peak = max(medians)
    months = [month for month, value in enumerate(medians) if value >= peak - margin]
    if len(months) > MAX_BEST_MONTHS:
        return 0  # good all year: no particular season to show
    return sum(1 << month for month in months)


def build_index(groups: list[dict], species=None, ratings: dict[str, list] | None = None,
                min_rated_sites: int = 3, peak_margin: float = 3, score_of=None) -> dict:
    destinations: dict[str, dict] = {}
    for group in groups:
        sites = group["sites"]
        entry: dict[str, object] = {
            "p": str(group["path"])[len("/regions/"):].rstrip("/"), "n": str(group["region"]),
            "s": len(sites),
            "y": round(statistics.median(float(site["lat"]) for site in sites), 2),
            "x": round(statistics.median(float(site["lon"]) for site in sites), 2),
        }
        if ratings and score_of:
            mask = best_month_mask(sites, ratings, min_rated_sites, peak_margin, score_of)
            if mask:
                entry["m"] = mask
        pairs = species.by_path.get(str(group["path"])) if species else None
        if pairs:
            entry["sp"] = [sp["slug"] for sp, _ in pairs[:TOP_SPECIES]]
        key = index_key(group["country"], group["region"])
        if key in destinations:
            raise ValueError(f"Duplicate destination index key: {key}")
        destinations[key] = entry
    return {"schema": SCHEMA, "destinations": destinations}


def write_index(groups: list[dict], output: Path = OUTPUT) -> dict:
    """Build from the generator's destination groups and write the JSON file."""
    try:
        from . import best_diving_pages as best
        from .destination_species import DestinationSpecies
    except ImportError:
        import best_diving_pages as best
        from destination_species import DestinationSpecies
    ratings, _ = best.load_ratings()
    payload = build_index(groups, DestinationSpecies(ROOT), ratings, best.MIN_RATED_SITES,
                          best.PEAK_MARGIN, best._site_scores)
    output.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n",
                      encoding="utf-8", newline="\n")
    return payload


def main() -> None:
    """Refresh regions/destination-index.json without regenerating any page.

    Uses the generator's own candidate and grouping rules, then keeps only the
    destinations whose landing page is already committed under regions/.
    """
    try:
        from . import generate_seo_pages as seo
    except ImportError:
        import generate_seo_pages as seo
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)
    groups = [group for group in seo.destination_groups(candidates)
              if (ROOT / str(group["path"]).lstrip("/") / "index.html").is_file()]
    payload = write_index(groups)
    print(f"{len(payload['destinations'])} destinations -> {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
