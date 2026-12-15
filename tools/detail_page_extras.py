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
SEASON_STYLESHEET = "/assets/site-season.css?v=2"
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
        '<h2 id="season-heading">DiveAtlas Rating by month</h2>'
        f'<p class="season-summary">{season_summary(scores, thresholds)}</p>'
        f'<ol class="season-months" aria-label="DiveAtlas rating by month, out of 100">{"".join(cells)}</ol>'
        '<p class="season-note">Scores out of 100 for a typical month, modelled from water clarity, current, waves and '
        'water temperature, plus reef habitat, fish and heat-stress records. A planning guide, not a forecast: '
        'check local conditions before you dive.</p>'
        '</section>'
    )


def _insert_stylesheet(markup: str) -> str:
    if SEASON_STYLESHEET.split("?")[0] in markup:
        return markup
    head_end = markup.find("</head>")
    if head_end < 0:
        return markup
    return markup[:head_end] + f'  <link rel="stylesheet" href="{SEASON_STYLESHEET}">\n' + markup[head_end:]


class MonthlyRatings:
    def __init__(self, root: Path = ROOT) -> None:
        path = root / MONTHLY_RATINGS
        self.sites: dict[str, list] = {}
        self.thresholds: dict[str, int] = {}
        self.data_version = ""
        if path.is_file():
            payload = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
            if payload.get("schema") != MONTHLY_RATINGS_SCHEMA:
                raise ValueError(f"{MONTHLY_RATINGS} has an unknown schema.")
            self.sites = payload["sites"]
            self.thresholds = {key: int(value) for key, value in payload["thresholds"].items()}
            self.data_version = str(payload.get("outlookDataVersion", ""))
        self.installed = 0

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
        section = season_section(list(entry[2:14]), self.thresholds)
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
