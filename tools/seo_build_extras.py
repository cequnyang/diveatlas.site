#!/usr/bin/env python3
"""Build-time SEO extras for the deployable Pages artifact.

* ``install_social_meta`` adds Open Graph / Twitter card tags to any page that
  has a title, so a URL copied from the address bar still unfurls as a card.
* ``StaticSiteIndex`` records which dive-site UUIDs have an indexed static page
  and writes ``dive-sites/share-index/<xx>.json`` shards. The share-preview
  Worker reads one shard to send detail-share visitors to that static page.
* ``write_sitemaps`` turns the generator's flat ``sitemap.xml`` into a sitemap
  index with per-section child sitemaps. ``<lastmod>`` is emitted only when
  ``datasets/sitemap-lastmod.json`` holds a date recorded for the page's
  current content hash, so freshness is never invented.

Run ``python tools/seo_build_extras.py update-lastmod`` after regenerating or
editing public pages to record content changes (``npm run sitemap:lastmod``).
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
BASE_URL = "https://diveatlas.site"
SITEMAP_SOURCE = Path("sitemap.xml")
LASTMOD_STATE = Path("datasets/sitemap-lastmod.json")
LASTMOD_SCHEMA = "sitemap-lastmod-v1"
SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
SITEMAP_CHUNK = 10_000
SHARE_INDEX_DIR = Path("dive-sites/share-index")

# Served by the share-preview Worker from R2 (the same credited fallback card that
# map and dive-site shares use); assets/share-preview/ is not part of the repository.
DEFAULT_SOCIAL_IMAGE = {
    "url": "https://share.diveatlas.site/image/share-preview/v1/fallbacks/general-coral.jpg",
    "width": 1200,
    "height": 630,
    "type": "image/jpeg",
    "alt": "Coral reef underwater (illustrative photo)",
}

UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
STATIC_SITE_PATH_RE = re.compile(r"^/dive-sites/[a-z0-9-]+/$")
TITLE_RE = re.compile(r"<title>(.*?)</title>", re.S | re.I)
DESCRIPTION_RE = re.compile(r'<meta\s+name="description"\s+content="([^"]*)"', re.I)
CANONICAL_RE = re.compile(r'<link\s+rel="canonical"\s+href="([^"]*)"', re.I)
SITE_ID_RE = re.compile(r'data-site-id="([^"]+)"')
IDENTITY_MEMBERS_RE = re.compile(r'data-identity-members="([^"]*)"')
# Cache-busting query strings and the release label change on every deploy
# without changing what a page says; they must not move <lastmod>.
VERSION_QUERY_RE = re.compile(r"([?&])v=[^\"'&\s>]*")
MENU_VERSION_RE = re.compile(r'<div class="top-menu-version"[^>]*>[^<]*</div>')
BUILD_COMMENT_RE = re.compile(r"<!--\s*Build:[^>]*-->")
# Every site page links the recommendations file by a content hash, so any
# change to that file renames it on all pages at once.
RECOMMENDATION_FILE_RE = re.compile(r"recommendation-candidates-[0-9a-f]+\.json")
WHITESPACE_RE = re.compile(r"\s+")


def _attr(value: object) -> str:
    return html.escape(str(value), quote=True)


def install_social_meta(markup: str) -> str:
    """Return markup with Open Graph and Twitter card tags, if it has none."""
    if 'property="og:title"' in markup or 'property="og:' in markup.split("</head>", 1)[0]:
        return markup
    head_end = markup.find("</head>")
    if head_end < 0:
        return markup
    head = markup[:head_end]
    title_match = TITLE_RE.search(head)
    title = WHITESPACE_RE.sub(" ", html.unescape(title_match.group(1))).strip() if title_match else ""
    if not title:
        return markup
    description_match = DESCRIPTION_RE.search(head)
    description = html.unescape(description_match.group(1)).strip() if description_match else ""
    canonical_match = CANONICAL_RE.search(head)
    canonical = html.unescape(canonical_match.group(1)).strip() if canonical_match else ""
    image = DEFAULT_SOCIAL_IMAGE
    image_url = image["url"]

    tags = [
        '<meta property="og:type" content="website">',
        '<meta property="og:site_name" content="DiveAtlas">',
        f'<meta property="og:title" content="{_attr(title)}">',
    ]
    if description:
        tags.append(f'<meta property="og:description" content="{_attr(description)}">')
    if canonical.startswith(f"{BASE_URL}/"):
        tags.append(f'<meta property="og:url" content="{_attr(canonical)}">')
    tags += [
        f'<meta property="og:image" content="{_attr(image_url)}">',
        f'<meta property="og:image:type" content="{image["type"]}">',
        f'<meta property="og:image:width" content="{image["width"]}">',
        f'<meta property="og:image:height" content="{image["height"]}">',
        f'<meta property="og:image:alt" content="{_attr(image["alt"])}">',
        '<meta property="og:locale" content="en_US">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{_attr(title)}">',
    ]
    if description:
        tags.append(f'<meta name="twitter:description" content="{_attr(description)}">')
    tags += [
        f'<meta name="twitter:image" content="{_attr(image_url)}">',
        f'<meta name="twitter:image:alt" content="{_attr(image["alt"])}">',
    ]
    block = "  <!-- Social cards: tools/seo_build_extras.py -->\n" + "".join(f"  {tag}\n" for tag in tags)
    return markup[:head_end] + block + markup[head_end:]


ANALYTICS_SCRIPT = "/js/analytics.js?v=1"
# Calls made before the deferred script loads are queued, then replayed by it.
ANALYTICS_SNIPPET = (
    "  <script>window.DiveAtlasAnalytics=window.DiveAtlasAnalytics||{q:[],"
    "track(n,p){this.q.push([n,p])},trackDebounced(){}};</script>\n"
    f'  <script src="{ANALYTICS_SCRIPT}" defer></script>\n'
)


def install_analytics(markup: str) -> str:
    """Load the privacy-preserving product-event helper on every full page."""
    if "/js/analytics.js" in markup:
        return markup
    head_end = markup.find("</head>")
    if head_end < 0:
        return markup
    return markup[:head_end] + ANALYTICS_SNIPPET + markup[head_end:]


class StaticSiteIndex:
    """Collect UUID -> indexed static page path from generated detail pages."""

    def __init__(self) -> None:
        self.primary: dict[str, str] = {}
        self.members: dict[str, str] = {}

    def add_page(self, relative: Path, markup: str) -> None:
        parts = relative.as_posix().split("/")
        if len(parts) != 3 or parts[0] != "dive-sites" or parts[2] != "index.html" or parts[1] == "page":
            return
        site_match = SITE_ID_RE.search(markup)
        canonical_match = CANONICAL_RE.search(markup[:markup.find("</head>")] if "</head>" in markup else markup)
        if not site_match or not canonical_match:
            return
        canonical = urlsplit(html.unescape(canonical_match.group(1)))
        if f"{canonical.scheme}://{canonical.netloc}" != BASE_URL:
            return
        path = unquote(canonical.path)
        # Alias pages whose canonical is the browser-rendered detail page are skipped.
        if not STATIC_SITE_PATH_RE.match(path):
            return
        site_id = site_match.group(1).strip().lower()
        if UUID_RE.match(site_id):
            self.primary[site_id] = path
        members_match = IDENTITY_MEMBERS_RE.search(markup)
        if members_match:
            for member in members_match.group(1).split(","):
                member = member.strip().lower()
                if UUID_RE.match(member):
                    self.members.setdefault(member, path)

    def entries(self) -> dict[str, str]:
        merged = dict(self.members)
        merged.update(self.primary)
        return merged

    def write(self, output: Path) -> int:
        shards: dict[str, dict[str, str]] = {f"{index:02x}": {} for index in range(256)}
        for site_id, path in sorted(self.entries().items()):
            shards[site_id[:2]][site_id] = path
        directory = output / SHARE_INDEX_DIR
        directory.mkdir(parents=True, exist_ok=True)
        for prefix, entries in shards.items():
            (directory / f"{prefix}.json").write_text(
                json.dumps(entries, separators=(",", ":"), sort_keys=True) + "\n",
                encoding="utf-8", newline="\n",
            )
        return sum(len(entries) for entries in shards.values())


def sitemap_urls(root: Path = ROOT) -> list[str]:
    tree = ET.parse(root / SITEMAP_SOURCE)
    return [element.text.strip() for element in tree.getroot().iter(f"{{{SITEMAP_NS}}}loc") if element.text]


def url_source_path(url: str) -> Path | None:
    parsed = urlsplit(url)
    if f"{parsed.scheme}://{parsed.netloc}" != BASE_URL:
        return None
    path = unquote(parsed.path)
    if path in ("", "/"):
        return Path("index.html")
    if path.endswith("/"):
        return Path(path.strip("/")) / "index.html"
    return Path(path.lstrip("/"))


def content_hash(markup: str) -> str:
    normalized = BUILD_COMMENT_RE.sub("", markup)
    normalized = MENU_VERSION_RE.sub("", normalized)
    normalized = VERSION_QUERY_RE.sub(r"\1", normalized)
    normalized = RECOMMENDATION_FILE_RE.sub("recommendation-candidates.json", normalized)
    normalized = WHITESPACE_RE.sub(" ", normalized).strip()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]


def load_lastmod_state(root: Path = ROOT) -> dict[str, list[str]]:
    path = root / LASTMOD_STATE
    if not path.is_file():
        return {}
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema") != LASTMOD_SCHEMA or not isinstance(payload.get("pages"), dict):
        raise ValueError(f"Unsupported {LASTMOD_STATE} schema")
    return payload["pages"]


def page_hashes(root: Path, urls: list[str]) -> dict[str, str]:
    hashes = {}
    for url in urls:
        source = url_source_path(url)
        if source is None or not (root / source).is_file():
            continue
        hashes[url] = content_hash((root / source).read_text(encoding="utf-8"))
    return hashes


def git_last_commit_dates(root: Path, paths: set[str]) -> dict[str, str]:
    """Last commit date per path (one history walk; used only for seeding)."""
    result = subprocess.run(
        ["git", "log", "--format=\x01%cs", "--name-only", "--no-renames", "--",
         "index.html", "dive-sites", "regions", "compare", "destinations"],
        cwd=root, check=True, stdout=subprocess.PIPE,
    )
    return parse_git_log_dates(result.stdout.decode("utf-8", "replace"), paths)


def parse_git_log_dates(log: str, paths: set[str]) -> dict[str, str]:
    dates: dict[str, str] = {}
    current = ""
    for line in log.splitlines():
        if line.startswith("\x01"):
            current = line[1:].strip()
        elif line and line in paths and line not in dates:
            dates[line] = current
    return dates


def git_modified_paths(root: Path) -> set[str]:
    result = subprocess.run(
        ["git", "diff", "--name-only", "HEAD", "--", "index.html", "dive-sites", "regions", "compare", "destinations"],
        cwd=root, check=True, stdout=subprocess.PIPE,
    )
    return set(result.stdout.decode("utf-8").split())


def update_lastmod(root: Path = ROOT, *, today: str | None = None, seed_dates: dict[str, str] | None = None) -> dict[str, int]:
    """Record today's date for every sitemap page whose normalized content changed."""
    today = today or dt.date.today().isoformat()
    urls = sitemap_urls(root)
    previous = load_lastmod_state(root)
    pages: dict[str, list[str]] = {}
    counts = {"unchanged": 0, "changed": 0, "new": 0, "seeded": 0, "undated": 0, "missing": 0}
    for url, digest in page_hashes(root, urls).items():
        key = urlsplit(url).path
        prior = previous.get(key)
        if prior and prior[0] == digest:
            pages[key] = prior
            counts["unchanged"] += 1
        elif prior:
            pages[key] = [digest, today]
            counts["changed"] += 1
        elif seed_dates is not None and key in seed_dates:
            # An empty seed date records the hash without claiming a date; the
            # page gets <lastmod> once its content next changes.
            pages[key] = [digest, seed_dates[key]]
            counts["seeded" if seed_dates[key] else "undated"] += 1
        else:
            pages[key] = [digest, today]
            counts["new"] += 1
    counts["missing"] = len(urls) - len(pages)
    payload = {
        "schema": LASTMOD_SCHEMA,
        "description": "Sitemap path -> [normalized content sha256 prefix, date that content was first recorded]. "
                       "Update with `npm run sitemap:lastmod`.",
        "pages": dict(sorted(pages.items())),
    }
    (root / LASTMOD_STATE).write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False).replace('],"', '],\n"') + "\n",
        encoding="utf-8", newline="\n",
    )
    return counts


def _sitemap_section(url: str) -> str:
    path = urlsplit(url).path
    if path.startswith("/dive-sites/") and not path.startswith("/dive-sites/page/") and path != "/dive-sites/":
        return "dive-sites"
    if path.startswith("/regions/") and not path.startswith("/regions/page/") and path != "/regions/":
        return "regions"
    return "pages"


def _write_xml(element: ET.Element, path: Path) -> None:
    ET.indent(element, space="  ")
    path.write_text('<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(element, encoding="unicode") + "\n",
                    encoding="utf-8", newline="\n")


def write_sitemaps(root: Path, output: Path) -> dict[str, int]:
    """Replace output/sitemap.xml with a sitemap index and per-section children."""
    ET.register_namespace("", SITEMAP_NS)
    urls = sitemap_urls(root)
    state = load_lastmod_state(root)
    hashes = page_hashes(root, urls)
    sections: dict[str, list[tuple[str, str]]] = {"pages": [], "regions": [], "dive-sites": []}
    dated = 0
    for url in urls:
        record = state.get(urlsplit(url).path)
        lastmod = record[1] if record and hashes.get(url) == record[0] else ""
        dated += bool(lastmod)
        sections[_sitemap_section(url)].append((url, lastmod))

    index = ET.Element(f"{{{SITEMAP_NS}}}sitemapindex")
    children = 0
    for section, entries in sections.items():
        for start in range(0, len(entries), SITEMAP_CHUNK):
            chunk = entries[start:start + SITEMAP_CHUNK]
            suffix = f"-{start // SITEMAP_CHUNK + 1}" if len(entries) > SITEMAP_CHUNK else ""
            name = f"sitemap-{section}{suffix}.xml"
            urlset = ET.Element(f"{{{SITEMAP_NS}}}urlset")
            for url, lastmod in chunk:
                item = ET.SubElement(urlset, f"{{{SITEMAP_NS}}}url")
                ET.SubElement(item, f"{{{SITEMAP_NS}}}loc").text = url
                if lastmod:
                    ET.SubElement(item, f"{{{SITEMAP_NS}}}lastmod").text = lastmod
            _write_xml(urlset, output / name)
            reference = ET.SubElement(index, f"{{{SITEMAP_NS}}}sitemap")
            ET.SubElement(reference, f"{{{SITEMAP_NS}}}loc").text = f"{BASE_URL}/{name}"
            newest = max((lastmod for _, lastmod in chunk if lastmod), default="")
            if newest:
                ET.SubElement(reference, f"{{{SITEMAP_NS}}}lastmod").text = newest
            children += 1
    _write_xml(index, output / "sitemap.xml")
    return {"urls": len(urls), "dated_urls": dated, "child_sitemaps": children}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    update = sub.add_parser("update-lastmod", help="record content changes in datasets/sitemap-lastmod.json")
    update.add_argument("--seed-from-git", action="store_true",
                        help="for pages without a record, use the last commit date (today if modified)")
    update.add_argument("--git-log", type=Path,
                        help="precomputed `git log --format=%%x01%%cs --name-only` output to seed from; "
                             "it may be a newest-first prefix of the history, and pages it does not "
                             "mention are recorded without a date")
    args = parser.parse_args()
    if args.command == "update-lastmod":
        seed: dict[str, str] | None = None
        if args.seed_from_git or args.git_log:
            urls = sitemap_urls(ROOT)
            sources = {url: url_source_path(url) for url in urls}
            by_file = {source.as_posix(): urlsplit(url).path for url, source in sources.items() if source}
            dates = (parse_git_log_dates(args.git_log.read_text(encoding="utf-8", errors="replace"), set(by_file))
                     if args.git_log else git_last_commit_dates(ROOT, set(by_file)))
            modified = git_modified_paths(ROOT)
            today = dt.date.today().isoformat()
            seed = {key: (today if file in modified else dates.get(file, "")) for file, key in by_file.items()}
        print(json.dumps(update_lastmod(ROOT, seed_dates=seed), indent=2))


if __name__ == "__main__":
    sys.exit(main())
