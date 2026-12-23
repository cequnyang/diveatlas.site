import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import build_site_species as builder  # noqa: E402
from detail_page_extras import SiteSpecies  # noqa: E402


def record(lat, lon, day=1, month=1, year=2020, uncertainty=None, basis="HUMAN_OBSERVATION", dataset="d"):
    return {"decimalLatitude": lat, "decimalLongitude": lon, "year": year, "month": month, "day": day,
            "coordinateUncertaintyInMeters": uncertainty, "basisOfRecord": basis, "datasetKey": dataset}


GRID = builder.SiteGrid([("here", 10.0, 20.0), ("far", 10.0, 21.0)])


class BuilderTests(unittest.TestCase):
    def test_radius(self):
        self.assertEqual(GRID.near(10.0, 20.0), ["here"])
        self.assertEqual(GRID.near(10.05, 20.0), ["here"])      # about 5.5 km
        self.assertEqual(GRID.near(10.15, 20.0), [])            # about 16.7 km
        self.assertEqual(sorted(builder.SiteGrid([("a", 10.0, 20.0), ("b", 10.0, 20.04)]).near(10.0, 20.02)), ["a", "b"])

    def test_wide_cells_near_the_pole(self):
        grid = builder.SiteGrid([("north", 70.0, 20.0)])
        self.assertEqual(grid.near(70.0, 20.25), ["north"])  # about 9.5 km, three cells away

    def test_days_are_distinct_and_filtered(self):
        records = [record(10.0, 20.0, day=1), record(10.0, 20.0, day=1), record(10.0, 20.0, day=2),
                   record(10.0, 20.0, day=3, uncertainty=builder.MAX_UNCERTAINTY_M + 1),
                   record(10.0, 20.0, day=4, uncertainty=builder.MAX_UNCERTAINTY_M),
                   record(10.0, 20.0, day=5, basis="PRESERVED_SPECIMEN"),
                   record(10.0, 20.0, day=6, dataset="tag"),
                   record(10.0, 20.0, day=7, year=None), record(30.0, 20.0, day=8)]
        days = builder.summarize(records, GRID, {"tag"})
        self.assertEqual(sorted(days), ["here"])
        self.assertEqual(sorted(day for _, _, day in days["here"]), [1, 2, 4])

    def test_minimum_days_and_month_chart(self):
        days = {"few": {(2020, 1, d) for d in range(1, builder.MIN_DAYS)},
                "enough": {(2020, 1, d) for d in range(1, builder.MIN_DAYS + 1)},
                "busy": {(2020, m, d) for m in range(1, 7) for d in range(1, 5)}}
        entries = builder.entries_for_species(days)
        self.assertNotIn("few", entries)
        self.assertEqual(entries["enough"], (builder.MIN_DAYS, None))
        self.assertEqual(entries["busy"][0], 24)
        self.assertEqual(entries["busy"][1], [4] * 6 + [0] * 6)

    def test_top_n_by_days_then_index(self):
        per_site = {"here": [(i, 10 + (i % 2), None) for i in range(10)]}
        kept = builder.top_species(per_site, top_n=3)["here"]
        self.assertEqual([entry[0] for entry in kept], [1, 3, 5])


PHOTO = {"src": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Shark.jpg/960px-Shark.jpg", "width": 960,
         "height": 480, "title": "Shark", "creator": "A diver", "license": "CC BY 4.0",
         "source_page": "https://commons.wikimedia.org/wiki/File:Shark.jpg", "license_url": "https://example.org/by",
         "file": "File:Shark.jpg", "checked": "2026-12-15"}


class ShardTests(unittest.TestCase):
    def test_thumbnails(self):
        small = builder.thumbnail(PHOTO)
        self.assertEqual((small["width"], small["height"]), (500, 250))
        self.assertTrue(small["src"].endswith("/500px-Shark.jpg"))
        self.assertNotIn("checked", small)
        original = builder.thumbnail({**PHOTO, "src": "https://upload.wikimedia.org/wikipedia/commons/a/ab/Shark.jpg?utm=1"})
        self.assertEqual(original["src"], "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Shark.jpg/500px-Shark.jpg")
        self.assertEqual(builder.thumbnail({**PHOTO, "width": 400})["src"], PHOTO["src"])

    def test_merged_ids_follow_their_canonical_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "species" / "whale-shark").mkdir(parents=True)
            (root / "species" / "whale-shark" / "index.html").write_text("x")
            payload = {"source": {"filters": {"year": "2005,2026"}, "fetched": "2026-12-19", "radius_km": 10},
                       "species": [["whale-shark", "Whale shark", "Rhincodon typus"]],
                       "sites": {"canon": [[0, 9, [0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0]]], "other": [[0, 7]]}}
            live = {"aa1": "aa1", "bb2": "aa1", "cc3": "cc3", "dd4": "ee5", "ee5": "ee5"}
            files = builder.site_shards(payload, live, {"aa1": "canon", "cc3": "nothing", "dd4": "other"}, root)
            entry = [["whale-shark", 9, [3], 4]]
            self.assertEqual(files["aa.json"]["sites"], {"aa1": entry})
            self.assertEqual(files["bb.json"]["sites"], {"bb2": entry})
            self.assertNotIn("cc.json", files)
            # No page for the canonical record: the group uses a member's page.
            self.assertEqual(files["ee.json"]["sites"], {"ee5": [["whale-shark", 7]]})
            self.assertEqual(files["dd.json"]["sites"], {"dd4": [["whale-shark", 7]]})

    def test_committed_shards_match_their_inputs(self):
        """Fails after a data change until `python tools/build_site_species.py --shards` is rerun."""
        payload = json.loads(builder.OUTPUT.read_text(encoding="utf-8"))
        live, slugs = builder.catalog_ids()
        expected = builder.site_shards(payload, live, slugs)
        folder = ROOT / builder.SHARDS
        self.assertEqual(sorted(path.name for path in folder.glob("*.json")), sorted(expected))
        for name, content in expected.items():
            self.assertEqual(json.loads((folder / name).read_text(encoding="utf-8")), content, name)


class PageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "datasets").mkdir()
        (root / "species" / "whale-shark").mkdir(parents=True)
        (root / "species" / "whale-shark" / "index.html").write_text("x")
        payload = {"schema": "site-species-v1",
                   "source": {"filters": {"year": "2005,2026"}, "fetched": "2026-12-19", "radius_km": 10},
                   "species": [["whale-shark", "Whale shark", "Rhincodon typus"], ["unpublished", "Hidden", "Nullus nullus"]],
                   "sites": {"has-species": [[0, 12, [5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0]], [1, 9]],
                             "only-hidden": [[1, 9]]}}
        (root / "datasets" / "site-species.json").write_text(json.dumps(payload))
        (root / "datasets" / "site-species").mkdir()
        (root / "datasets" / "species-profiles.json").write_text(json.dumps({"species": {"Rhincodon typus": {"photo": PHOTO}}}))
        (root / "datasets" / "site-species" / "index.json").write_text(json.dumps(builder.species_index(payload, root)))
        self.extras = SiteSpecies(root)
        self.page = ('<html><head></head><body><main><p class="site-intro-detail">OBIS</p>'
                     '<section class="detail-section facts-section" aria-label="Dive details"><dl></dl></section>'
                     '<section class="detail-section record-evidence"></section></main></body></html>')

    def tearDown(self):
        self.tmp.cleanup()

    def test_section_follows_facts_and_links_published_species(self):
        out = self.extras.install(Path("dive-sites/has-species/index.html"), self.page)
        self.assertIn('href="/species/whale-shark/"', out)
        self.assertIn('data-site-species-link="whale-shark"', out)
        self.assertNotIn("Hidden", out)
        self.assertIn("Sighted on 12 days", out)
        self.assertIn("Most sightings: January–April", out)
        self.assertIn("within 10 km of this site", out)
        self.assertIn("GBIF.org", out)
        self.assertLess(out.index("facts-section"), out.index("Marine life recorded nearby"))
        self.assertLess(out.index("Marine life recorded nearby"), out.index("record-evidence"))
        self.assertIn('data-species-columns="1"', out)
        self.assertIn("/500px-Shark.jpg", out)
        self.assertIn('width="500" height="250"', out)
        self.assertIn('data-info="About these marine life records"', out)
        self.assertNotIn("Rhincodon", out)
        self.assertNotIn("More species", out)
        self.assertIn("/assets/site-species.css", out)
        self.assertEqual(self.extras.install(Path("dive-sites/has-species/index.html"), out), out)

    def test_no_empty_section(self):
        for slug in ("only-hidden", "unknown"):
            self.assertEqual(self.extras.install(Path(f"dive-sites/{slug}/index.html"), self.page), self.page)

    def test_missing_dataset_is_fine(self):
        self.assertEqual(SiteSpecies(Path(self.tmp.name) / "nowhere").install(Path("dive-sites/a/index.html"), self.page), self.page)


if __name__ == "__main__":
    unittest.main()
