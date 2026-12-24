import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import destination_popups as popups

ROOT = popups.ROOT


class DestinationPopupDataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.found = popups.destinations()

    def test_files_match_the_guide_pages_and_index(self):
        changed = popups.stale(popups.build(found=self.found))
        self.assertEqual(changed, [], "Run: python tools/destination_popups.py")

    def test_every_destination_has_bounds_and_credited_sites(self):
        index = json.loads((ROOT / "regions/destination-index.json").read_text(encoding="utf-8"))
        files = {path.name for path in (ROOT / popups.OUTPUT).glob("*.json")}
        self.assertEqual(files, {popups.file_name(e["p"]) for e in index["destinations"].values()})
        for name in sorted(files):
            data = json.loads((ROOT / popups.OUTPUT / name).read_text(encoding="utf-8"))
            south, west, north, east = data["bounds"]
            self.assertTrue(south <= north and west <= east, name)
            self.assertTrue(data["sites"], name)
            for site in data["sites"]:
                self.assertTrue(site["id"] and site["slug"] and site["name"] and site["credit"], name)

    def test_every_listed_photo_has_its_thumbnail(self):
        manifest = popups.read_manifest()
        missing = popups.wanted_photos(self.found) - manifest.keys()
        self.assertEqual(len(missing), 0, "Run: python tools/destination_popups.py --thumbs")
        self.assertEqual(set(manifest), popups.wanted_photos(self.found))
        self.assertEqual({path.name for path in (ROOT / popups.THUMBS).glob("*.webp")}, set(manifest.values()))
        for name in manifest.values():
            data = (ROOT / popups.THUMBS / name).read_bytes()
            self.assertEqual(name, hashlib.sha256(data).hexdigest()[:16] + ".webp")
            # A lossy WebP's frame header holds its width and height.
            self.assertEqual(data[12:16], b"VP8 ", name)
            size = tuple(int.from_bytes(data[at:at + 2], "little") & 0x3FFF for at in (26, 28))
            self.assertEqual(size, popups.THUMB_SIZE, name)


class ThumbnailRunTest(unittest.TestCase):
    def test_a_failed_download_keeps_the_others_and_the_next_run_fetches_only_it(self):
        sources = {f"https://example.invalid/{hashlib.sha256(body).hexdigest()}.jpg": body
                   for body in (b"one", b"two", b"three")}
        broken = next(iter(sources))
        fetched, down = [], {broken}

        def download(src):
            fetched.append(src)
            if src in down:
                raise OSError("connection reset")
            return sources[src]

        found = [("a/b", [{"src": src, "credit": "A"} for src in sources], [])]
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(popups, "download", download), \
                mock.patch.object(popups, "thumbnail", lambda source: source):
            root = Path(folder)
            (root / "datasets").mkdir()
            with self.assertRaises(SystemExit):
                popups.make_thumbnails(found, root)
            self.assertEqual(set(popups.read_manifest(root)), set(sources) - {broken})
            fetched.clear()
            down.clear()
            popups.make_thumbnails(found, root)
            self.assertEqual(fetched, [broken])
            self.assertEqual(set(popups.read_manifest(root)), set(sources))


class BoundsTest(unittest.TestCase):
    def test_sites_either_side_of_the_date_line_stay_together(self):
        sites = [{"lat": -17, "lon": 179}, {"lat": -16, "lon": -179}]
        self.assertEqual(popups.unwrapped_bounds(sites), [-17, 179, -16, 181])

    def test_a_name_drops_its_closing_dive_site(self):
        self.assertEqual(popups.short_name("Aquaventure Helicopter & Boat wreck dive site."),
                         "Aquaventure Helicopter & Boat wreck")
        self.assertEqual(popups.short_name("Dive Site Rock"), "Dive Site Rock")

    def test_a_licence_without_derivatives_gets_no_picture(self):
        self.assertTrue(popups.forbids_derivatives({"credit": "A", "links": [["CC BY-NC-ND 4.0", "x"]]}))
        self.assertFalse(popups.forbids_derivatives({"credit": "A · CC BY-SA", "links": []}))


if __name__ == "__main__":
    unittest.main()
