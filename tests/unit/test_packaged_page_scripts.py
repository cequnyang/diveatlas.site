import re
import unittest
from pathlib import Path

from tools.site_header_assets import install_shared_header_assets

ROOT = Path(__file__).resolve().parents[2]
PAGES = ("index.html", "dive-site.html", "dive-log/index.html", "compare/index.html", "contributions/index.html")


def script_paths(markup):
    return [src.split("?")[0].lstrip("/") for src in re.findall(r'<script\b[^>]*?\ssrc="([^"]+)"', markup)]


class PackagedPageScriptTests(unittest.TestCase):
    def test_packaging_keeps_every_page_script(self):
        for page in PAGES:
            with self.subTest(page=page):
                source = (ROOT / page).read_text(encoding="utf-8")
                built = script_paths(install_shared_header_assets(source, "test"))
                self.assertEqual([path for path in script_paths(source) if path not in built], [])

    def test_packaged_map_loads_icons_before_the_app(self):
        built = script_paths(install_shared_header_assets((ROOT / "index.html").read_text(encoding="utf-8"), "test"))
        self.assertLess(built.index("js/icons.js"), built.index("js/map-app.js"))
