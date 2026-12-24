#!/usr/bin/env python3
"""One small file per destination for the map's destination popup.

    python tools/destination_popups.py          write the files and the index's best months
    python tools/destination_popups.py --check  fail when they are out of date

datasets/destination-popups/<region--destination>.json holds what the popup shows
beyond the index: the guide page's hero photo and its three "starting
selection" sites, read from the committed page under regions/ so the popup and
the page agree, and the destination's score for each month, the median over its
rated sites. The same medians give the index's best-month mask. The loader,
js/destination-popups.js, carries the version of all the files, so its URL and
theirs change with the data. No page is regenerated.
"""
from __future__ import annotations

import hashlib
import html
import json
import math
import re
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import best_diving_pages as best  # noqa: E402
from tools import destination_index  # noqa: E402
from tools.reviewed_photo_browser_data import ASSIGNMENTS, catalog_record  # noqa: E402

OUTPUT = Path("datasets/destination-popups")
LOADER = Path("js/destination-popups.js")
VERSION_LINE = re.compile(r"const DATA_VERSION = '[0-9a-f]*';")

HERO = re.compile(r'destination-hero-photo">.*?<img src="(?P<src>[^"]+)" alt="(?P<alt>[^"]*)".*?'
                  r'<figcaption class="destination-photo-caption">(?P<caption>.*?)</figcaption>', re.S)
CAPTION_PART = re.compile(r'<span class="destination-photo__(?:title|credit|change|terms)">(.*?)</span>', re.S)
LINK = re.compile(r'<a href="([^"]*)"[^>]*>(.*?)</a>', re.S)
CARD = re.compile(r'<a class="site-recommendations__card"[^>]*?href="/dive-sites/(?P<slug>[^"/]+)/">'
                  r'<img class="site-recommendations__image" src="(?P<src>[^"]+)"(?P<image>[^>]*)>.*?'
                  r'<span class="site-recommendations__name"[^>]*>(?P<name>.*?)</span>', re.S)
TITLE = re.compile(r'\btitle="([^"]*)"')


def file_name(path: str) -> str:
    """"philippines/philippines-anilao" -> "philippines--philippines-anilao.json"."""
    return path.replace("/", "--") + ".json"


def hero(markup: str) -> dict | None:
    match = HERO.search(markup)
    if not match:
        return None
    credit = []
    for part in CAPTION_PART.findall(match["caption"]):
        link = LINK.search(part)
        credit.append([html.unescape(link[2]), html.unescape(link[1])] if link else [html.unescape(part)])
    return {"src": html.unescape(match["src"]), "alt": html.unescape(match["alt"]), "credit": credit}


def cards(markup: str, site_ids: dict[str, str], links: dict[str, dict]) -> list[dict]:
    found = []
    for match in CARD.finditer(markup):
        slug, src = match["slug"], html.unescape(match["src"])
        title = TITLE.search(match["image"])
        record = links.get(slug)
        entry = {"id": site_ids[slug], "slug": slug, "name": html.unescape(match["name"]), "src": src,
                 "credit": html.unescape(title[1]) if title else ""}
        if record and record["src"] == src:
            entry["links"] = [[link["label"], link["url"]] for link in record["links"]]
        found.append(entry)
    return found


def photo_links(root: Path) -> dict[str, dict]:
    """Each site's own main photo, for its source and licence links."""
    assignments = json.loads((root / ASSIGNMENTS).read_text(encoding="utf-8"))
    return {entry["slug"]: catalog_record(root, entry)
            for entry in assignments if entry.get("role") == "main" and entry.get("slug")}


def load_groups() -> tuple[list[dict], dict[str, str]]:
    """The index's own destination groups, and every published site's id by slug."""
    from tools import generate_seo_pages as seo
    rows, photos, summaries = seo.load_rows(), seo.load_photos(), seo.load_summaries()
    base, fallbacks = seo.load_fallback_photos()
    candidates, _ = seo.validated_candidates(rows, photos, summaries, base, fallbacks)
    groups = [group for group in seo.destination_groups(candidates)
              if (ROOT / str(group["path"]).lstrip("/") / "index.html").is_file()]
    return groups, {str(site["slug"]): str(site["site_id"]) for site in candidates}


def build(root: Path = ROOT) -> dict[Path, str]:
    """Every file this script owns, as text, keyed by its path in the repository."""
    groups, site_ids = load_groups()
    ratings, _ = best.load_ratings()
    thresholds = json.loads((root / "datasets/site-months/00.json").read_text(encoding="utf-8"))["thresholds"]
    index_path = root / "regions/destination-index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    by_path = {entry["p"]: entry for entry in index["destinations"].values()}
    links = photo_links(root)
    files: dict[Path, str] = {}
    for survivor, absorbed in destination_index.merge_plan(groups):
        path = str(survivor["path"])[len("/regions/"):].rstrip("/")
        entry = by_path.get(path)
        if entry is None:
            raise SystemExit(f"{path} is not in the destination index; run python tools/destination_index.py")
        sites = [site for member in (survivor, *absorbed) for site in member["sites"]]
        scores = destination_index.month_scores(sites, ratings, best.MIN_RATED_SITES, best._site_scores)
        mask = destination_index.best_month_mask(scores)
        entry.pop("m", None)
        if mask:
            entry["m"] = mask
        markup = (root / "regions" / path / "index.html").read_text(encoding="utf-8")
        payload = {"hero": hero(markup), "sites": cards(markup, site_ids, links), "scores": scores}
        if scores:
            payload["thresholds"] = thresholds
        files[OUTPUT / file_name(path)] = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.name.encode("utf-8") + b"\0" + files[path].encode("utf-8"))
    # Bytes, not text: the loader keeps whatever line endings it was checked out with.
    loader = (root / LOADER).read_bytes().decode("utf-8")
    if not VERSION_LINE.search(loader):
        raise SystemExit(f"{LOADER} has no DATA_VERSION line")
    files[LOADER] = VERSION_LINE.sub(f"const DATA_VERSION = '{digest.hexdigest()[:16]}';", loader)
    files[Path("regions/destination-index.json")] = json.dumps(
        index, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n"
    return files


def stale(files: dict[Path, str], root: Path = ROOT) -> list[str]:
    def current(path: Path) -> str | None:
        target = root / path
        # A checkout may have converted the line endings.
        return target.read_bytes().decode("utf-8").replace("\r\n", "\n") if target.is_file() else None
    out = [path.as_posix() for path, text in files.items() if current(path) != text.replace("\r\n", "\n")]
    out += [path.relative_to(root).as_posix() for path in (root / OUTPUT).glob("*.json")
            if path.relative_to(root) not in files]
    return sorted(out)


def main() -> None:
    files = build()
    changed = stale(files)
    if "--check" in sys.argv[1:]:
        if changed:
            raise SystemExit(f"{len(changed)} destination popup file(s) out of date, first: {changed[0]}. "
                             "Run: python tools/destination_popups.py")
        return
    (ROOT / OUTPUT).mkdir(parents=True, exist_ok=True)
    for name in changed:
        path = Path(name)
        if path in files:
            (ROOT / path).write_bytes(files[path].encode("utf-8"))
        else:
            (ROOT / path).unlink()
    print(f"{len(files) - 2} destinations; {len(changed)} file(s) updated")


if __name__ == "__main__":
    main()
