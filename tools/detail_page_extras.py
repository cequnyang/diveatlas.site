#!/usr/bin/env python3
"""Build-time content for static dive-site pages.

The generated pages in ``dive-sites/`` are tracked; these additions are made
only in the Pages artifact, like the other build-time extras:

* ``MonthlyRatings`` writes a crawlable "DiveAtlas Rating by month" section:
  the twelve monthly ratings behind the page's rating card, as text. (The
  separate client-side "When to dive" chart plots raw conditions.) The ratings come from
  ``datasets/dive-site-monthly-ratings.json.gz``, which
  ``tools/build_site_monthly_ratings.js`` precomputes with the same sampling
  code as the rating card (the outlook grids themselves live in R2).
* ``SiteSpecies`` adds "Marine life recorded nearby": the species GBIF.org has
  sighting days for within a few km of the site, from ``datasets/site-species.json``
  and the names and photos in ``datasets/site-species/index.json``
  (``tools/build_site_species.py``, which needs the git-ignored GBIF cache; the
  committed dataset does not).
* ``NearbyFallback`` fills the "Nearby" recommendations of pages whose site has
  no recorded region, or is alone in it. The generator groups nearby sites by
  recorded region only, so those pages said "No nearby sites" even when other
  published sites are a few kilometres away.
"""

from __future__ import annotations

import gzip
import html
import json
import math
import re
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MONTHLY_RATINGS = Path("datasets/dive-site-monthly-ratings.json.gz")
MONTHLY_RATINGS_SCHEMA = "dive-site-monthly-ratings-v1"
SEASON_STYLESHEET = "/assets/site-season.css?v=4"
SEASON_MARKER = 'class="detail-section season-section"'
MONTHS = ("January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December")
# Months within this many points of the peak count as "best".
BEST_MONTH_MARGIN = 2
NEARBY_RADIUS_KM = 50
NEARBY_LIMIT = 3

# The build adds id="detailPage" to <main> before these steps run.
SITE_ID_RE = re.compile(r'<main\s[^>]*?class="detail-page[^"]*"[^>]*?data-site-id="([^"]+)"')
IDENTITY_MEMBERS_RE = re.compile(r'data-identity-members="([^"]*)"')
RATING_COORDS_RE = re.compile(
    r'class="site-photo-gallery-rating" data-rating-lat="(-?\d+(?:\.\d+)?)" data-rating-lng="(-?\d+(?:\.\d+)?)"')
CANDIDATES_SRC_RE = re.compile(r'data-recommendation-rating-candidates-src="/dive-sites/(recommendation-candidates-[0-9a-f]{12}\.json)"')
EMPTY_NEARBY = (
    '<section class="site-recommendations__group" data-recommendation-group="nearby">'
    '<ul><li class="site-recommendations__empty">No nearby sites are available in this published set.</li></ul></section>'
)


def _text(value: object) -> str:
    return html.escape(str(value), quote=True)


def _site_id(markup: str) -> str | None:
    match = SITE_ID_RE.search(markup)
    return match.group(1).strip().lower() if match else None


# The words the page's rating card shows for each band (js/dive-site-rating-card.js).
CARD_LABELS = {"Challenging": "Not ideal", "Fair": "Okay", "Good": "Good", "Excellent": "Great"}


def card_label(score: int, thresholds: dict[str, int]) -> str:
    return CARD_LABELS[rating_label(score, thresholds)]


def rating_label(score: int, thresholds: dict[str, int]) -> str:
    if score >= thresholds["excellent"]:
        return "Excellent"
    if score >= thresholds["good"]:
        return "Good"
    if score >= thresholds["fair"]:
        return "Fair"
    return "Challenging"


def month_ranges(months: list[int]) -> str:
    """Name 1-based months as ranges, wrapping December into January."""
    chosen = sorted(set(months))
    if not chosen:
        return ""
    if len(chosen) == 12:
        return "all year"
    runs: list[list[int]] = []
    for month in chosen:
        if runs and month == runs[-1][-1] + 1:
            runs[-1].append(month)
        else:
            runs.append([month])
    if len(runs) > 1 and runs[0][0] == 1 and runs[-1][-1] == 12:
        runs[0] = runs.pop() + runs[0]
    names = [MONTHS[run[0] - 1] if len(run) == 1 else f"{MONTHS[run[0] - 1]}–{MONTHS[run[-1] - 1]}" for run in runs]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def season_summary(scores: list[int | None], thresholds: dict[str, int]) -> str:
    rated = [(month, score) for month, score in enumerate(scores, start=1) if score is not None]
    peak = max(score for _, score in rated)
    low = min(score for _, score in rated)
    if peak - low <= BEST_MONTH_MARGIN:
        return (f"By DiveAtlas Rating, conditions here rate about the same all year: {low}–{peak}/100 "
                f"({card_label(peak, thresholds)}).")
    best = [month for month, score in rated if score >= peak - BEST_MONTH_MARGIN]
    worst = [month for month, score in rated if score == low]
    return (f"By DiveAtlas Rating, the best months to dive here are <strong>{month_ranges(best)}</strong> "
            f"(up to {peak}/100, {card_label(peak, thresholds)}). "
            f"Lowest rated: {month_ranges(worst)} ({low}/100, {card_label(low, thresholds)}).")


def season_facts(scores: list[int | None], thresholds: dict[str, int]) -> str:
    """The summary's facts as attributes, so the site-i18n Worker can word it in other languages."""
    rated = [(month, score) for month, score in enumerate(scores, start=1) if score is not None]
    peak = max(score for _, score in rated)
    low = min(score for _, score in rated)
    best = [month for month, score in rated if score >= peak - BEST_MONTH_MARGIN]
    worst = [month for month, score in rated if score == low]
    facts = {
        "peak": peak, "low": low,
        "peak-label": rating_label(peak, thresholds).lower(), "low-label": rating_label(low, thresholds).lower(),
        "best": ",".join(map(str, best)), "worst": ",".join(map(str, worst)),
        "flat": int(peak - low <= BEST_MONTH_MARGIN),
    }
    return " ".join(f'data-season-{key}="{value}"' for key, value in facts.items())


def season_section(scores: list[int | None], thresholds: dict[str, int]) -> str:
    cells = []
    for month, score in enumerate(scores, start=1):
        name = MONTHS[month - 1]
        if score is None:
            cells.append(f'<li class="season-month season-month--none"><span class="season-month__name">'
                         f'<abbr title="{name}">{name[:3]}</abbr></span><span class="season-month__score">–</span>'
                         '<span class="season-month__label">No rating</span></li>')
            continue
        band = rating_label(score, thresholds)
        # A bar chart: each month's bar rises to its score, coloured by band.
        cells.append(
            f'<li class="season-month season-month--{band.lower()}" style="--season-score:{score}">'
            f'<span class="season-month__name"><abbr title="{name}">{name[:3]}</abbr></span>'
            f'<span class="season-month__score">{score}</span>'
            f'<span class="season-month__label">{CARD_LABELS[band]}</span></li>'
        )
    return (
        f'<section {SEASON_MARKER} aria-labelledby="season-heading" {season_facts(scores, thresholds)}>'
        '<details class="site-disclosure season-disclosure">'
        '<summary><h2 id="season-heading">DiveAtlas Rating by month</h2></summary>'
        f'<p class="season-summary">{season_summary(scores, thresholds)}</p>'
        f'<ol class="season-months" aria-label="DiveAtlas rating by month, out of 100">{"".join(cells)}</ol>'
        '</details>'
        '<div class="season-source" data-info="About these scores" data-info-after=".season-disclosure" data-info-beside="summary">'
        '<p class="season-note">Scores out of 100 for a typical month, modelled from water clarity, current, waves and '
        'water temperature, plus reef habitat, fish and heat-stress records. A planning guide, not a forecast: '
        'check local conditions before you dive.</p>'
        '</div></section>'
    )


def _insert_stylesheet(markup: str) -> str:
    if SEASON_STYLESHEET.split("?")[0] in markup:
        return markup
    head_end = markup.find("</head>")
    if head_end < 0:
        return markup
    return markup[:head_end] + f'  <link rel="stylesheet" href="{SEASON_STYLESHEET}">\n' + markup[head_end:]


class MonthlyRatings:
    """Each rated site's twelve scores: the "Rating by month" section and the data the rating card reads.

    `scores` is the file tools/precompute_site_scores.js wrote for this build; without it the committed
    ratings (datasets/dive-site-monthly-ratings.json.gz) are used.
    """

    def __init__(self, root: Path = ROOT, scores: Path | None = None, inputs_version: str | None = None) -> None:
        path = scores or root / MONTHLY_RATINGS
        self.sites: dict[str, list] = {}
        self.thresholds: dict[str, int] = {}
        self.data_version = ""
        self.scoring_version = ""
        # What the scores were computed by: from this build's own run, else from the committed shards that carry them.
        self.inputs_version = inputs_version or ""
        if inputs_version is None:
            committed = root / "datasets" / "site-months" / "00.json"
            if committed.is_file():
                self.inputs_version = str(json.loads(committed.read_text(encoding="utf-8")).get("inputsVersion", ""))
        if path.is_file():
            raw = path.read_bytes()
            payload = json.loads((raw if scores else gzip.decompress(raw)).decode("utf-8"))
            if payload.get("schema") != ("site-scores-v1" if scores else MONTHLY_RATINGS_SCHEMA):
                raise ValueError(f"{path.name} has an unknown schema.")
            self.sites = payload["sites"]
            self.thresholds = {key: int(value) for key, value in payload["thresholds"].items()}
            self.data_version = str(payload.get("outlookDataVersion", ""))
            self.scoring_version = str(payload.get("scoringVersion", ""))
        self.installed = 0

    def card_data(self, markup: str, entry: list) -> str:
        """Put the twelve scores, and the data they come from, on the page's rating card.

        js/site-score-precomputed.js shows the current month's score from these once the data version
        matches the outlook manifest's; the build writes them only for the coordinates the card carries.
        """
        if not (self.data_version and self.scoring_version and self.inputs_version and self.thresholds) \
                or " data-rating-months=" in markup:
            return markup
        scores = ",".join("" if value is None else str(int(value)) for value in entry[2:14])
        bands = ",".join(str(self.thresholds[key]) for key in ("excellent", "good", "fair"))
        return RATING_COORDS_RE.sub(lambda match: (
            f'{match[0]} data-rating-months="{scores}" data-rating-data-version="{_text(self.data_version)}"'
            f' data-rating-scoring-version="{_text(self.scoring_version)}" data-rating-inputs-version="{_text(self.inputs_version)}"'
            f' data-rating-thresholds="{bands}"'), markup, count=1)

    def install(self, markup: str) -> str:
        if not self.sites or SEASON_MARKER in markup:
            return markup
        site_id = _site_id(markup)
        coords = RATING_COORDS_RE.search(markup)
        entry = self.sites.get(site_id) if site_id else None
        if not entry or not coords:
            return markup
        # A moved site keeps its old ratings out rather than showing stale ones.
        if abs(float(coords.group(1)) - entry[0]) > 1e-6 or abs(float(coords.group(2)) - entry[1]) > 1e-6:
            return markup
        markup = self.card_data(markup, entry)
        if all(value is None for value in entry[2:14]):
            return markup  # no score in any month: no section, but the card knows it
        section = season_section(list(entry[2:14]), self.thresholds)
        # Straight after the facts: SiteSpecies then puts marine life between the
        # two, and js/dive-conditions-chart.js puts "When to dive" above this.
        above = FACTS_SECTION.search(markup)
        if above:
            self.installed += 1
            return _insert_stylesheet(markup[:above.end()] + "\n  " + section + markup[above.end():])
        for anchor in ('<section class="detail-section source-section"', '<aside class="data-note"', "</main>"):
            position = markup.find(anchor)
            if position >= 0:
                self.installed += 1
                return _insert_stylesheet(markup[:position] + section + "\n  " + markup[position:])
        return markup


def _distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    lon_delta = (lon2 - lon1 + 540) % 360 - 180
    x = math.radians(lon_delta) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6371.0 * math.hypot(x, y)


class NearbyFallback:
    """Nearest published sites, for pages whose region-based "Nearby" list is empty."""

    CELL = 0.5  # degrees; 50 km fits in a 3x3 block below about 60° latitude, wider above.

    def __init__(self, root: Path = ROOT) -> None:
        self.root = root
        self._indexes: dict[str, tuple[list[dict], dict[tuple[int, int], list[int]]] | None] = {}
        self.installed = 0

    def _index(self, filename: str):
        if filename not in self._indexes:
            path = self.root / "dive-sites" / filename
            if not path.is_file():
                self._indexes[filename] = None
            else:
                candidates = [
                    candidate for candidate in json.loads(path.read_text(encoding="utf-8"))
                    if candidate.get("canonical_id", candidate["site_id"]) == candidate["site_id"]
                ]
                cells: dict[tuple[int, int], list[int]] = defaultdict(list)
                for index, candidate in enumerate(candidates):
                    cells[self._cell(candidate["lat"], candidate["lon"])].append(index)
                self._indexes[filename] = (candidates, cells)
        return self._indexes[filename]

    def _cell(self, lat: float, lon: float) -> tuple[int, int]:
        columns = int(round(360 / self.CELL))
        return math.floor(lat / self.CELL), math.floor((lon + 180) / self.CELL) % columns

    def nearest(self, filename: str, lat: float, lon: float, exclude: set[str]) -> list[dict]:
        index = self._index(filename)
        if not index:
            return []
        candidates, cells = index
        row, column = self._cell(lat, lon)
        rows = int(math.ceil(NEARBY_RADIUS_KM / 111 / self.CELL))
        cos_lat = max(math.cos(math.radians(min(abs(lat) + rows * self.CELL, 89.0))), 0.01)
        columns = min(int(math.ceil(NEARBY_RADIUS_KM / (111 * cos_lat) / self.CELL)), int(180 / self.CELL))
        total_columns = int(round(360 / self.CELL))
        found = []
        for row_offset in range(-rows, rows + 1):
            for column_offset in range(-columns, columns + 1):
                for item in cells.get((row + row_offset, (column + column_offset) % total_columns), ()):
                    candidate = candidates[item]
                    if candidate["site_id"] in exclude:
                        continue
                    distance = _distance_km(lat, lon, candidate["lat"], candidate["lon"])
                    if distance <= NEARBY_RADIUS_KM:
                        found.append((distance, str(candidate["name"]).casefold(), candidate["site_id"], candidate))
        found.sort(key=lambda value: value[:3])
        return [value[3] for value in found[:NEARBY_LIMIT]]

    def install(self, markup: str) -> str:
        if EMPTY_NEARBY not in markup:
            return markup
        site_id = _site_id(markup)
        coords = RATING_COORDS_RE.search(markup)
        source = CANDIDATES_SRC_RE.search(markup)
        if not site_id or not coords or not source:
            return markup
        exclude = {site_id}
        members = IDENTITY_MEMBERS_RE.search(markup)
        if members:
            exclude.update(member.strip().lower() for member in members.group(1).split(",") if member.strip())
        nearby = self.nearest(source.group(1), float(coords.group(1)), float(coords.group(2)), exclude)
        if not nearby:
            return markup
        cards = "".join(f"<li>{card_link(candidate)}</li>" for candidate in nearby)
        self.installed += 1
        return markup.replace(
            EMPTY_NEARBY,
            f'<section class="site-recommendations__group" data-recommendation-group="nearby"><ul>{cards}</ul></section>',
            1,
        )


def card_link(candidate: dict) -> str:
    """Render a candidate with the generator's own recommendation card markup."""
    try:
        from .generate_seo_pages import recommendation_card_link
    except ImportError:
        from generate_seo_pages import recommendation_card_link
    photo = {"src": candidate["photo"], "credit": candidate.get("photo_credit", "")} if candidate.get("photo") else None
    return recommendation_card_link({
        **candidate,
        "photo": photo,
        "categories": {"features": "|".join(candidate.get("features") or [])},
        "characteristics": "",
    })


SITE_SPECIES = Path("datasets/site-species.json")
SITE_SPECIES_SCHEMA = "site-species-v1"
SITE_SPECIES_INDEX = Path("datasets/site-species/index.json")
SITE_SPECIES_STYLESHEET = "/assets/site-species.css?v=6"
SITE_SPECIES_MARKER = 'class="detail-section site-species"'
FACTS_SECTION = re.compile(r'<section class="detail-section facts-section"[^>]*>.*?</section>', re.S)
# depth, difficulty, features, setting, access; other facts follow, then the map link.
FACT_ORDER = {"Depth": 0, "Level": 1, "Source-reported depths": 0, "Recorded depth": 0, "Recorded depth range": 0,
              "Recorded experience levels": 1, "Difficulty": 1, "Features": 2, "Setting": 3, "Access": 4,
              "Coordinates": 6}
FACT = re.compile(r'<div class="fact(?: [^"]*)?"><dt>([^<]*)</dt>.*?</dd></div>', re.S)
FACT_LIST = re.compile(r'(<section class="detail-section facts-section"[^>]*><dl class="fact-grid">)(.*?)(</dl></section>)', re.S)
SPECIES_SHOWN = 4   # further species go in "More species"
SHORT_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

# js/site-species.js writes the same markup for the live page; tests/unit/site-species.test.js compares them.


def _month_strip(recorded: list[int], busiest: list[int]) -> str:
    """Twelve cells, January first: no records, recorded, or one of the busiest months."""
    label = f"Recorded in: {month_ranges(recorded)}"
    if busiest:
        label += f". Most sightings: {month_ranges(busiest)}"
    cells = "".join(
        f'<span data-state="{"busiest" if month in busiest else "recorded" if month in recorded else "none"}" '
        f'aria-hidden="true"><i></i><b>{name[0]}</b></span>'
        for month, name in enumerate(SHORT_MONTHS, 1))
    return (f'<div class="site-species-months" role="img" aria-label="{_text(label)}" '
            f'data-site-species-months="{",".join(map(str, recorded))}" '
            f'data-site-species-busiest="{",".join(map(str, busiest))}">{cells}</div>')


MONTH_LEGEND = ('<p class="monthly-conditions-legend site-species-legend">' + "".join(
    f'<span class="monthly-conditions-legend-item" data-kind="bar" data-state="{state}"><i aria-hidden="true"></i>'
    f'<span>{label}</span></span>'
    for state, label in (("none", "No records"), ("recorded", "Recorded"), ("busiest", "Most sightings"))) + "</p>")


def _species_item(slug: str, species: dict, days: int, season: list[int] | int | None,
                  months: list[int] | None = None) -> str:
    photo = species.get("photo")
    image = (f'<img src="{_text(photo["src"])}" width="{_text(photo["width"])}" height="{_text(photo["height"])}" '
             'alt="" loading="lazy" decoding="async">') if photo else ""
    strip = _month_strip(months, season or []) if months else ""
    season_line = ""
    if season == 0:
        season_line = '<p class="site-species-item__season" data-site-species-spread>Sighted in most months</p>'
    elif season and months and len(months) == 12:
        season_line = (f'<p class="site-species-item__season" data-site-species-peak="{",".join(map(str, season))}" '
                       f'data-site-species-all-year>Recorded all year, most in {month_ranges(season)}</p>')
    elif season:
        season_line = (f'<p class="site-species-item__season" data-site-species-peak="{",".join(map(str, season))}">'
                       f'Most sightings: {month_ranges(season)}</p>')
    return (f'<li class="site-species-item"><span class="site-species-item__photo">{image}</span>'
            f'<div class="site-species-item__text"><h3><a href="/species/{_text(slug)}/" data-site-species-link="{_text(slug)}">'
            f'{_text(species["name"])}</a></h3>{strip}{season_line}'
            f'<p class="site-species-item__days" data-count="{days}">Sighted on {days:,} days</p></div></li>')


def _photo_credit(photo: dict) -> str:
    licence = photo.get("license", "")
    if licence and photo.get("license_url"):
        licence = f'<a href="{_text(photo["license_url"])}" target="_blank" rel="noopener noreferrer">{_text(licence)}</a>'
    else:
        licence = _text(licence)
    parts = [f'<a href="{_text(photo.get("source_page", ""))}" target="_blank" rel="noopener noreferrer">{_text(photo.get("title", ""))}</a>',
             _text(photo.get("creator", "")), "Wikimedia Commons", licence]
    return f'<li>{" · ".join(part for part in parts if part)}</li>'


def species_section(source: dict, items: list[tuple]) -> str:
    """items: (slug, species, days, season, recorded months) in the order shown; source: the shard index's source."""
    cards = [_species_item(*item) for item in items]
    credits = "".join(_photo_credit(species["photo"]) for _, species, *_ in items if species.get("photo"))
    year, km, fetched = source["year"], source["radius_km"], source["fetched"]
    year_f, month_f, day_f = (int(part) for part in fetched.split("-"))
    label = f"{SHORT_MONTHS[month_f - 1]} {day_f}, {year_f}"
    more = ""
    if len(cards) > SPECIES_SHOWN:
        more = ('<details class="site-disclosure site-species-more"><summary>More species</summary>'
                f'<ul class="site-species-list">{"".join(cards[SPECIES_SHOWN:])}</ul></details>')
    legend = MONTH_LEGEND if any(item[4:] and item[4] for item in items) else ""
    credit_list = f'<ul class="site-species-credits">{credits}</ul>' if credits else ""
    return (
        f'<section {SITE_SPECIES_MARKER} id="site-species" aria-labelledby="site-species-heading" data-i18n-ignore '
        f'data-species-columns="{min(len(cards), SPECIES_SHOWN)}" data-site-species-date="{_text(fetched)}" '
        f'data-site-species-year="{_text(year)}" data-site-species-km="{_text(km)}">'
        '<h2 id="site-species-heading">Marine life recorded nearby</h2>'
        f'<ul class="site-species-list">{"".join(cards[:SPECIES_SHOWN])}</ul>{more}{legend}'
        '<div class="site-species-sources" data-info="About these marine life records">'
        '<p class="site-species-source"><span class="site-species-source__head">'
        f'Logged by people within {_text(km)} km of this site since {_text(year)}, not a promise you will see them on your dive. '
        'Days are days with at least one sighting; busier months partly reflect more divers.</span> '
        '<span class="site-species-source__intro">Records from</span> <a href="https://www.gbif.org/" target="_blank" rel="noopener noreferrer">GBIF.org</a>'
        f'<span class="site-species-source__tail">, downloaded {label}.</span></p>'
        f'{credit_list}</div></section>'
    )


class SiteSpecies:
    """Species recorded near each dive site, limited to species whose page is published."""

    def __init__(self, root: Path = ROOT) -> None:
        self.installed = 0
        path = root / SITE_SPECIES
        self.table: list[list[str]] = []
        self.sites: dict[str, list] = {}
        self.index: dict = {}
        if not path.is_file() or not (root / SITE_SPECIES_INDEX).is_file():
            return
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.get("schema") != SITE_SPECIES_SCHEMA:
            raise ValueError(f"{SITE_SPECIES} has an unknown schema.")
        self.table, self.sites = payload["species"], payload["sites"]
        self.index = json.loads((root / SITE_SPECIES_INDEX).read_text(encoding="utf-8"))
        self.published = {entry[0] for entry in self.table if (root / "species" / entry[0] / "index.html").is_file()}

    def section(self, slug: str) -> str:
        try:
            from .destination_species import season
        except ImportError:
            from destination_species import season
        items = []
        for entry in self.sites.get(slug, ()):
            species_slug = self.table[entry[0]][0]
            species = self.index["species"].get(species_slug)
            if species is None or species_slug not in self.published:
                continue
            busy = months = None
            if len(entry) > 2:
                months = [month for month, count in enumerate(entry[2], 1) if count]
                kind, peaks = season(entry[2])
                busy = [month + 1 for month in peaks] if kind == "peak" else 0 if kind == "spread" else None
            items.append((species_slug, species, entry[1], busy, months))
        return species_section(self.index["source"], items) if items else ""

    def install(self, relative: Path, markup: str) -> str:
        if not self.sites or SITE_SPECIES_MARKER in markup or relative.name != "index.html" or len(relative.parts) != 3:
            return markup
        section = self.section(relative.parts[1])
        facts = FACTS_SECTION.search(markup)
        if not section or not facts:
            return markup
        self.installed += 1
        return _insert_stylesheet_for(SITE_SPECIES_STYLESHEET, markup[:facts.end()] + "\n  " + section + markup[facts.end():])


# Tracked pages are not regenerated by a build; this brings them to what tools/generate_seo_pages.py
# writes now: the labels "Depth" and "Level", capitalised Features, and an intro without the
# sentences the facts repeat (tools/intro_summary.py).
FACT_LABELS = {"Recorded depth": "Depth", "Recorded depth range": "Depth", "Source-reported depths": "Depth",
               "Difficulty": "Level", "Recorded experience levels": "Level"}
SITE_NAME_RE = re.compile(r'<h1 id="site-title" data-seo-site-name>(.*?)</h1>', re.S)
SITE_PLACE_RE = re.compile(r'<title>.*? Dive Site in (.*?) \| DiveAtlas</title>', re.S)
INTRO_RE = re.compile(r'<p class="site-intro-detail"( hidden)?>(.*?)</p>', re.S)
SUMMARY_SPAN_RE = re.compile(r'<span data-seo-summary(?: hidden)?>(.*?)</span>', re.S)
FEATURES_FACT_RE = re.compile(r'(<div class="fact fact-features"><dt>Features</dt><dd>)([^<]*)(</dd></div>)')


def refresh_facts_and_intro(markup: str) -> str:
    """Apply the current fact labels, Features capitalisation and visible intro to a committed page."""
    if 'class="detail-page' not in markup:
        return markup
    for old, new in FACT_LABELS.items():
        markup = markup.replace(f'<div class="fact"><dt>{old}</dt>', f'<div class="fact"><dt>{new}</dt>')

    def features(match: re.Match) -> str:
        parts = [part.strip() for part in match[2].split(" · ")]
        return match[1] + " · ".join(part[:1].upper() + part[1:] for part in parts) + match[3]
    markup = FEATURES_FACT_RE.sub(features, markup, count=1)

    name_match, place_match = SITE_NAME_RE.search(markup), SITE_PLACE_RE.search(markup)
    intro = INTRO_RE.search(markup)
    if not name_match or not intro or intro[1]:
        return markup
    span = SUMMARY_SPAN_RE.search(intro[2])
    if not span:
        return markup
    try:
        from .intro_summary import visible_summary
    except ImportError:
        from intro_summary import visible_summary
    summary = html.unescape(span[1])
    shown = visible_summary(summary, html.unescape(name_match[1]), html.unescape(place_match[1]) if place_match else "")
    if shown == summary:
        return markup
    inner = intro[2]
    if shown:
        inner = inner.replace(span[0], f'<span data-seo-summary>{html.escape(shown, quote=True)}</span>')
        hidden = ""
    else:
        # Kept whole, hidden: tools/page_languages.py looks translations up by the full summary.
        inner = inner.replace(span[0], span[0].replace("<span data-seo-summary>", "<span data-seo-summary hidden>"))
        hidden = "" if "<strong>Also recorded as:" in inner else " hidden"
    return markup[:intro.start()] + f'<p class="site-intro-detail"{hidden}>{inner}</p>' + markup[intro.end():]


def order_facts(markup: str) -> str:
    """Put a committed page's facts in the order the live page uses."""
    def ordered(match: re.Match) -> str:
        facts = list(FACT.finditer(match[2]))
        if "".join(fact[0] for fact in facts) != match[2]:
            return match[0]  # an unfamiliar fact list stays as it is
        facts.sort(key=lambda fact: FACT_ORDER.get(fact[1], 5))
        return match[1] + "".join(fact[0] for fact in facts) + match[3]
    return FACT_LIST.sub(ordered, markup, count=1)


def _insert_stylesheet_for(stylesheet: str, markup: str) -> str:
    if stylesheet.split("?")[0] in markup:
        return markup
    head_end = markup.find("</head>")
    if head_end < 0:
        return markup
    return markup[:head_end] + f'  <link rel="stylesheet" href="{stylesheet}">\n' + markup[head_end:]
