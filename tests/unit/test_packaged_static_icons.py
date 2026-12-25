import re
import unittest
from pathlib import Path

from tools.site_header_assets import ICON_SPRITE, ICON_SWAPS, install_shared_header_assets

ROOT = Path(__file__).resolve().parents[2]
SPRITE = (ROOT / "assets/icons.svg").read_text(encoding="utf-8")
SYMBOLS = set(re.findall(r'<symbol id="([^"]+)"', SPRITE))
# One committed page of every type.
PAGES = (
    "index.html", "dive-site.html", "dive-sites/index.html", "dive-sites/1/index.html",
    "dive-sites/katana/index.html", "species/index.html", "species/atlantic-goliath-grouper/index.html",
    "regions/index.html", "regions/indonesia/aceh/index.html", "best-diving/index.html",
    "best-diving/april/index.html", "destinations/index.html", "compare/index.html",
    "dive-log/index.html", "contributions/index.html",
)
# Packaging removes these on purpose: the old header loader, and the rating's
# name table, which js/dive-site-rating-first.js loads itself.
DROPPED = ("/js/seo-browse-header.js", "/datasets/dive-site-name-translations.js")


def script_paths(markup):
    return [src.split("?")[0] for src in re.findall(r'<script\b[^>]*?\ssrc="([^"]+)"', markup)]


class PackagedStaticIconTests(unittest.TestCase):
    def test_every_page_type_gets_sprite_icons(self):
        for page in PAGES:
            with self.subTest(page=page):
                source = (ROOT / page).read_text(encoding="utf-8")
                built = install_shared_header_assets(source, "test")
                # index.html keeps its first-paint symbols inline; test ui-icons.test.js covers them.
                body = re.sub(r'<svg class="icon-inline-symbols".*?</svg>', "", built, flags=re.S)
                for svg in re.findall(r"<svg\b[^>]*>.*?</svg>", body, flags=re.S):
                    if "share-mark" in svg or re.search(r'class="(layer-symbol|month-chart|temperature-profile-chart)', svg) \
                            or 'viewBox="0 0 28 20"' in svg:
                        continue
                    self.assertRegex(svg, r'^<svg class="icon icon--(16|20|24)[ "]')
                for url, name in re.findall(r'(/assets/icons\.svg\?v=[0-9a-f]+)#([a-z0-9-]+)', built):
                    self.assertEqual(url, ICON_SPRITE)
                    self.assertIn(name, SYMBOLS)
                kept = script_paths(built)
                self.assertEqual([p for p in script_paths(source) if p not in kept and p not in DROPPED], [])
                self.assertEqual(install_shared_header_assets(built, "test").count("<svg"), built.count("<svg"))

    def test_every_replacement_is_a_sprite_icon(self):
        for old, new in ICON_SWAPS:
            self.assertNotIn(old, new)
            url, name = re.search(r'<use href="([^"#]+)#([a-z0-9-]+)"', new).groups()
            self.assertEqual(url, ICON_SPRITE)
            self.assertIn(name, SYMBOLS)
