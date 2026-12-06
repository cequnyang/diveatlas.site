#!/usr/bin/env python3
"""Language versions of static dive-site pages.

``/<lang>/dive-sites/<slug>/`` is served by the site-i18n Worker
(``workers/site-i18n``): it fetches the English page and applies the same
translations the browser applies today. A full static copy per language would
not fit GitHub Pages' 1 GB site limit, so the build only:

* adds ``<link rel="alternate" hreflang>`` for English and every language to
  each indexable dive-site page (the Worker serves only pages that have them);
* writes ``i18n/v1/`` with ``tools/build_page_translations.js``: the fixed UI
  strings per language and, per site, the localized name and summary, sharded
  so the Worker reads one small file per request.
"""

from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BASE_URL = "https://diveatlas.site"
# Same order and codes as js/dive-site-detail-i18n.js. zh-TW is left out: the
# browser shows it the Simplified Chinese text, so it has no page of its own.
LANGUAGES = ("zh", "es", "de", "fr", "ja", "pt", "it", "ru", "ko", "nl", "id", "sv", "no")
HREFLANG = {"zh": "zh-Hans"}
TRANSLATIONS_DIR = Path("i18n/v1")
HREFLANG_MARKER = 'hreflang="x-default"'

SITE_ID_RE = re.compile(r'<main\s[^>]*?class="detail-page[^"]*"[^>]*?data-site-id="([^"]+)"')
CANONICAL_RE = re.compile(r'<link\s+rel="canonical"\s+href="([^"]*)"', re.I)
ROBOTS_NOINDEX_RE = re.compile(r'<meta\s+name="robots"\s+content="[^"]*noindex', re.I)
NAME_RE = re.compile(r"<h1\b[^>]*\bdata-seo-site-name\b[^>]*>(.*?)</h1>", re.S)
SUMMARY_RE = re.compile(r"<span\s+data-seo-summary>(.*?)</span>", re.S)
TAG_RE = re.compile(r"<[^>]+>")
SLUG_RE = re.compile(r"^[a-z0-9-]+$")


def language_path(language: str, slug: str) -> str:
    return f"/{language}/dive-sites/{slug}/"


def _slug(relative: Path) -> str | None:
    parts = relative.as_posix().split("/")
    if len(parts) != 3 or parts[0] != "dive-sites" or parts[2] != "index.html" or not SLUG_RE.match(parts[1]):
        return None
    return parts[1]


def indexable_slug(relative: Path, markup: str) -> str | None:
    """The page's slug when it is an indexed dive-site page that is its own canonical."""
    slug = _slug(relative)
    head = markup.split("</head>", 1)[0]
    canonical = CANONICAL_RE.search(head)
    if not slug or not canonical or ROBOTS_NOINDEX_RE.search(head) or not SITE_ID_RE.search(markup):
        return None
    if html.unescape(canonical.group(1)) != f"{BASE_URL}/dive-sites/{slug}/":
        return None
    return slug


def install_hreflang(relative: Path, markup: str) -> str:
    if HREFLANG_MARKER in markup:
        return markup
    slug = indexable_slug(relative, markup)
    head_end = markup.find("</head>")
    if not slug or head_end < 0:
        return markup
    links = [f'<link rel="alternate" hreflang="en" href="{BASE_URL}/dive-sites/{slug}/">']
    links += [f'<link rel="alternate" hreflang="{HREFLANG.get(language, language)}" href="{BASE_URL}{language_path(language, slug)}">'
              for language in LANGUAGES]
    links.append(f'<link rel="alternate" hreflang="x-default" href="{BASE_URL}/dive-sites/{slug}/">')
    return markup[:head_end] + "".join(f"  {link}\n" for link in links) + markup[head_end:]


def _text(fragment: str) -> str:
    return html.unescape(TAG_RE.sub("", fragment)).strip()


class PageTranslations:
    """Collect English names and summaries, then write the Worker's translation shards."""

    def __init__(self) -> None:
        self.sites: dict[str, dict[str, str]] = {}

    def add_page(self, relative: Path, markup: str) -> None:
        if HREFLANG_MARKER not in markup or not indexable_slug(relative, markup):
            return
        site_id = SITE_ID_RE.search(markup).group(1).strip().lower()
        name = NAME_RE.search(markup)
        summary = SUMMARY_RE.search(markup)
        if not name:
            return
        self.sites[site_id] = {"id": site_id, "name": _text(name.group(1)),
                               "summary": _text(summary.group(1)) if summary else ""}

    def write(self, output: Path, root: Path = ROOT) -> dict:
        node = shutil.which("node")
        if not node:
            raise SystemExit("Node.js is required to build the dive-site page translations")
        with tempfile.TemporaryDirectory() as directory:
            sites_file = Path(directory) / "sites.json"
            sites_file.write_text(json.dumps(list(self.sites.values()), ensure_ascii=False), encoding="utf-8")
            result = subprocess.run(
                [node, str(root / "tools" / "build_page_translations.js"), str(sites_file), str(output)],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
        if result.returncode != 0:
            raise SystemExit(f"Dive-site page translations failed:\n{result.stderr}")
        return json.loads(result.stdout.strip().splitlines()[-1])
