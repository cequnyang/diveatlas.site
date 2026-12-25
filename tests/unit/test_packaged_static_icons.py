import re
import unittest
from pathlib import Path

from tools.site_header_assets import (HEADER_ICONS, ICON_SPRITE, ICON_SWAPS, install_inline_icons,
                                      install_shared_header_assets)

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
                holders = re.findall(r'<svg class="icon-inline-symbols"[^>]*>.*?</svg>', built, flags=re.S)
                self.assertEqual(len(holders), 1)
                body = built.replace(holders[0], "")
                inline = re.findall(r'<symbol id="icon-([a-z0-9-]+)".*?</symbol>', holders[0], flags=re.S)
                self.assertEqual(len(inline), len(set(inline)))
                for name in inline:
                    markup = re.search(rf'<symbol id="icon-{name}".*?</symbol>', holders[0], re.S)[0]
                    own = re.search(rf'<symbol id="{name}".*?</symbol>', SPRITE, re.S)[0]
                    self.assertEqual(re.sub(r">\s+<", "><", markup.replace(f'id="icon-{name}"', f'id="{name}"')),
                                     re.sub(r">\s+<", "><", own))
                used = set(re.findall(r'<use href="#icon-([a-z0-9-]+)"', body))
                self.assertLessEqual(used, set(inline))
                if page != "index.html":
                    # Every symbol is one the page shows, or one its header draws later.
                    self.assertEqual(set(inline), used | HEADER_ICONS)
                    # No static icon still waits for the sprite file.
                    markup_only = re.sub(r"<(script|template)\b.*?</\1\s*>", "", body, flags=re.S)
                    self.assertNotIn('<use href="/assets/icons.svg', markup_only)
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
                again = install_shared_header_assets(built, "test")
                self.assertEqual(install_inline_icons(built), built)
                for pattern in ("<svg", "<symbol", "<use ", '<use href="#icon-'):
                    self.assertEqual(again.count(pattern), built.count(pattern), pattern)

    def test_every_replacement_is_a_sprite_icon(self):
        for old, new in ICON_SWAPS:
            self.assertNotIn(old, new)
            url, name = re.search(r'<use href="([^"#]+)#([a-z0-9-]+)"', new).groups()
            self.assertEqual(url, ICON_SPRITE)
            self.assertIn(name, SYMBOLS)
