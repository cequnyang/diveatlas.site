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
        self.extras = SiteSpecies(root)
        self.page = '<html><head></head><body><p class="site-intro-detail"><span>OBIS</span></p><main></main></body></html>'

    def tearDown(self):
        self.tmp.cleanup()

    def test_section_follows_intro_and_links_published_species(self):
        out = self.extras.install(Path("dive-sites/has-species/index.html"), self.page)
        self.assertIn('href="/species/whale-shark/"', out)
        self.assertIn('data-site-species-link="whale-shark"', out)
        self.assertNotIn("Hidden", out)
        self.assertIn("Sighted on 12 days", out)
        self.assertIn("Most sightings: January–April", out)
        self.assertIn("within 10 km of this site", out)
        self.assertIn("GBIF.org", out)
        self.assertLess(out.index("site-intro-detail"), out.index("Marine life recorded nearby"))
        self.assertIn("/assets/site-species.css", out)
        self.assertEqual(self.extras.install(Path("dive-sites/has-species/index.html"), out), out)

    def test_no_empty_section(self):
        for slug in ("only-hidden", "unknown"):
            self.assertEqual(self.extras.install(Path(f"dive-sites/{slug}/index.html"), self.page), self.page)

    def test_missing_dataset_is_fine(self):
        self.assertEqual(SiteSpecies(Path(self.tmp.name) / "nowhere").install(Path("dive-sites/a/index.html"), self.page), self.page)


if __name__ == "__main__":
    unittest.main()
