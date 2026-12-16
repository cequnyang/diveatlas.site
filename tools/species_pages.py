#!/usr/bin/env python3
"""Generate /species/ pages: where divers record each species, from datasets/species-sightings.json.

The dataset is built locally by tools/build_species_sightings.py from GBIF records.
Run on its own (`python tools/species_pages.py`) to rewrite species/ and its
sitemap.xml entries; generate_seo_pages.py also calls build_pages().
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from urllib.parse import quote

try:
    from . import generate_seo_pages as seo
    from .best_diving_pages import MONTHS, STYLESHEET as BEST_DIVING_STYLESHEET, replace_sitemap_urls
except ImportError:  # run as a script from tools/
    import generate_seo_pages as seo
    from best_diving_pages import MONTHS, STYLESHEET as BEST_DIVING_STYLESHEET, replace_sitemap_urls

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "species"
DATASET = ROOT / "datasets" / "species-sightings.json"
SCHEMA = "species-sightings-v1"
STYLESHEET = "/assets/species.css?v=1"
PREFIX = "/species/"


def load_dataset() -> dict:
    payload = json.loads(DATASET.read_text(encoding="utf-8"))
    if payload.get("schema") != SCHEMA:
        raise ValueError("Unsupported species sightings dataset")
    return payload


def license_label(value: str | None) -> str:
    """GBIF gives licences as URLs or enums (e.g. CC_BY_NC_4_0); show the short name."""
    text = (value or "").lower()
    if "cc0" in text or "publicdomain" in text:
        return "CC0"
    match = re.search(r"by(?:[-_]nc)?", text)
    version = re.search(r"(\d)[._/](\d)", text)
    if not match:
        return "licence unspecified"
    name = "CC BY-NC" if "nc" in match.group() else "CC BY"
    return f"{name} {version.group(1)}.{version.group(2)}" if version else name


def month_chart(months: list[int]) -> str:
    peak = max(months) or 1
    summary = ", ".join(f"{MONTHS[i][:3]} {count}" for i, count in enumerate(months))
    bars = "".join(
        f'<li style="--level:{round(100 * count / peak)}"><span>{MONTHS[i][0]}</span></li>'
        for i, count in enumerate(months))
    return (f'<figure class="species-months"><ol role="img" aria-label="Days with a sighting, by month: {summary}">{bars}</ol>'
            f'<figcaption>Days with a sighting, by month</figcaption></figure>')


def _entry(rank: int, item: dict, group: dict, photo: dict) -> str:
    path = str(group["path"])
    months = (month_chart(item["months"]) if item["show_months"]
              else '<p class="species-months-note">Too few sightings to show months.</p>')
    return f'''<li class="best-diving-entry species-entry">
  <a class="best-diving-entry__image" href="{seo.html_text(path)}" tabindex="-1" aria-hidden="true"><img src="{seo.html_text(photo["src"])}" alt="" loading="lazy" decoding="async"></a>
  <div class="best-diving-entry__body">
    <p class="best-diving-entry__rank">#{rank}</p>
    <h2><a href="{seo.html_text(path)}">{seo.html_text(group["region"])}</a></h2>
    <p class="best-diving-entry__place">{seo.html_text(group["country"])} · sighted on {item["days"]:,} days · {len(group["sites"])} dive sites</p>
    {months}
  </div>
</li>'''


def _attribution(species: dict, source: dict) -> str:
    datasets = "; ".join(
        f'<a href="https://www.gbif.org/dataset/{quote(d["key"])}">{seo.html_text(d["title"])}</a> ({license_label(d["license"])})'
        for d in species["datasets"])
    more = species["dataset_count"] - len(species["datasets"])
    return (f'<p class="season-note">Occurrence records from <a href="https://www.gbif.org/species/{species["gbif_key"]}">GBIF.org</a>'
            f' (downloaded {seo.html_text(species.get("fetched") or source["fetched"])}): observations since {source["filters"]["year"].split(",")[0]}'
            f' within {source["radius_km"]} km of a DiveAtlas dive site, counted as days with at least one sighting. Tracking'
            f' studies of tagged animals are left out. Busier months partly reflect when more divers visit. Largest of {species["dataset_count"]} contributing datasets: {datasets}'
            + (f" and {more} more." if more > 0 else ".") + "</p>")


def _page(title: str, description: str, canonical: str, main: str, item_urls: list[str]) -> str:
    body = f'''{seo.site_header_fallback()}
<main class="region-browser best-diving-page species-page">
{main}
</main>
{seo.site_footer_markup()}'''
    markup = seo.page_shell(title, description, canonical, body, body_class="region-browser-page best-diving species")
    structured = {
        "@context": "https://schema.org", "@type": "ItemList", "name": title.split(" | ")[0],
        "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": url} for i, url in enumerate(item_urls)],
    }
    head = (f'  <link rel="stylesheet" href="{BEST_DIVING_STYLESHEET}">\n'
            f'  <link rel="stylesheet" href="{STYLESHEET}">\n'
            f'  <script type="application/ld+json">{json.dumps(structured, ensure_ascii=False)}</script>\n</head>')
    return markup.replace("</head>", head, 1)


def _other_species(all_species: list[dict], current: str) -> str:
    links = " · ".join(f'<a href="{PREFIX}{s["slug"]}/">{seo.html_text(s["name"])}</a>'
                       for s in all_species if s["slug"] != current)
    return f'<p class="species-others">More marine life: {links}</p>'


def species_page(species: dict, groups: dict[str, dict], photos: dict, source: dict, all_species: list[dict]) -> str:
    listed = [item for item in species["destinations"] if item["path"] in groups]
    entries = "\n".join(_entry(i + 1, item, groups[item["path"]], photos[item["path"]]) for i, item in enumerate(listed))
    leaders = ", ".join(str(groups[item["path"]]["region"]) for item in listed[:3])
    plural = species["plural"]
    description = (f"The dive destinations with the most recorded sightings of {plural} ({species['scientific']})"
                   + (f": {leaders} and more." if leaders else "."))
    main = f'''  <p class="species-breadcrumb"><a href="{PREFIX}">Marine life</a></p>
  <h1>Where to see {seo.html_text(plural)}</h1>
  <p class="lead">{seo.html_text(species["name"])} (<i>{seo.html_text(species["scientific"])}</i>): the dive destinations where divers and researchers have recorded it on the most days. More recorded days mean more sightings, but also more people reporting them.</p>
  <ol class="best-diving-list">
{entries}
  </ol>
  {_attribution(species, source)}
  {_other_species(all_species, species["slug"])}'''
    return _page(f"Where to See {plural.title()}: Top Dive Destinations | DiveAtlas", description,
                 f"{seo.BASE_URL}{PREFIX}{species['slug']}/", main,
                 [f"{seo.BASE_URL}{item['path']}" for item in listed])


def index_page(all_species: list[dict], groups: dict[str, dict], source: dict) -> str:
    cards = []
    for species in all_species:
        listed = [item for item in species["destinations"] if item["path"] in groups]
        leaders = "".join(f'<li>{seo.html_text(groups[item["path"]]["region"])}</li>' for item in listed[:3])
        cards.append(f'<li class="best-diving-month-card species-card"><h2><a href="{PREFIX}{species["slug"]}/">{seo.html_text(species["name"])}</a></h2>'
                     f'<p><i>{seo.html_text(species["scientific"])}</i></p><ol>{leaders}</ol></li>')
    first, last = source.get("fetched_first") or source["fetched"], source["fetched"]
    downloaded = last if first == last else f"{first} to {last}"
    main = f'''  <h1>Where to see marine life</h1>
  <p class="lead">Dive destinations ranked by recorded sightings of sharks, rays, turtles and other species divers travel for.</p>
  <ul class="best-diving-month-grid species-grid">{"".join(cards)}</ul>
  <p class="season-note">Based on occurrence records from GBIF.org (downloaded {seo.html_text(downloaded)}) within {source["radius_km"]} km of DiveAtlas dive sites. Each page lists its sources.</p>'''
    return _page("Where to See Marine Life: Dive Destinations by Species | DiveAtlas",
                 "Find the best dive destinations for whale sharks, manta rays, hammerheads, turtles and more, ranked by recorded sightings.",
                 f"{seo.BASE_URL}{PREFIX}", main, [f"{seo.BASE_URL}{PREFIX}{s['slug']}/" for s in all_species])


def build_pages(groups: list[dict], photos_by_path: dict[str, dict]) -> list[str]:
    """Rewrite species/ from the sightings dataset; return the page URLs for the sitemap."""
    payload = load_dataset()
    by_path = {str(group["path"]): group for group in groups}
    # A species needs at least one destination that this build publishes.
    all_species = [s for s in payload["species"] if any(item["path"] in by_path for item in s["destinations"])]
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    seo.write_page(OUTPUT / "index.html", index_page(all_species, by_path, payload["source"]))
    urls = [f"{seo.BASE_URL}{PREFIX}"]
    for species in all_species:
        seo.write_page(OUTPUT / species["slug"] / "index.html",
                       species_page(species, by_path, photos_by_path, payload["source"], all_species))
        urls.append(f"{seo.BASE_URL}{PREFIX}{species['slug']}/")
    return urls


def main() -> None:
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    fallback_base, fallback_photos = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, fallback_base, fallback_photos)

    def published(path: str) -> bool:
        return (ROOT / path.strip("/") / "index.html").is_file()

    groups = [group for group in seo.destination_groups(candidates) if published(str(group["path"]))]
    for group in groups:
        group["sites"] = [site for site in group["sites"] if published(f'dive-sites/{site["slug"]}')]
    photos = seo.load_destination_photos(groups, strict=False)
    groups = [group for group in groups if str(group["path"]) in photos]
    urls = build_pages(groups, photos)
    replace_sitemap_urls(urls, PREFIX)
    print(json.dumps({"pages": len(urls)}))


if __name__ == "__main__":
    main()
