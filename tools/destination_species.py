#!/usr/bin/env python3
""""Marine life recorded here" on destination landing pages.

Each destination that appears in datasets/species-sightings.json (see
tools/build_species_sightings.py) lists those species, their days with a
sighting and a month chart, and links to the species pages in /species/.

The section is installed into the landing page markup rather than written by
the destination generator alone, so the build (tools/prepare_pages.py) keeps
committed destination pages in step with the current sightings dataset. Run on
its own (`python tools/destination_species.py`) to refresh the committed
destination pages in place; tools/generate_seo_pages.py installs it into newly
generated pages.
"""
from __future__ import annotations

import json
import re
from datetime import date
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATASET = Path("datasets") / "species-sightings.json"
SCHEMA = "species-sightings-v1"
BASE_URL = "https://diveatlas.site"
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
# A month counts as busy when it has at least this share of the busiest month's days.
PEAK_SHARE = 0.75
# Busy months are named only when they hold clearly more than their share of the
# year's days (this factor times months/12) and are fewer than SPREAD_MONTHS.
CONCENTRATION = 1.75
SPREAD_MONTHS = 8
# Otherwise a species with sightings in this many months is "sighted in most months".
MOST_MONTHS = 10
START = "<!-- destination-species -->"
END = "<!-- /destination-species -->"
BLOCK = re.compile(re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)
LANDING = 'class="detail-page destination-overview"'
CANONICAL = re.compile(r'<link rel="canonical" href="' + re.escape(BASE_URL) + r'(/regions/[^"]*)">')


def peak_months(months: list[int]) -> list[int]:
    top = max(months)
    return [index for index, count in enumerate(months) if top and count >= PEAK_SHARE * top]


def season(months: list[int]) -> tuple[str, list[int]]:
    """"peak" with the busy months, "spread" when seen in most months, or "" when neither is clear."""
    peaks, total = peak_months(months), sum(months)
    if peaks and len(peaks) < SPREAD_MONTHS and sum(months[m] for m in peaks) >= CONCENTRATION * total * len(peaks) / 12:
        return "peak", peaks
    if sum(1 for count in months if count) >= MOST_MONTHS:
        return "spread", []
    return "", []


def month_ranges(months: list[int]) -> str:
    """Name consecutive months as ranges, wrapping round the year: [11, 0, 1, 4] -> "May, Dec–Feb"."""
    chosen = set(months)
    if not chosen:
        return ""
    if len(chosen) == 12:
        return f"{MONTHS[0]}–{MONTHS[11]}"
    parts = []
    for month in range(12):
        if month not in chosen or (month - 1) % 12 in chosen:
            continue
        end = month
        while (end + 1) % 12 in chosen:
            end = (end + 1) % 12
        parts.append(MONTHS[month] if end == month else f"{MONTHS[month]}–{MONTHS[end]}")
    return ", ".join(parts)


def _attribute(value: object) -> str:
    return escape(str(value), quote=True)


def _species_item(species: dict, entry: dict) -> str:
    months = entry["months"]
    name = f'<a href="/species/{_attribute(species["slug"])}/">{escape(species["name"])}</a>'
    days = (f'<p class="destination-species-item__days" data-destination-text="speciesDays" data-count="{entry["days"]}">'
            f'Sighted on {entry["days"]:,} days</p>')
    if not entry["show_months"]:
        season_line = ('<p class="destination-species-item__season" data-destination-text="speciesFewMonths">'
                       'Too few sightings to show months</p>')
        chart = ""
    else:
        kind, peaks = season(months)
        if kind == "peak":
            season_line = (f'<p class="destination-species-item__season" data-destination-text="speciesPeak"'
                           f' data-months="{",".join(map(str, peaks))}">Most sightings: {month_ranges(peaks)}</p>')
        elif kind == "spread":
            season_line = ('<p class="destination-species-item__season" data-destination-text="speciesSpread">'
                           'Sighted in most months</p>')
        else:
            season_line = ""
        top = max(months) or 1
        summary = ", ".join(f"{MONTHS[index]} {count}" for index, count in enumerate(months))
        bars = "".join(
            f'<li style="--level:{round(100 * count / top)}"{" data-peak" if index in peaks else ""}>'
            f'<span>{MONTHS[index][0]}</span></li>'
            for index, count in enumerate(months))
        chart = (f'<ol class="destination-species-months" role="img" data-counts="{",".join(map(str, months))}"'
                 f' aria-label="Days with a sighting, by month: {summary}">{bars}</ol>')
    return (f'<li class="destination-species-item"><h3 class="destination-species-item__name">{name}</h3>'
            f'<p class="destination-species-item__scientific"><i>{escape(species["scientific"])}</i></p>'
            f'{days}{season_line}{chart}</li>')


class DestinationSpecies:
    """Species recorded at each destination, limited to species whose page is published."""

    def __init__(self, root: Path = ROOT):
        self.root = Path(root)
        self.installed = 0
        payload = json.loads((self.root / DATASET).read_text(encoding="utf-8"))
        if payload.get("schema") != SCHEMA:
            raise ValueError("Unsupported species sightings dataset")
        self.source = payload["source"]
        self.by_path: dict[str, list[tuple[dict, dict]]] = {}
        for species in payload["species"]:
            if not (self.root / "species" / species["slug"] / "index.html").is_file():
                continue
            for entry in species["destinations"]:
                self.by_path.setdefault(entry["path"], []).append((species, entry))
        for entries in self.by_path.values():
            entries.sort(key=lambda pair: (-pair[1]["days"], pair[0]["name"]))

    def section(self, path: str) -> str:
        entries = self.by_path.get(path)
        if not entries:
            return ""
        items = "".join(_species_item(species, entry) for species, entry in entries)
        source = self.source
        year = str(source["filters"]["year"]).split(",")[0]
        fetched = date.fromisoformat(source["fetched"])
        fetched_label = f"{MONTHS[fetched.month - 1]} {fetched.day}, {fetched.year}"
        return f'''{START}
  <section class="detail-section destination-section destination-species" id="destination-species" aria-labelledby="destination-species-title">
    <div class="destination-section-heading"><h2 id="destination-species-title" data-destination-text="speciesTitle">Marine life recorded here</h2><a class="destination-explore-more" href="/species/" data-destination-text="speciesAll">All marine life</a></div>
    <ul class="destination-species-list">{items}</ul>
    <p class="destination-source"><span data-destination-text="speciesSourceIntro">Occurrence records from</span> <a href="https://www.gbif.org/">GBIF.org</a><span data-destination-text="speciesSourceNotes" data-date="{_attribute(source["fetched"])}" data-year="{_attribute(year)}" data-km="{_attribute(source["radius_km"])}">, downloaded {fetched_label}: days with at least one sighting since {escape(year)} within {escape(str(source["radius_km"]))} km of this destination’s dive sites. Busier months partly reflect when more divers visit. Only species with a DiveAtlas guide are shown; each guide lists its sources and licences.</span></p>
  </section>
{END}
'''

    def install(self, markup: str) -> str:
        """Add, refresh or remove the section on a destination landing page; leave other pages alone."""
        if LANDING not in markup:
            return markup
        canonical = CANONICAL.search(markup)
        if not canonical:
            return markup
        section = self.section(canonical.group(1))
        cleaned = BLOCK.sub("", markup)
        if section:
            # The landing page's own <main> holds the overview sections; the section goes last.
            main = re.search(r'<main class="detail-page destination-overview".*?(</main>)', cleaned, re.S)
            if not main:
                return markup
            cleaned = cleaned[:main.start(1)] + section + cleaned[main.start(1):]
            self.installed += 1
        return cleaned


def main() -> None:
    installer = DestinationSpecies()
    changed = 0
    for page in sorted((ROOT / "regions").rglob("index.html")):
        markup = page.read_text(encoding="utf-8")
        updated = installer.install(markup)
        if updated != markup:
            page.write_text(updated, encoding="utf-8", newline="\n")
            changed += 1
    print(json.dumps({"destination_pages_with_species": installer.installed, "pages_changed": changed}))


if __name__ == "__main__":
    main()
