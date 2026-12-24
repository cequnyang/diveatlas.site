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
  m  optional bitmask of the best months (bit 0 = January), from the median monthly
     score of the destination's rated sites (see month_scores and best_month_mask)
  sp optional top species slugs by days sighted; the species page is /species/<slug>/
  h  optional area outline: the convex hull of the sites (all merged sites
     included; strays far beyond the rest left out), padded outward by HULL_PAD_KM and cut to at most HULL_MAX_POINTS
     corners, as a flat list of whole hundredths of a degree: the first corner's
     latitude and longitude offsets from y, x, then each next corner's offsets from
     the one before ([dy0, dx0, dy1, dx1, ...]; / 100 gives degrees). Longitudes are
     unwrapped around x, so an outline across the antimeridian stays in one piece.
     Left out when the sites have fewer than 3 distinct positions: the map then
     draws a circle around the centre instead.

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
# As in js/site-months.js.
BEST_MARGIN = 2
FLAT_YEAR = 4
MERGE_KM = 1500
KEEP_APART = {"red sea"}
HULL_PAD_KM = 7
HULL_MAX_POINTS = 12
# Corners whose removal changes the outline's area by less than this share are dropped.
HULL_MIN_CORNER_SHARE = 0.015
# Sites further from the centre than both of these are left out of the outline.
HULL_MIN_REACH_KM = 100
HULL_REACH_FACTOR = 3
# Some region names repeat their country ("Philippines Puerto Galera"). The page path and the
# index key keep the recorded name; the name shown drops the country when what is left is a
# place name on its own. These keep the full name: the recorded name is the proper name
# ("Belize Barrier Reef"), or the rest means nothing alone ("Coast", "Proper").
COUNTRY_PREFIX_KEEP = {"belize|belize barrier reef", "finland|finland proper", "kenya|kenya coast", "malta|malta and gozo"}
# A destination recorded under a second name for the same place, folded into another one:
# index key -> (index key of the destination it joins, the name shown for it).
EXPLICIT_FOLDS = {"jordan|jordan aqaba red sea": ("jordan|aqaba", "Aqaba")}
# A remainder that starts with one of these is not a place name ("Malta" + "and Gozo").
PREFIX_CONNECTORS = {"and", "of", "the", "&"}
DIRECTIONAL_REGIONS = {"north", "south", "east", "west", "northern", "southern", "eastern", "western", "central"}


def _normalize(value: object) -> str:
    text = unicodedata.normalize("NFD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    return re.sub(r"[\W_]+", " ", text).strip()


def index_key(country: object, region: object) -> str:
    """Mirror normalize() in js/area-search.js, joined by a pipe."""
    return f"{_normalize(country)}|{_normalize(region)}"


def month_scores(sites: list[dict], ratings: dict[str, list], min_sites: int, score_of) -> list[int] | None:
    """The destination's score for each month: the median over its rated sites, to a
    whole point. None unless min_sites of them are rated, or all of its sites are."""
    scored = [scores for site in sites if (scores := score_of(site, ratings))]
    needed = min(min_sites, len(sites))
    values = [[scores[month] for scores in scored if scores[month] is not None] for month in range(12)]
    if not needed or any(len(month) < needed for month in values):
        return None
    return [math.floor(statistics.median(month) + .5) for month in values]


def best_month_mask(scores: list[int] | None) -> int:
    """The best months (bit 0 = January), by the rule of js/site-months.js: within
    BEST_MARGIN points of the best; a year within FLAT_YEAR points has none."""
    if not scores or max(scores) - min(scores) <= FLAT_YEAR:
        return 0
    peak = max(scores)
    return sum(1 << month for month, value in enumerate(scores) if peak - value <= BEST_MARGIN)


def _distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def _centre(sites: list[dict]) -> tuple[float, float]:
    return (statistics.median(float(site["lat"]) for site in sites),
            statistics.median(float(site["lon"]) for site in sites))


def _convex_hull(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Andrew's monotone chain; counter-clockwise, without collinear points."""
    points = sorted(set(points))
    if len(points) < 3:
        return points
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower: list[tuple[float, float]] = []
    upper: list[tuple[float, float]] = []
    for point in points:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], point) <= 0:
            lower.pop()
        lower.append(point)
    for point in reversed(points):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], point) <= 0:
            upper.pop()
        upper.append(point)
    return lower[:-1] + upper[:-1]


def _polygon_area(points: list[tuple[float, float]]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))) / 2


def area_hull(sites: list[dict], centre: tuple[float, float]) -> list[int] | None:
    """The destination's outline for the map (field h, see the module docstring)."""
    lat0, lon0 = centre
    distinct = {(round(float(site["lat"]), 5), round(float(site["lon"]), 5)) for site in sites}
    if len(distinct) < 3:
        return None
    kx, ky = 111.32 * math.cos(math.radians(lat0)), 110.57
    kx = max(kx, 1.0)
    # Local kilometres around the centre, longitudes unwrapped towards it.
    local = [((lon + 360 * round((lon0 - lon) / 360) - lon0) * kx, (lat - lat0) * ky) for lat, lon in distinct]
    # A stray site far beyond the rest (a mislabelled region) would stretch the
    # outline across the sea: keep the sites within reach of the bulk.
    distances = sorted(math.hypot(x, y) for x, y in local)
    reach = max(HULL_MIN_REACH_KM, HULL_REACH_FACTOR * distances[int(0.8 * (len(distances) - 1))])
    local = [point for point in local if math.hypot(*point) <= reach]
    if len(local) < 3:
        return None
    hull = _convex_hull(local)
    # Pad outward: the hull of a ring of points around every corner.
    ring = [(math.cos(2 * math.pi * k / 16), math.sin(2 * math.pi * k / 16)) for k in range(16)]
    outline = _convex_hull([(x + HULL_PAD_KM * cx, y + HULL_PAD_KM * cy) for x, y in hull for cx, cy in ring])
    total = _polygon_area(outline)
    while len(outline) > 4:
        losses = [_polygon_area([outline[i - 1], outline[i], outline[(i + 1) % len(outline)]]) for i in range(len(outline))]
        smallest = min(range(len(outline)), key=losses.__getitem__)
        if len(outline) <= HULL_MAX_POINTS and losses[smallest] >= HULL_MIN_CORNER_SHARE * total:
            break
        outline.pop(smallest)
    flat: list[int] = []
    previous = (round(lat0 * 100), round(lon0 * 100))
    for x, y in outline:
        point = (round((lat0 + y / ky) * 100), round((lon0 + x / kx) * 100))
        flat += [point[0] - previous[0], point[1] - previous[1]]
        previous = point
    return flat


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
    # Groups are the same place when the recorded region name matches (the country spelled
    # differently) or when the name shown does ("Philippines Bohol" and "Bohol").
    parent = list(range(len(groups)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for names in (lambda g: index_key("", g["region"]), lambda g: index_key("", display_name(g["country"], g["region"]))):
        first: dict[str, int] = {}
        for i, group in enumerate(groups):
            parent[find(i)] = find(first.setdefault(names(group), i))
    by_key = {index_key(group["country"], group["region"]): i for i, group in enumerate(groups)}
    for source, (target, _) in EXPLICIT_FOLDS.items():
        if source in by_key and target in by_key:
            parent[find(by_key[source])] = find(by_key[target])
    components: dict[int, list[dict]] = {}
    for i, group in enumerate(groups):
        components.setdefault(find(i), []).append(group)
    plan = []
    for members in components.values():
        name = index_key("", members[0]["region"])
        shown = {index_key("", display_name(group["country"], group["region"])) for group in members}
        keep_apart = bool({name.lstrip("|"), *(key.lstrip("|") for key in shown)} & KEEP_APART)
        members = sorted(members, key=lambda group: (-len(group["sites"]), str(group["path"])))
        remaining = members
        while remaining:
            survivor, absorbed, rest = remaining[0], [], []
            centre = _centre(survivor["sites"])
            for group in remaining[1:]:
                blank = not str(group["country"]).strip() or not str(survivor["country"]).strip()
                near = _distance_km(centre, _centre(group["sites"])) <= MERGE_KM
                same_place = blank or (near and not keep_apart)
                (absorbed if same_place else rest).append(group)
            plan.append((survivor, absorbed))
            remaining = rest
    return plan


def redirects(groups: list[dict]) -> dict[str, str]:
    """Absorbed destination page path -> the path of the page it was folded into."""
    return {str(group["path"]): str(survivor["path"])
            for survivor, absorbed in merge_plan(groups) for group in absorbed}


def strip_country_prefix(country: object, region: object) -> str:
    """"Philippines Puerto Galera" -> "Puerto Galera"; the full name when it is a proper name
    (COUNTRY_PREFIX_KEEP), or when the rest does not stand alone. Mirrors displayName() in
    js/area-search.js."""
    region, country = str(region).strip(), str(country).strip()
    if " | " in region:
        # A combined name whose first part repeats the country: each part on its own.
        parts = region.split(" | ")
        if strip_country_prefix(country, parts[0]) == parts[0]:
            return region
        return " | ".join(strip_country_prefix(country, part) for part in parts)
    if not country or index_key(country, region) in COUNTRY_PREFIX_KEEP:
        return region
    words = region.split()
    count = len(_normalize(country).split())
    if not count or len(words) <= count or _normalize(" ".join(words[:count])) != _normalize(country):
        return region
    rest = words[count:]
    if rest[0].casefold() in PREFIX_CONNECTORS or not _normalize(" ".join(rest)):
        return region
    return " ".join(rest)


def display_name(country: object, region: object) -> str:
    """A label that reads on its own: "Southern" (an Israeli district) becomes "Southern Israel",
    and a region that repeats its country loses it ("Philippines Bohol" becomes "Bohol")."""
    region, country = str(region).strip(), str(country).strip()
    if index_key(country, region) in EXPLICIT_FOLDS:
        return EXPLICIT_FOLDS[index_key(country, region)][1]
    if country and region.casefold() in DIRECTIONAL_REGIONS:
        return f"{region} {country}"
    return strip_country_prefix(country, region)


def build_index(groups: list[dict], species=None, ratings: dict[str, list] | None = None,
                min_rated_sites: int = 3, score_of=None) -> dict:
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
        hull = area_hull(sites, (float(entry["y"]), float(entry["x"])))
        if hull:
            entry["h"] = hull
        if ratings and score_of:
            mask = best_month_mask(month_scores(sites, ratings, min_rated_sites, score_of))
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
                          best._site_scores)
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
