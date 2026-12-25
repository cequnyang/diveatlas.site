#!/usr/bin/env python3
"""The cards of /regions/ and their thumbnails.

    python tools/region_thumbs.py                  rewrite regions/index.html
    python tools/region_thumbs.py --photos FOLDER  first remake the photo list and thumbnails from the published photos
    python tools/region_thumbs.py --check          fail when the page is out of date

FOLDER is the area photos' R2 upload folder (data/.build/r2/area-photos): its
manifest.json and objects/. Nothing is downloaded. It writes
datasets/area-photos-published.json: for every area with a published photo, the
fields the pages show and the name of its thumbnail under assets/region-thumbs/,
so the pages can be written without that folder. tools/area_data.py builds the
area pages' data from the same file.
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import destination_popups as popups  # noqa: E402

THUMBS = Path("assets/region-thumbs")
MANIFEST = Path("datasets/area-photos-published.json")
# Copied from the published photo list as they are.
PHOTO_FIELDS = ("photoTitle", "credit", "sourcePage", "license", "licenseUrl")
AREA_INDEX = Path("regions/area-index.json")
PAGE = Path("regions/index.html")
THUMB_SIZE = (216, 162)
PHOTO_BASE_URL = "https://assets.diveatlas.site/preview/"
# js/region-browse.js has the same number.
EAGER_CARDS = 14
LOGO = "/assets/diveatlas-logo.svg?v=3"
# js/region-browse.js accepts the same keys.
PHOTO_KEY = re.compile(r"objects/[a-f0-9]{64}\.webp")


def top_areas(area_index: dict) -> list[dict]:
    return [area for area in area_index["areas"] if not area.get("parent")]


def read_manifest(root: Path = ROOT) -> dict[str, dict]:
    return popups.read_manifest(root, MANIFEST)


def make_thumbnails(folder: Path, root: Path = ROOT) -> None:
    published = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    photos = {entry["areaKey"]: entry for entry in published["entries"]}
    area_index = json.loads((root / AREA_INDEX).read_text(encoding="utf-8"))
    (root / THUMBS).mkdir(parents=True, exist_ok=True)
    manifest = {}
    for area in area_index["areas"]:
        photo = photos.get(area["key"])
        if not photo or not PHOTO_KEY.fullmatch(photo.get("r2Key") or ""):
            continue
        source = (folder / photo["r2Key"]).read_bytes()
        if (hashlib.sha256(source).hexdigest() != photo["outputSha256"]
                or len(source) != photo["outputBytes"]):
            raise SystemExit(f"{photo['r2Key']} is not the published photo")
        entry = {"photo": photo["r2Key"],
                 "alt": photo.get("alt") or photo.get("photoDescription") or photo.get("photoTitle")
                 or f"Sourced photo for {area['label']}",
                 **{field: photo[field] for field in PHOTO_FIELDS if isinstance(photo.get(field), str)}}
        # A licence that forbids derivatives: the card shows the whole published photo.
        if not popups.no_derivatives(photo.get("license") or "", photo.get("credit") or ""):
            entry["thumb"] = popups.write_thumbnail(popups.thumbnail(source, THUMB_SIZE), root / THUMBS)
        manifest[area["key"]] = entry
    popups.write_manifest(manifest, root, MANIFEST)
    popups.remove_unlisted(root / THUMBS, {entry.get("thumb") for entry in manifest.values()})


def label_order(label: str) -> str:
    """The order localeCompare gives the area names: case and accents do not count."""
    return "".join(c for c in unicodedata.normalize("NFKD", label.casefold()) if not unicodedata.combining(c))


def card(area: dict, photo: dict | None, position: int) -> str:
    """One card, as renderAreas in js/region-browse.js makes it."""
    label = html.escape(area["label"])
    # encodeURIComponent leaves these characters as they are.
    href = f"/regions/?area={quote(area['key'], safe=chr(39) + '!()*-._~')}"
    count = len(area["site_indices"])
    frame_class, image_class = "region-area-card__frame", "region-area-card__image"
    if photo:
        alt = html.escape(photo["alt"])
        frame_label = f"Open {label} area. Photo: {alt}"
        src = f"/{THUMBS.as_posix()}/{photo['thumb']}" if photo.get("thumb") else PHOTO_BASE_URL + photo["photo"]
    else:
        frame_class += " region-area-card__frame--fallback"
        image_class += " region-area-card__image--fallback"
        alt = f"DiveAtlas logo; no representative photo is available for {label}"
        frame_label = f"Open {label} area. No representative photo is available; showing the DiveAtlas logo."
        src = LOGO
    loading = "eager" if position < EAGER_CARDS else "lazy"
    width, height = THUMB_SIZE
    return (f'<li class="region-area-card"><article><figure>'
            f'<a class="{frame_class}" href="{href}" aria-label="{frame_label}">'
            f'<img class="{image_class}" loading="{loading}" decoding="async" width="{width}" height="{height}" '
            f'alt="{alt}" src="{html.escape(src)}"></a>'
            f'<figcaption class="region-area-card__caption"><div class="region-area-card__place-line">'
            f'<h3 class="region-area-card__name"><a href="{href}">{label}</a></h3>'
            f'<span class="region-area-card__count">{count:,} indexed dive site{"" if count == 1 else "s"}</span>'
            f'</div></figcaption></figure></article></li>')


def landing_areas(area_index: dict, manifest: dict) -> str:
    """Every top-level area, photos first."""
    areas = sorted(top_areas(area_index),
                   key=lambda area: (area["key"] not in manifest, label_order(area["label"])))
    cards = "\n".join("          " + card(area, manifest.get(area["key"]), at) for at, area in enumerate(areas))
    return (f'      <section class="region-photo-gallery" id="regionAreaSection" aria-label="Areas">\n'
            f'        <ul class="site-list" id="regionAreaList">\n{cards}\n        </ul>\n'
            f'      </section>\n'
            # An area view of this page draws its own list once its data is here.
            f'      <script>if (/[?&]area=/.test(location.search)) {{ '
            f"const section = document.getElementById('regionAreaSection'); section.hidden = true; "
            f"section.querySelector('ul').replaceChildren(); "
            f"document.getElementById('regionPageStatus').hidden = false; }}</script>")


def landing_page(root: Path = ROOT) -> str:
    from tools import generate_seo_pages as seo
    area_index = json.loads((root / AREA_INDEX).read_text(encoding="utf-8"))
    return seo.region_browser_page([], {}, 1, area_index, read_manifest(root))


def main() -> None:
    args = sys.argv[1:]
    if "--photos" in args:
        make_thumbnails(Path(args[args.index("--photos") + 1]))
    from tools import generate_seo_pages as seo
    text = landing_page()
    if "--check" in args:
        current = (ROOT / PAGE).read_text(encoding="utf-8")
        if landing_areas(json.loads((ROOT / AREA_INDEX).read_text(encoding="utf-8")), read_manifest()) not in current:
            raise SystemExit("regions/index.html is out of date. Run: python tools/region_thumbs.py")
        return
    seo.write_page(ROOT / PAGE, text)


if __name__ == "__main__":
    main()
