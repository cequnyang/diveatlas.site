import hashlib
import json
import unittest
from pathlib import Path

from tools import region_thumbs as thumbs

ROOT = Path(__file__).resolve().parents[2]


class RegionThumbsTest(unittest.TestCase):
    def setUp(self):
        self.index = json.loads((ROOT / thumbs.AREA_INDEX).read_text(encoding="utf-8"))
        self.manifest = thumbs.read_manifest()

    def test_the_committed_cards_match_the_area_index_and_thumbnails(self):
        page = (ROOT / thumbs.PAGE).read_text(encoding="utf-8").replace("\r\n", "\n")
        self.assertTrue(thumbs.landing_areas(self.index, self.manifest) in page,
                        "Run: python tools/region_thumbs.py")

    def test_the_landing_page_lists_every_top_level_area_on_one_page(self):
        section = thumbs.landing_areas(self.index, self.manifest)
        self.assertEqual(section.count('<li class="region-area-card">'), len(thumbs.top_areas(self.index)))
        self.assertEqual(section.count('loading="eager"'), thumbs.EAGER_CARDS)
        self.assertNotIn("region-list-pagination", section)

    def test_every_thumbnail_is_listed_and_named_by_its_content(self):
        keys = {area["key"] for area in thumbs.top_areas(self.index)}
        self.assertEqual(set(self.manifest) - keys, set(), "Run: python tools/region_thumbs.py --photos <folder>")
        listed = {entry["thumb"] for entry in self.manifest.values() if "thumb" in entry}
        self.assertEqual({path.name for path in (ROOT / thumbs.THUMBS).glob("*.webp")}, listed)
        for name in listed:
            data = (ROOT / thumbs.THUMBS / name).read_bytes()
            self.assertEqual(name, hashlib.sha256(data).hexdigest()[:16] + ".webp")
            # A lossy WebP's frame header holds its width and height.
            self.assertEqual(data[12:16], b"VP8 ", name)
            size = tuple(int.from_bytes(data[at:at + 2], "little") & 0x3FFF for at in (26, 28))
            self.assertEqual(size, thumbs.THUMB_SIZE, name)

    def test_the_page_and_the_script_share_their_numbers(self):
        script = (ROOT / "js/region-browse.js").read_text(encoding="utf-8")
        self.assertIn(f"const EAGER_CARDS = {thumbs.EAGER_CARDS};", script)
        self.assertIn(f"const THUMB_SIZE = [{thumbs.THUMB_SIZE[0]}, {thumbs.THUMB_SIZE[1]}];", script)


if __name__ == "__main__":
    unittest.main()
