import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import build_species_sightings as sightings
from tools import species_pages as sp


def group(path, region, lat, lon, site_count=3):
    sites = [{"site_id": f"{path}-{i}", "name": f"{region} Site {i}", "slug": f"{region.lower()}-site-{i}",
              "lat": lat + i * 0.001, "lon": lon} for i in range(site_count)]
    return {"path": path, "region": region, "country": "Testland", "sites": sites}


def record(lat, lon, year=2020, month=1, day=1, basis="HUMAN_OBSERVATION", dataset="inat", uncertainty=None):
    rec = {"decimalLatitude": lat, "decimalLongitude": lon, "year": year, "month": month, "day": day,
           "basisOfRecord": basis, "datasetKey": dataset}
    if uncertainty is not None:
        rec["coordinateUncertaintyInMeters"] = uncertainty
    return rec


class SightingSummaryTests(unittest.TestCase):
    def setUp(self):
        self.groups = [group("/regions/a/", "Alpha", 0, 0), group("/regions/b/", "Bravo", 10, 10)]
        self.index = sightings.SiteIndex(self.groups)

    def test_counts_days_with_a_sighting_not_rows(self):
        records = [record(0.05, 0), record(0.05, 0), record(0.05, 0, dataset="survey"), record(0.05, 0, day=2)]
        summary = sightings.summarize_species(records, self.index, set())
        self.assertEqual(len(summary["/regions/a/"]["days"]), 2)
        self.assertEqual(summary["/regions/a/"]["datasets"], {"inat": 3, "survey": 1})

    def test_skips_telemetry_far_and_blurred_beyond_limit_records(self):
        records = [
            record(0.05, 0, basis="MACHINE_OBSERVATION"),
            record(0.05, 0, dataset="tracked"),
            record(0.05, 0, basis="MATERIAL_SAMPLE"),
            record(0.05, 0, uncertainty=50_000),
            record(1.0, 1.0),  # ~150 km from Alpha
        ]
        summary = sightings.summarize_species(records, self.index, {"tracked"})
        self.assertNotIn("/regions/a/", summary)

    def test_keeps_records_blurred_to_protect_species(self):
        summary = sightings.summarize_species([record(0.1, 0.1, uncertainty=31_000)], self.index, set())
        self.assertIn("/regions/a/", summary)

    def test_tracking_datasets_are_found_by_title(self):
        meta = {"t1": {"title": "Satellite telemetry of green turtles"}, "t2": {"title": "Whale Shark Tracking"},
                "t3": {"title": "Suivi des tortues marines par télémétrie"},
                "ok": {"title": "iNaturalist Research-grade Observations"}}
        self.assertEqual(sightings.tracking_datasets(meta), {"t1", "t2", "t3"})

    def test_lists_destinations_with_enough_days_and_drops_near_duplicates(self):
        groups = self.groups + [group("/regions/a-2/", "Alpha Two", 0.1, 0.1, site_count=1)]
        index = sightings.SiteIndex(groups)
        records = [record(0.05, 0.05, month=1 + d % 12, day=1 + d // 12) for d in range(40)]
        records += [record(10.05, 10, day=d) for d in range(1, 6)]  # Bravo: too few days
        summary = sightings.summarize_species(records, index, set())
        centres = {g["path"]: (g["sites"][0]["lat"], g["sites"][0]["lon"], len(g["sites"])) for g in groups}
        listed = sightings.listed_destinations(summary, centres)
        self.assertEqual([d["path"] for d in listed], ["/regions/a/"])  # Alpha Two is within 40 km of Alpha
        self.assertEqual(listed[0]["days"], 40)
        self.assertTrue(listed[0]["show_months"])
        self.assertEqual(sum(listed[0]["months"]), 40)

    def test_nested_destinations_sharing_most_sighting_days_are_listed_once(self):
        groups = [group("/regions/state/", "State", 0, 0), group("/regions/island/", "Island", 0, 0.4, site_count=1)]
        index = sightings.SiteIndex(groups)
        # Every sighting lies within 25 km of both destinations' sites.
        records = [record(0.0, 0.2, month=1 + d % 12, day=1 + d // 12) for d in range(20)]
        records += [record(0.0, -0.1, year=2021, day=d) for d in range(1, 4)]  # the State also has its own sightings
        summary = sightings.summarize_species(records, index, set())
        self.assertEqual(len(summary), 2)
        centres = {g["path"]: (g["sites"][0]["lat"], g["sites"][0]["lon"], len(g["sites"])) for g in groups}
        self.assertEqual([d["path"] for d in sightings.listed_destinations(summary, centres)], ["/regions/state/"])


class SpeciesPageTests(unittest.TestCase):
    def test_license_labels(self):
        self.assertEqual(sp.license_label("http://creativecommons.org/licenses/by-nc/4.0/legalcode"), "CC BY-NC 4.0")
        self.assertEqual(sp.license_label("CC_BY_4_0"), "CC BY 4.0")
        self.assertEqual(sp.license_label("http://creativecommons.org/publicdomain/zero/1.0/legalcode"), "CC0")
        self.assertEqual(sp.license_label(None), "licence unspecified")

    def test_month_chart_scales_bars_to_the_busiest_month(self):
        chart = sp.month_chart([0, 5, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        self.assertEqual(re.findall(r"--level:(\d+)", chart)[:3], ["0", "50", "100"])
        self.assertIn("Feb 5", chart)

    def test_build_pages_writes_index_species_pages_and_attribution(self):
        groups = [group("/regions/a/", "Alpha", 0, 0), group("/regions/b/", "Bravo", 10, 10)]
        payload = {
            "schema": sp.SCHEMA,
            "source": {"fetched": "2026-12-08", "radius_km": 25, "filters": {"year": "2005,2026"}},
            "species": [{
                "slug": "whale-shark", "name": "Whale shark", "plural": "whale sharks", "scientific": "Rhincodon typus",
                "gbif_key": 2417522, "days": 60, "dataset_count": 2,
                "datasets": [{"key": "inat", "title": "iNaturalist <Research>", "license": "CC_BY_NC_4_0", "records": 50}],
                "destinations": [
                    {"path": "/regions/a/", "days": 40, "months": [4] * 10 + [0, 0], "show_months": True},
                    {"path": "/regions/gone/", "days": 15, "months": [1] * 12, "show_months": False},
                    {"path": "/regions/b/", "days": 12, "months": [1] * 12, "show_months": False},
                ],
            }],
        }
        photos = {g["path"]: {"src": f"/img{g['path']}.jpg"} for g in groups}
        with tempfile.TemporaryDirectory() as tmp:
            dataset = Path(tmp) / "species.json"
            dataset.write_text(json.dumps(payload), encoding="utf-8")
            with mock.patch.object(sp, "DATASET", dataset), mock.patch.object(sp, "OUTPUT", Path(tmp) / "species"):
                urls = sp.build_pages(groups, photos)
                page = (Path(tmp) / "species" / "whale-shark" / "index.html").read_text(encoding="utf-8")
                index = (Path(tmp) / "species" / "index.html").read_text(encoding="utf-8")
        self.assertEqual(urls, [f"{sp.seo.BASE_URL}/species/", f"{sp.seo.BASE_URL}/species/whale-shark/"])
        self.assertIn("<h1>Where to see whale sharks</h1>", page)
        self.assertLess(page.index("Alpha"), page.index("Bravo"))
        self.assertNotIn("/regions/gone/", page)  # unpublished destinations are skipped
        self.assertEqual(page.count('class="species-months"'), 1)
        self.assertIn("iNaturalist &lt;Research&gt;", page)
        self.assertIn("CC BY-NC 4.0", page)
        self.assertIn("and 1 more.", page)
        self.assertIn('href="/species/whale-shark/"', index)


if __name__ == "__main__":
    unittest.main()
