import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import destination_index as di  # noqa: E402


class Species:
    by_path = {"/regions/a/b/": [({"slug": s, "name": s}, {}) for s in ("w", "x", "y", "z")]}


def site(lat, lon, sid):
    return {"lat": lat, "lon": lon, "site_id": sid}


class DestinationIndexTests(unittest.TestCase):
    def test_key_matches_map_normalisation(self):
        self.assertEqual(di.index_key("Bonaire, Sint Eustatius and Saba", "Saba"), "bonaire sint eustatius and saba|saba")
        self.assertEqual(di.index_key("Albania", "Vlorë"), "albania|vlore")
        self.assertEqual(di.index_key("", "X-Y"), "|x y")

    def test_entry_shape_and_species_limit(self):
        groups = [{"country": "A", "region": "B", "path": "/regions/a/b/", "sites": [site(1, 2, "1"), site(3, 4, "2"), site(5, 9, "3")]}]
        payload = di.build_index(groups, Species())
        entry = payload["destinations"]["a|b"]
        self.assertEqual((entry["p"], entry["n"], entry["s"], entry["y"], entry["x"]), ("a/b", "B", 3, 3, 4))
        self.assertEqual(entry["sp"], ["w", "x", "y"])
        self.assertNotIn("m", entry)

    def test_best_months_mask_and_year_round(self):
        groups = [{"country": "A", "region": "B", "path": "/regions/a/b/", "sites": [site(1, 1, str(i)) for i in range(3)]}]
        scores = {str(i): [0, 0] + [80, 80] + [50] * 10 for i in range(3)}
        def score_of(s, ratings): return ratings[s["site_id"]][2:14]
        payload = di.build_index(groups, None, scores, 3, 3, score_of)
        self.assertEqual(payload["destinations"]["a|b"]["m"], 0b11)
        flat = {str(i): [0, 0] + [70] * 12 for i in range(3)}
        self.assertNotIn("m", di.build_index(groups, None, flat, 3, 3, score_of)["destinations"]["a|b"])

    def test_same_place_under_other_country_spellings_is_folded_into_the_largest(self):
        usa = {"country": "United States", "region": "Texas", "path": "/regions/united-states/texas/",
               "sites": [site(28, -95, str(i)) for i in range(4)]}
        usa_long = {"country": "United States of America", "region": "Texas",
                    "path": "/regions/united-states-of-america/texas/", "sites": [site(29, -94, "a"), site(29, -94, "b")]}
        egypt = {"country": "Egypt", "region": "Red Sea", "path": "/regions/egypt/red-sea/",
                 "sites": [site(27, 34, str(i)) for i in range(10, 15)]}
        saudi = {"country": "Saudi Arabia", "region": "Red Sea", "path": "/regions/saudi-arabia/red-sea/",
                 "sites": [site(25, 37, "s1"), site(25, 37, "s2")]}
        blank = {"country": "", "region": "Red Sea", "path": "/regions/red-sea/", "sites": [site(25, 35, "r")]}
        far = {"country": "Australia", "region": "Texas", "path": "/regions/australia/texas/", "sites": [site(-28, 151, "f")]}
        groups = [usa, usa_long, egypt, saudi, blank, far]
        self.assertEqual(di.redirects(groups), {"/regions/united-states-of-america/texas/": "/regions/united-states/texas/",
                                                "/regions/red-sea/": "/regions/egypt/red-sea/"})
        payload = di.build_index(groups, None)
        self.assertEqual(payload["destinations"]["united states|texas"]["s"], 6)
        self.assertEqual(payload["aliases"], {"united states of america|texas": "united states|texas", "|red sea": "egypt|red sea"})
        self.assertIn("saudi arabia|red sea", payload["destinations"])
        self.assertIn("australia|texas", payload["destinations"])

    def test_directional_region_names_read_on_their_own(self):
        self.assertEqual(di.display_name("Israel", "Southern"), "Southern Israel")
        self.assertEqual(di.display_name("Egypt", "Red Sea"), "Red Sea")

    def test_redirect_pages_cover_only_the_folded_page_and_its_list_pages(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for page in ("regions/israel", "regions/israel/sites/page/2", "regions/israel/israel", "regions/israel/southern"):
                (root / page).mkdir(parents=True, exist_ok=True)
                (root / page / "index.html").write_text("page", encoding="utf-8")
            urls = ["regions/israel/", "regions/israel/sites/page/2/", "regions/israel/israel/", "regions/israel/southern/"]
            (root / "sitemap.xml").write_text("<urlset>" + "".join(
                f"\n  <url>\n    <loc>https://diveatlas.site/{url}</loc>\n  </url>" for url in urls) + "\n</urlset>\n", encoding="utf-8")
            big = {"country": "Israel", "region": "Israel", "path": "/regions/israel/israel/", "sites": [site(32, 35, str(i)) for i in range(3)]}
            small = {"country": "", "region": "Israel", "path": "/regions/israel/", "sites": [site(32, 35, "x")]}
            self.assertEqual(di.write_redirects([big, small], root), {"/regions/israel/": "/regions/israel/israel/"})
            self.assertIn('url=/regions/israel/israel/', (root / "regions/israel/index.html").read_text(encoding="utf-8"))
            self.assertIn('url=/regions/israel/israel/', (root / "regions/israel/sites/page/2/index.html").read_text(encoding="utf-8"))
            self.assertEqual((root / "regions/israel/israel/index.html").read_text(encoding="utf-8"), "page")
            sitemap = (root / "sitemap.xml").read_text(encoding="utf-8")
            self.assertNotIn("/regions/israel/</loc>", sitemap)
            self.assertNotIn("/regions/israel/sites/", sitemap)
            self.assertIn("/regions/israel/israel/</loc>", sitemap)
            self.assertIn("/regions/israel/southern/</loc>", sitemap)

    def test_committed_index_in_step_with_pages(self):
        payload = json.loads((ROOT / "regions" / "destination-index.json").read_text(encoding="utf-8"))
        self.assertEqual(payload["schema"], di.SCHEMA)
        for entry in payload["destinations"].values():
            self.assertTrue((ROOT / "regions" / entry["p"] / "index.html").is_file(), entry["p"])
            self.assertNotIn("Moved: DiveAtlas", (ROOT / "regions" / entry["p"] / "index.html").read_text(encoding="utf-8"))
        for alias, target in payload["aliases"].items():
            self.assertIn(target, payload["destinations"], alias)


if __name__ == "__main__":
    unittest.main()
