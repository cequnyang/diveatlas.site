#!/usr/bin/env python3
"""One small file per destination for the map's destination popup, and its thumbnails.

    python tools/destination_popups.py            write the files
    python tools/destination_popups.py --thumbs   first make the thumbnails that are missing (downloads photos)
    python tools/destination_popups.py --check    fail when the files are out of date

datasets/destination-popups/<region--destination>.json holds what the popup shows
beyond the index: the three "starting selection" sites of the guide page, read
from the committed page under regions/ so the popup and the page agree, and the
bounds of all the destination's sites. Each site also carries what its row's
facts line is made of, as the map's catalog has it (datasets/dive-sites.js with
the depth overrides the map applies), so a popup needs no catalog. Each site's photo is shown from a small
crop under assets/destination-thumbs/, named by its content;
datasets/destination-thumbs.json says which photo each was made from. The
loader, js/destination-popups.js, carries the version of all the files, so its
URL and theirs change with the data. No page is regenerated.
"""
from __future__ import annotations

import hashlib
import html
import io
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import destination_index  # noqa: E402
from tools.reviewed_photo_browser_data import ASSIGNMENTS, catalog_record  # noqa: E402

OUTPUT = Path("datasets/destination-popups")
LOADER = Path("js/destination-popups.js")
THUMBS = Path("assets/destination-thumbs")
THUMB_MANIFEST = Path("datasets/destination-thumbs.json")
THUMB_SIZE = (192, 144)
DOWNLOADS_AT_ONCE = 8
# A row of dive sites need not say that each one is a dive site.
NAME_ENDING = re.compile(r"\s+dive site\.?$", re.I)
# A licence that forbids derivatives: the site is listed without a picture.
NO_DERIVATIVES = re.compile(r"\bND\b|NoDeriv", re.I)
VERSION_LINE = re.compile(r"const DATA_VERSION = '[0-9a-f]*';")

CARD = re.compile(r'<a class="site-recommendations__card"[^>]*?href="/dive-sites/(?P<slug>[^"/]+)/">'
                  r'<img class="site-recommendations__image" src="(?P<src>[^"]+)"(?P<image>[^>]*)>.*?'
                  r'<span class="site-recommendations__name"[^>]*>(?P<name>.*?)</span>', re.S)
# Applied over the catalog's depths, in this order, by applyDiveSiteDepthOverrides in js/map-app.js.
DEPTH_OVERRIDES = (Path("datasets/dive-site-depth-overrides.js"), Path("datasets/dive-site-depth-range-supplement.js"))
ASSIGNED = re.compile(r"window\.\w+\s*=\s*(\{.*\})\s*;\s*$", re.S)
TITLE = re.compile(r'\btitle="([^"]*)"')


def file_name(path: str) -> str:
    """"philippines/philippines-anilao" -> "philippines--philippines-anilao.json"."""
    return path.replace("/", "--") + ".json"


def short_name(name: str) -> str:
    """The guide page's name for a site, without a closing "dive site."."""
    return NAME_ENDING.sub("", name)


def cards(markup: str, site_ids: dict[str, str], links: dict[str, dict]) -> list[dict]:
    found = []
    for match in CARD.finditer(markup):
        slug, src = match["slug"], html.unescape(match["src"])
        title = TITLE.search(match["image"])
        record = links.get(slug)
        entry = {"id": site_ids[slug], "slug": slug, "name": short_name(html.unescape(match["name"])), "src": src,
                 "credit": html.unescape(title[1]) if title else ""}
        if record and record["src"] == src:
            entry["links"] = [[link["label"], link["url"]] for link in record["links"]]
        found.append(entry)
    return found


def facts_of(row: list, override: dict | None = None) -> dict:
    """The fields of a catalog row that diveSiteFactParts in js/map-app.js words."""
    depth = ([override.get(key) for key in ("depthMinM", "depthMaxM", "depthMidM")] if override
             else list(row[3:6]))
    facts: dict = {"depth": depth} if any(value is not None for value in depth) else {}
    if row[6]:
        facts["level"] = row[6]
    category = row[17] if len(row) > 17 else None
    if isinstance(category, dict) and category.get("status") == "reviewed":
        facts["reviewed"] = 1
        if row[14]:
            facts["setting"] = row[14]
        if row[16]:
            facts["features"] = row[16]
    elif row[7]:
        facts["types"] = row[7]
    return facts


def site_records(root: Path = ROOT) -> dict[str, tuple[str, dict]]:
    """Every site's catalog name and facts, by id."""
    from tools import generate_seo_pages as seo
    overrides: dict[str, dict] = {}
    for path in DEPTH_OVERRIDES:
        overrides.update(json.loads(ASSIGNED.search((root / path).read_text(encoding="utf-8"))[1]))
    return {str(row[12]): (str(row[0]).strip(), facts_of(row, overrides.get(str(row[12]))))
            for row in seo.load_rows() if len(row) > 12 and row[12]}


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


def unwrapped_bounds(sites: list[dict]) -> list[float]:
    """[south, west, north, east] of every site; longitudes stay next to each other across 180°."""
    lats = [float(site["lat"]) for site in sites]
    first = float(sites[0]["lon"])
    lons = [lon + 360 * round((first - lon) / 360) for lon in (float(site["lon"]) for site in sites)]
    return [round(value, 4) for value in (min(lats), min(lons), max(lats), max(lons))]


def destinations(root: Path = ROOT) -> list[tuple[str, list[dict], list[dict]]]:
    """Each destination of the index: its path, its guide page's three sites, all its sites."""
    groups, site_ids = load_groups()
    index = json.loads((root / "regions/destination-index.json").read_text(encoding="utf-8"))
    paths = {entry["p"] for entry in index["destinations"].values()}
    links = photo_links(root)
    found = []
    for survivor, absorbed in destination_index.merge_plan(groups):
        path = str(survivor["path"])[len("/regions/"):].rstrip("/")
        if path not in paths:
            raise SystemExit(f"{path} is not in the destination index; run python tools/destination_index.py")
        markup = (root / "regions" / path / "index.html").read_text(encoding="utf-8")
        every = [site for member in (survivor, *absorbed) for site in member["sites"]]
        found.append((path, cards(markup, site_ids, links), every))
    return found


def no_derivatives(*texts: str) -> bool:
    return bool(NO_DERIVATIVES.search(" ".join(texts)))


def forbids_derivatives(card: dict) -> bool:
    return no_derivatives(card["credit"], *(label for label, _ in card.get("links", [])))


def thumbnail(source: bytes, size: tuple[int, int] = THUMB_SIZE) -> bytes:
    """The photo cropped to the centre of a small WebP."""
    from PIL import Image, ImageOps
    with Image.open(io.BytesIO(source)) as image:
        small = ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), size, Image.LANCZOS)
    out = io.BytesIO()
    small.save(out, "WEBP", quality=70, method=6)
    return out.getvalue()


def read_manifest(root: Path = ROOT, manifest_path: Path = THUMB_MANIFEST) -> dict:
    path = root / manifest_path
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def wanted_photos(found: list) -> set[str]:
    return {card["src"] for _, shown, _ in found for card in shown if not forbids_derivatives(card)}


def download(src: str) -> bytes:
    request = urllib.request.Request(src, headers={"User-Agent": "thumbnail-builder"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def write_manifest(manifest: dict, root: Path, manifest_path: Path = THUMB_MANIFEST) -> None:
    # Swapped in whole, so a run that is stopped leaves a readable manifest.
    part = root / manifest_path.with_suffix(".part")
    part.write_bytes((json.dumps(manifest, indent=0, sort_keys=True) + "\n").encode("utf-8"))
    part.replace(root / manifest_path)


def write_thumbnail(data: bytes, folder: Path) -> str:
    """Saves a thumbnail under a name made from its content."""
    name = hashlib.sha256(data).hexdigest()[:16] + ".webp"
    (folder / name).write_bytes(data)
    return name


def remove_unlisted(folder: Path, names) -> None:
    for path in folder.glob("*.webp"):
        if path.name not in names:
            path.unlink()


def make_thumbnail(src: str, root: Path) -> str:
    source = download(src)
    # A published photo's URL names its bytes.
    if Path(src).stem != hashlib.sha256(source).hexdigest():
        raise ValueError("the downloaded bytes are not the published ones")
    return write_thumbnail(thumbnail(source), root / THUMBS)


def make_thumbnails(found: list, root: Path = ROOT) -> None:
    """Downloads each listed photo that has no thumbnail yet; drops those no longer listed.

    The manifest is written as the thumbnails arrive, so a stopped or failed run
    carries on from there.
    """
    wanted = wanted_photos(found)
    manifest = {src: name for src, name in read_manifest(root).items()
                if src in wanted and (root / THUMBS / name).is_file()}
    (root / THUMBS).mkdir(parents=True, exist_ok=True)
    failed = []
    with ThreadPoolExecutor(max_workers=DOWNLOADS_AT_ONCE) as pool:
        jobs = {pool.submit(make_thumbnail, src, root): src for src in sorted(wanted - manifest.keys())}
        for job in as_completed(jobs):
            try:
                manifest[jobs[job]] = job.result()
            except (OSError, ValueError) as error:
                failed.append(f"{jobs[job]}: {error}")
                continue
            write_manifest(manifest, root)
    write_manifest(manifest, root)
    if failed:
        raise SystemExit(f"{len(failed)} thumbnail(s) failed; run again to retry. First: {sorted(failed)[0]}")
    remove_unlisted(root / THUMBS, set(manifest.values()))


def build(root: Path = ROOT, found: list | None = None, records: dict | None = None) -> dict[Path, str]:
    """Every text file this script owns, keyed by its path in the repository."""
    manifest = read_manifest(root)
    records = records if records is not None else site_records(root)
    files: dict[Path, str] = {}
    for path, shown, every in found if found is not None else destinations(root):
        sites = []
        for card in shown:
            entry = {key: value for key, value in card.items() if key != "src"}
            name = manifest.get(card["src"])
            if name and not forbids_derivatives(card):
                entry["thumb"] = f"/{THUMBS.as_posix()}/{name}"
            full, facts = records[card["id"]]
            # The map's translated names are looked up by the catalog's name.
            if full != card["name"]:
                entry["full"] = full
            if facts:
                entry["facts"] = facts
            sites.append(entry)
        payload = {"bounds": unwrapped_bounds(every), "sites": sites}
        files[OUTPUT / file_name(path)] = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.name.encode("utf-8") + b"\0" + files[path].encode("utf-8"))
    # Bytes, not text: the loader keeps whatever line endings it was checked out with.
    loader = (root / LOADER).read_bytes().decode("utf-8")
    if not VERSION_LINE.search(loader):
        raise SystemExit(f"{LOADER} has no DATA_VERSION line")
    files[LOADER] = VERSION_LINE.sub(f"const DATA_VERSION = '{digest.hexdigest()[:16]}';", loader)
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
    found = destinations()
    if "--thumbs" in sys.argv[1:]:
        make_thumbnails(found)
    files = build(found=found)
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
    print(f"{len(found)} destinations; {len(changed)} file(s) updated; "
          f"{len(wanted_photos(found) - read_manifest().keys())} thumbnail(s) missing")


if __name__ == "__main__":
    main()
