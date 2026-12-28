#!/usr/bin/env python3
"""Language versions of static dive-site pages.

``/<lang>/dive-sites/<slug>/`` is served by the site-i18n Worker
(``workers/site-i18n``): it fetches the English page and applies the same
translations the browser applies today. A full static copy per language would
not fit GitHub Pages' 1 GB site limit, so the build only:

* adds ``<link rel="alternate" hreflang>`` links to each indexable dive-site
  page, for English and each launched language in which the site's summary is
  translated (the Worker serves only the versions a page declares);
* writes ``i18n/v1/`` with ``tools/build_page_translations.js``: the fixed UI
  strings per launched language and, per declared version, the localized name
  and summary, sharded so the Worker reads one small file per request.

The Worker runs on the Workers free plan: 100,000 requests a day for the whole
account (the auth and share-preview Workers included), and every request to a
language URL counts, cached or not. So only ``LAUNCHED_LANGUAGES`` are
published, and only for sites with a translated summary; a page without one
would be little more than the English page with translated labels. To launch
another language, add it here and add its route to
``workers/site-i18n/wrangler.jsonc`` before the build that publishes it.
"""

from __future__ import annotations

import gzip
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
LAUNCHED_LANGUAGES = ("zh", "es", "de", "ja")
HREFLANG = {"zh": "zh-Hans"}
TRANSLATIONS_DIR = Path("i18n/v1")
SUMMARY_TRANSLATIONS = Path("datasets/dive-site-summary-translations")
HREFLANG_MARKER = 'hreflang="x-default"'

SITE_ID_RE = re.compile(r'<main\s[^>]*?class="detail-page[^"]*"[^>]*?data-site-id="([^"]+)"')
CANONICAL_RE = re.compile(r'<link\s+rel="canonical"\s+href="([^"]*)"', re.I)
ROBOTS_NOINDEX_RE = re.compile(r'<meta\s+name="robots"\s+content="[^"]*noindex', re.I)
NAME_RE = re.compile(r"<h1\b[^>]*\bdata-seo-site-name\b[^>]*>(.*?)</h1>", re.S)
SUMMARY_RE = re.compile(r"<span\s+data-seo-summary(?:\s+hidden)?>(.*?)</span>", re.S)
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


def hreflang_links(slug: str, languages: list[str] | tuple[str, ...]) -> str:
    links = [f'<link rel="alternate" hreflang="en" href="{BASE_URL}/dive-sites/{slug}/">']
    links += [f'<link rel="alternate" hreflang="{HREFLANG.get(language, language)}" href="{BASE_URL}{language_path(language, slug)}">'
              for language in languages]
    links.append(f'<link rel="alternate" hreflang="x-default" href="{BASE_URL}/dive-sites/{slug}/">')
    return "".join(f"  {link}\n" for link in links)


def _text(fragment: str) -> str:
    return html.unescape(TAG_RE.sub("", fragment)).strip()


def load_summary_translations(root: Path, languages: tuple[str, ...]) -> dict[str, dict[str, str]]:
    """``{language: {English summary: translation}}``, as the browser and the translation build read them."""
    translations = {}
    for language in languages:
        path = root / SUMMARY_TRANSLATIONS / f"{language}.json.gz"
        if not path.is_file():
            translations[language] = {}
            continue
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            payload = json.load(handle)
        if payload.get("schema") != "dive-site-summary-translations-v1" or payload.get("language") != language:
            raise SystemExit(f"Unexpected summary translation dataset: {path}")
        translations[language] = payload.get("byEnglish") or {}
    return translations


class PageLanguages:
    """Add hreflang links to dive-site pages, then write the Worker's translation shards."""

    def __init__(self, root: Path = ROOT, languages: tuple[str, ...] = LAUNCHED_LANGUAGES,
                 summaries: dict[str, dict[str, str]] | None = None) -> None:
        unknown = set(languages) - set(LANGUAGES)
        if unknown:
            raise SystemExit(f"Unknown page languages: {sorted(unknown)}")
        self.root = root
        self.languages = languages
        self.summaries = summaries if summaries is not None else load_summary_translations(root, languages)
        self.sites: dict[str, dict] = {}

    def versions(self, summary: str) -> list[str]:
        """Launched languages in which this English summary has a translation."""
        if not summary:
            return []
        return [language for language in self.languages
                if isinstance(self.summaries[language].get(summary), str) and self.summaries[language][summary].strip()]

    def install(self, relative: Path, markup: str) -> str:
        if HREFLANG_MARKER in markup:
            return markup
        slug = indexable_slug(relative, markup)
        head_end = markup.find("</head>")
        name = NAME_RE.search(markup)
        summary = SUMMARY_RE.search(markup)
        if not slug or head_end < 0 or not name or not summary:
            return markup
        english = _text(summary.group(1))
        languages = self.versions(english)
        if not languages:
            return markup
        site_id = SITE_ID_RE.search(markup).group(1).strip().lower()
        self.sites[site_id] = {"id": site_id, "name": _text(name.group(1)), "summary": english, "languages": languages}
        return markup[:head_end] + hreflang_links(slug, languages) + markup[head_end:]

    def write(self, output: Path) -> dict:
        node = shutil.which("node")
        if not node:
            raise SystemExit("Node.js is required to build the dive-site page translations")
        with tempfile.TemporaryDirectory() as directory:
            sites_file = Path(directory) / "sites.json"
            sites_file.write_text(json.dumps(list(self.sites.values()), ensure_ascii=False), encoding="utf-8")
            result = subprocess.run(
                [node, str(self.root / "tools" / "build_page_translations.js"), str(sites_file), str(output),
                 ",".join(self.languages)],
                cwd=self.root, capture_output=True, text=True, encoding="utf-8",
            )
        if result.returncode != 0:
            raise SystemExit(f"Dive-site page translations failed:\n{result.stderr}")
        return json.loads(result.stdout.strip().splitlines()[-1])
