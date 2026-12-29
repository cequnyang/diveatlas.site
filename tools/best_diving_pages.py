#!/usr/bin/env python3
"""Generate /best-diving/ month pages that rank destinations by DiveAtlas Rating.

Each destination page group (see generate_seo_pages.destination_groups) gets a
monthly score: the median rating of its dive sites for that month, from
datasets/dive-site-monthly-ratings.json.gz (a deploy build uses the scores it
recomputed instead: tools/destination_scores.py). A destination is ranked for a month
only when that month is within PEAK_MARGIN points of its best month and at least
"good"; destinations that barely change through the year are listed separately
as good in any month, so the twelve pages do not repeat the same places.
Destinations within MERGE_DISTANCE_KM of a larger destination are left out,
because the source data records some places under several region spellings.

Run on its own (`python tools/best_diving_pages.py`) to rewrite best-diving/
and its sitemap.xml entries; generate_seo_pages.py also calls build_pages().
"""
from __future__ import annotations

import gzip
import json
import math
import shutil
import statistics
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import quote

try:
    from . import generate_seo_pages as seo
except ImportError:  # run as a script from tools/
    import generate_seo_pages as seo

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "best-diving"
RATINGS = ROOT / "datasets" / "dive-site-monthly-ratings.json.gz"
RATINGS_SCHEMA = "dive-site-monthly-ratings-v1"
STYLESHEET = "/assets/best-diving.css?v=1"
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
MONTH_SLUGS = [month.lower() for month in MONTHS]
MIN_RATED_SITES = 3
PEAK_MARGIN = 3
YEAR_ROUND_RANGE = 5
MERGE_DISTANCE_KM = 40
RANK_SIZE = 20
YEAR_ROUND_SIZE = 12
TOP_SITES = 3
RATING_NOTE = ("Scores out of 100 for a typical month, modelled from water clarity, current, waves and water "
               "temperature, plus reef habitat, fish and heat-stress records. A planning guide, not a forecast: "
               "check local conditions before you dive.")


def load_ratings(scores: Path | None = None) -> tuple[dict[str, list], dict[str, int]]:
    """The committed ratings, or the scores.json a build recomputed (tools/precompute_site_scores.js)."""
    payload = json.loads(scores.read_text(encoding="utf-8") if scores else gzip.decompress(RATINGS.read_bytes()))
    if payload.get("schema") != ("site-scores-v1" if scores else RATINGS_SCHEMA):
        raise ValueError("Unsupported monthly ratings dataset")
    # scores.json lists a site without any score as twelve nulls; the committed ratings leave it out,
    # so it must not count as a rated site here either.
    sites = {site_id: entry for site_id, entry in payload["sites"].items()
             if any(value is not None for value in entry[2:14])}
    return sites, dict(payload["thresholds"])


def _distance_km(a: dict, b: dict) -> float:
    p = math.pi / 180
    x = (b["lon"] - a["lon"]) * p * math.cos((a["lat"] + b["lat"]) * p / 2)
    return 6371 * math.hypot(x, (b["lat"] - a["lat"]) * p)


def _site_scores(site: dict, ratings: dict[str, list]) -> list | None:
    entry = ratings.get(str(site["site_id"]))
    # Same guard as the site pages: ratings recorded for moved coordinates are stale.
    if not entry or abs(float(site["lat"]) - entry[0]) > 1e-6 or abs(float(site["lon"]) - entry[1]) > 1e-6:
        return None
    return entry[2:14]


def rated_destinations(groups: list[dict], ratings: dict[str, list]) -> list[dict]:
    destinations = []
    for group in groups:
        sites = [(site, scores) for site in group["sites"] if (scores := _site_scores(site, ratings))]
        if len(sites) < MIN_RATED_SITES:
            continue
        medians = []
        for month in range(12):
            values = [scores[month] for _, scores in sites if scores[month] is not None]
            medians.append(statistics.median(values) if len(values) >= MIN_RATED_SITES else None)
        if None in medians:
            continue
        destinations.append({
            "group": group, "sites": sites, "medians": medians,
            "lat": statistics.median(float(site["lat"]) for site, _ in sites),
            "lon": statistics.median(float(site["lon"]) for site, _ in sites),
        })
    destinations.sort(key=lambda d: (-len(d["sites"]), str(d["group"]["path"])))
    kept: list[dict] = []
    for destination in destinations:
        if all(_distance_km(destination, other) >= MERGE_DISTANCE_KM for other in kept):
            kept.append(destination)
    return kept


def month_rankings(destinations: list[dict], good: int) -> tuple[list[list[dict]], list[dict]]:
    def year_round(d: dict) -> bool:
        return min(d["medians"]) >= good and max(d["medians"]) - min(d["medians"]) < YEAR_ROUND_RANGE

    def name(d: dict) -> str:
        return str(d["group"]["region"]).casefold()

    steady = sorted((d for d in destinations if year_round(d)),
                    key=lambda d: (-statistics.mean(d["medians"]), -len(d["sites"]), name(d)))
    seasonal = [d for d in destinations if not year_round(d)]
    rankings = []
    for month in range(12):
        ranked = [d for d in seasonal
                  if d["medians"][month] >= good and d["medians"][month] >= max(d["medians"]) - PEAK_MARGIN]
        ranked.sort(key=lambda d: (-d["medians"][month], -len(d["sites"]), name(d)))
        rankings.append(ranked[:RANK_SIZE])
    return rankings, steady[:YEAR_ROUND_SIZE]


def _score(value: float) -> str:
    return f"{value:g}"


def _label(value: float, thresholds: dict[str, int]) -> str:
    if value >= thresholds["excellent"]:
        return "Excellent"
    return "Good" if value >= thresholds["good"] else "Fair"


def _peak_months(medians: list[float]) -> str:
    """Name the months within PEAK_MARGIN of the best, as wrapped ranges (e.g. Nov–Feb)."""
    peak = max(medians)
    flags = [value >= peak - PEAK_MARGIN for value in medians]
    if all(flags):
        return "all year"
    start = next(i for i in range(12) if not flags[i])  # begin the scan after a gap so ranges wrap
    runs, run = [], []
    for step in range(1, 13):
        month = (start + step) % 12
        if flags[month]:
            run.append(month)
        elif run:
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    runs.sort(key=lambda r: r[0])
    return ", ".join(MONTHS[r[0]][:3] if len(r) == 1 else f"{MONTHS[r[0]][:3]}–{MONTHS[r[-1]][:3]}" for r in runs)


def _month_nav(current: int | None) -> str:
    links = []
    for index, month in enumerate(MONTHS):
        current_attr = ' aria-current="page"' if index == current else ""
        links.append(f'<li><a href="/best-diving/{MONTH_SLUGS[index]}/"{current_attr}>{month[:3]}</a></li>')
    return f'<nav class="best-diving-months" aria-label="Best diving by month"><ol>{"".join(links)}</ol></nav>'


def _destination_entry(rank: int, destination: dict, month: int, photo: dict, thresholds: dict[str, int]) -> str:
    group = destination["group"]
    path, region, country = str(group["path"]), str(group["region"]), str(group["country"])
    score = destination["medians"][month]
    best_sites = sorted(
        ((site, scores[month]) for site, scores in destination["sites"] if scores[month] is not None),
        key=lambda item: (-item[1], str(item[0]["name"]).casefold()))[:TOP_SITES]
    site_items = "".join(
        f'<li><a href="/dive-sites/{quote(str(site["slug"]))}/">{seo.html_text(site["name"])}</a>'
        f' <span class="best-diving-site-score">{_score(value)}</span></li>'
        for site, value in best_sites)
    label = _label(score, thresholds)
    return f'''<li class="best-diving-entry">
  <a class="best-diving-entry__image" href="{seo.html_text(path)}" tabindex="-1" aria-hidden="true"><img src="{seo.html_text(photo["src"])}" alt="" loading="lazy" decoding="async"></a>
  <div class="best-diving-entry__body">
    <p class="best-diving-entry__rank">#{rank}</p>
    <h2><a href="{seo.html_text(path)}">{seo.html_text(seo.display_name(country, region))}</a></h2>
    <p class="best-diving-entry__place">{seo.html_text(country)} · {len(destination["sites"])} rated dive sites · best {seo.html_text(_peak_months(destination["medians"]))}</p>
    <p class="best-diving-entry__score best-diving-entry__score--{label.lower()}"><strong>{_score(score)}</strong>/100 <span>{label} in {MONTHS[month]}</span></p>
    <p class="best-diving-entry__sites-heading">Top-rated sites in {MONTHS[month]}</p>
    <ul class="best-diving-entry__sites">{site_items}</ul>
  </div>
</li>'''


def _steady_list(steady: list[dict]) -> str:
    if not steady:
        return ""
    items = "".join(
        f'<li><a href="{seo.html_text(d["group"]["path"])}">{seo.html_text(seo.display_name(d["group"]["country"], d["group"]["region"]))}</a>'
        f' <span>{seo.html_text(d["group"]["country"])} · {_score(min(d["medians"]))}–{_score(max(d["medians"]))}</span></li>'
        for d in steady)
    return (f'<section class="best-diving-steady" aria-labelledby="steady-heading"><h2 id="steady-heading">Good in any month</h2>'
            f'<p>These destinations score within {YEAR_ROUND_RANGE} points all year, so they are not ranked by month.</p>'
            f'<ul>{items}</ul></section>')


def _page(title: str, description: str, canonical: str, main: str, item_urls: list[str]) -> str:
    body = f'''{seo.site_header_fallback()}
<main class="region-browser best-diving-page">
{main}
</main>
{seo.site_footer_markup()}'''
    markup = seo.page_shell(title, description, canonical, body, body_class="region-browser-page best-diving")
    structured = {
        "@context": "https://schema.org", "@type": "ItemList", "name": title.split(" | ")[0],
        "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": url} for i, url in enumerate(item_urls)],
    }
    head = (f'  <link rel="stylesheet" href="{STYLESHEET}">\n'
            f'  <script type="application/ld+json">{json.dumps(structured, ensure_ascii=False)}</script>\n</head>')
    return markup.replace("</head>", head, 1)


def month_page(month: int, ranked: list[dict], steady: list[dict], photos: dict, thresholds: dict[str, int]) -> str:
    name = MONTHS[month]
    entries = "\n".join(_destination_entry(i + 1, d, month, photos[str(d["group"]["path"])], thresholds)
                        for i, d in enumerate(ranked))
    leaders = ", ".join(seo.display_name(d["group"]["country"], d["group"]["region"]) for d in ranked[:3])
    description = (f"The {len(ranked)} dive destinations at their best in {name}, ranked by DiveAtlas Rating"
                   + (f": {leaders} and more." if leaders else "."))
    main = f'''  {_month_nav(month)}
  <h1>Best diving in {name}</h1>
  <p class="lead">Destinations where {name} is one of the best months of the year, ranked by the median DiveAtlas Rating of their dive sites in {name}.</p>
  <ol class="best-diving-list">
{entries}
  </ol>
  {_steady_list(steady)}
  <p class="season-note">{RATING_NOTE} A destination is listed when {name} is within {PEAK_MARGIN} points of its best month.</p>
  <p><a href="/best-diving/">Best diving by month</a> · <a href="/regions/">All destinations</a> · <a href="/species/">Where to see marine life</a></p>'''
    return _page(f"Best Places to Dive in {name} | DiveAtlas", description,
                 f"{seo.BASE_URL}/best-diving/{MONTH_SLUGS[month]}/", main,
                 [f'{seo.BASE_URL}{d["group"]["path"]}' for d in ranked])


def index_page(rankings: list[list[dict]], steady: list[dict]) -> str:
    cards = []
    for month, ranked in enumerate(rankings):
        leaders = "".join(f'<li>{seo.html_text(seo.display_name(d["group"]["country"], d["group"]["region"]))}</li>' for d in ranked[:3])
        cards.append(f'<li class="best-diving-month-card"><h2><a href="/best-diving/{MONTH_SLUGS[month]}/">{MONTHS[month]}</a></h2>'
                     f'<ol>{leaders}</ol></li>')
    main = f'''  <h1>Best diving by month</h1>
  <p class="lead">Where to dive in each month of the year, ranked by DiveAtlas Rating. Each month lists the destinations at their seasonal best.</p>
  <ul class="best-diving-month-grid">{"".join(cards)}</ul>
  {_steady_list(steady)}
  <p class="season-note">{RATING_NOTE}</p>
  <p><a href="/species/">Where to see marine life</a> · <a href="/regions/">All destinations</a></p>'''
    return _page("Best Diving by Month | DiveAtlas",
                 "Find the best dive destinations for every month of the year, ranked by DiveAtlas Rating.",
                 f"{seo.BASE_URL}/best-diving/", main,
                 [f"{seo.BASE_URL}/best-diving/{slug}/" for slug in MONTH_SLUGS])


def build_pages(groups: list[dict], photos_by_path: dict[str, dict],
                ratings_and_thresholds: tuple[dict[str, list], dict[str, int]] | None = None,
                output: Path | None = None) -> list[str]:
    """Rewrite best-diving/ from destination groups; return the page URLs for the sitemap."""
    ratings, thresholds = ratings_and_thresholds or load_ratings()
    output = output or OUTPUT
    rankings, steady = month_rankings(rated_destinations(groups, ratings), thresholds["good"])
    if output.exists():
        shutil.rmtree(output)
    seo.write_page(output / "index.html", index_page(rankings, steady))
    urls = [f"{seo.BASE_URL}/best-diving/"]
    for month, ranked in enumerate(rankings):
        seo.write_page(output / MONTH_SLUGS[month] / "index.html",
                       month_page(month, ranked, steady, photos_by_path, thresholds))
        urls.append(f"{seo.BASE_URL}/best-diving/{MONTH_SLUGS[month]}/")
    return urls


def replace_sitemap_urls(urls: list[str], prefix_path: str = "/best-diving/") -> None:
    """Swap a generator's URLs (those under prefix_path) in the root sitemap without rebuilding the rest."""
    namespace = "http://www.sitemaps.org/schemas/sitemap/0.9"
    ET.register_namespace("", namespace)
    tree = ET.parse(seo.SITEMAP)
    urlset = tree.getroot()
    prefix = f"{seo.BASE_URL}{prefix_path}"
    existing = [item for item in urlset if (item.findtext(f"{{{namespace}}}loc") or "").startswith(prefix)]
    for item in existing:
        urlset.remove(item)
    for url in urls:
        ET.SubElement(ET.SubElement(urlset, f"{{{namespace}}}url"), f"{{{namespace}}}loc").text = url
    ET.indent(urlset, space="  ")
    xml = ET.tostring(urlset, encoding="unicode", xml_declaration=False)
    seo.SITEMAP.write_text('<?xml version="1.0" encoding="UTF-8"?>\n' + xml + "\n", encoding="utf-8", newline="\n")


def _published(path: str) -> bool:
    return (ROOT / path.strip("/") / "index.html").is_file()


def published_groups() -> list[dict]:
    """The generator's destination groups whose landing page is committed."""
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)
    return [group for group in seo.destination_groups(candidates) if _published(str(group["path"]))]


def ranking_inputs(groups: list[dict]) -> tuple[list[dict], dict[str, dict]]:
    """Without a full SEO build, link only to destination and site pages that are already published."""
    groups = [{**group, "sites": [site for site in group["sites"] if _published(f'dive-sites/{site["slug"]}')]}
              for group in groups]
    photos = seo.load_destination_photos(groups, strict=False)
    return [group for group in groups if str(group["path"]) in photos], photos


def main() -> None:
    groups, photos = ranking_inputs(published_groups())
    urls = build_pages(groups, photos)
    replace_sitemap_urls(urls)
    print(json.dumps({"pages": len(urls)}))


if __name__ == "__main__":
    main()
