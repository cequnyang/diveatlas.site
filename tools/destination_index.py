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

The top-level "aliases" maps the key of a destination folded into another (see
merge_plan) to the key of the destination it now belongs to; its page redirects there.
"""
from __future__ import annotations

import json
import math
import re
import statistics
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "regions" / "destination-index.json"
SCHEMA = "destination-index-v1"
BASE_URL = "https://diveatlas.site"
TOP_SPECIES = 3
MAX_BEST_MONTHS = 7
MERGE_KM = 1500
KEEP_APART = {"red sea"}
DIRECTIONAL_REGIONS = {"north", "south", "east", "west", "northern", "southern", "eastern", "western", "central"}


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


def _distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def _centre(sites: list[dict]) -> tuple[float, float]:
    return (statistics.median(float(site["lat"]) for site in sites),
            statistics.median(float(site["lon"]) for site in sites))


def merge_plan(groups: list[dict]) -> list[tuple[dict, list[dict]]]:
    """Fold destinations that are the same place recorded under different country spellings.

    The site data spells some countries several ways ("United States" and "United States
    of America", "Turkey" and "Türkiye"), files territories under their sovereign state
    ("Netherlands" / "Curaçao") and leaves a few countries blank, so one place can have
    several destination pages. Groups with the same region name are folded into the one
    with the most sites when they lie within MERGE_KM of it, or when a country is blank.
    Names in KEEP_APART are different places in different countries (the Egyptian and
    Saudi Red Sea coasts) and only absorb groups without a country. The largest group
    keeps its page path, so no published URL changes; the others redirect to it.
    """
    by_name: dict[str, list[dict]] = {}
    for group in groups:
        by_name.setdefault(index_key("", group["region"]), []).append(group)
    plan = []
    for name, members in by_name.items():
        members = sorted(members, key=lambda group: (-len(group["sites"]), str(group["path"])))
        remaining = members
        while remaining:
            survivor, absorbed, rest = remaining[0], [], []
            centre = _centre(survivor["sites"])
            for group in remaining[1:]:
                blank = not str(group["country"]).strip() or not str(survivor["country"]).strip()
                near = _distance_km(centre, _centre(group["sites"])) <= MERGE_KM
                same_place = blank or (near and name.lstrip("|") not in KEEP_APART)
                (absorbed if same_place else rest).append(group)
            plan.append((survivor, absorbed))
            remaining = rest
    return plan


def redirects(groups: list[dict]) -> dict[str, str]:
    """Absorbed destination page path -> the path of the page it was folded into."""
    return {str(group["path"]): str(survivor["path"])
            for survivor, absorbed in merge_plan(groups) for group in absorbed}


def display_name(country: object, region: object) -> str:
    """A label that reads on its own: "Southern" (an Israeli district) becomes "Southern Israel"."""
    region, country = str(region).strip(), str(country).strip()
    if country and region.casefold() in DIRECTIONAL_REGIONS:
        return f"{region} {country}"
    return region


def build_index(groups: list[dict], species=None, ratings: dict[str, list] | None = None,
                min_rated_sites: int = 3, peak_margin: float = 3, score_of=None) -> dict:
    destinations: dict[str, dict] = {}
    aliases: dict[str, str] = {}
    for survivor, absorbed in merge_plan(groups):
        group = survivor
        sites = [site for member in (survivor, *absorbed) for site in member["sites"]]
        entry: dict[str, object] = {
            "p": str(group["path"])[len("/regions/"):].rstrip("/"),
            "n": display_name(group["country"], group["region"]),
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
        for member in absorbed:
            aliases[index_key(member["country"], member["region"])] = key
    for alias in aliases:
        if alias in destinations:
            raise ValueError(f"Destination alias shadows a destination: {alias}")
    return {"schema": SCHEMA, "destinations": destinations, "aliases": aliases}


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


def redirect_page(target: str) -> str:
    """A static stand-in for a folded destination page (GitHub Pages has no server redirects)."""
    url = BASE_URL + target
    return (
        '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        f'<title>Moved: DiveAtlas</title>\n<link rel="canonical" href="{url}">\n'
        '<meta name="robots" content="noindex, follow">\n'
        f'<meta http-equiv="refresh" content="0; url={target}">\n'
        f'<script>location.replace({json.dumps(target)} + location.search + location.hash);</script>\n'
        f'</head>\n<body>\n<p>This destination guide has moved to <a href="{target}">{url}</a>.</p>\n</body>\n</html>\n'
    )


def write_redirects(groups: list[dict], root: Path = ROOT) -> dict[str, str]:
    """Turn every page under each folded destination into a redirect and drop it from sitemap.xml."""
    moved = redirects(groups)
    for source, target in moved.items():
        folder = root / source.strip("/")
        # The page and its own list pages only: a folded /regions/<region>/ page with no
        # country can hold other destinations' folders (regions/israel/israel/).
        pages = [folder / "index.html", *(page for part in ("sites", "related")
                                           for page in (folder / part).rglob("index.html"))]
        for page in sorted(page for page in pages if page.is_file()):
            page.write_text(redirect_page(target), encoding="utf-8", newline="\n")
    sitemap = root / "sitemap.xml"
    if moved and sitemap.is_file():
        exact = {f"<loc>{BASE_URL}{source}</loc>" for source in moved}
        prefixes = tuple(f"<loc>{BASE_URL}{source}{part}/" for source in moved for part in ("sites", "related"))
        text = sitemap.read_text(encoding="utf-8")
        kept = re.sub(r"\s*<url>\s*(<loc>[^<]*</loc>)\s*</url>",
                      lambda match: "" if match.group(1) in exact or match.group(1).startswith(prefixes) else match.group(0), text)
        if kept != text:
            sitemap.write_text(kept, encoding="utf-8", newline="\n")
    return moved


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
    moved = write_redirects(groups)
    print(f"{len(payload['destinations'])} destinations -> {OUTPUT.relative_to(ROOT)}; "
          f"{len(moved)} folded destination pages redirect")


if __name__ == "__main__":
    main()
