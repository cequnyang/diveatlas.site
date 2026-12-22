import json
import math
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

    def test_area_hull_is_padded_short_and_skips_one_spot(self):
        def decode(entry):
            lat, lon, points = round(entry["y"] * 100), round(entry["x"] * 100), []
            for i in range(0, len(entry["h"]), 2):
                lat += entry["h"][i]
                lon += entry["h"][i + 1]
                points.append((lat / 100, lon / 100))
            return points
        ring = [site(10 + 0.5 * math.sin(k / 5), 120 + 0.5 * math.cos(k / 5), str(k)) for k in range(40)]
        groups = [{"country": "A", "region": "B", "path": "/regions/a/b/", "sites": ring},
                  {"country": "A", "region": "C", "path": "/regions/a/c/", "sites": [site(1, 1, "x"), site(1, 1, "y"), site(1.1, 1, "z")]}]
        payload = di.build_index(groups, None)["destinations"]
        entry = payload["a|b"]
        points = decode(entry)
        self.assertLessEqual(len(points), di.HULL_MAX_POINTS)
        self.assertGreaterEqual(len(points), 5)
        # Padded outward: every corner lies beyond the 0.5 degree ring of sites.
        self.assertTrue(all(math.hypot(lat - 10, (lon - 120) * math.cos(math.radians(10))) > 0.5 for lat, lon in points))
        self.assertTrue(all(math.hypot(lat - 10, (lon - 120) * math.cos(math.radians(10))) < 0.75 for lat, lon in points))
        self.assertNotIn("h", payload["a|c"])

    def test_area_hull_crosses_the_antimeridian_and_drops_strays(self):
        sites = [site(-17 + 0.1 * (k % 3), 179.9 + 0.1 * (k % 4) - (360 if k % 2 else 0), str(k)) for k in range(12)]
        sites.append(site(-40, 175, "stray"))
        hull = di.area_hull(sites, (-17.1, 179.95))
        lat, lon = round(-17.1 * 100), round(179.95 * 100)
        for i in range(0, len(hull), 2):
            lat += hull[i]
            lon += hull[i + 1]
            self.assertLess(abs(lon / 100 - 179.95), 1)
            self.assertLess(abs(lat / 100 + 17.1), 1)

    def test_directional_region_names_read_on_their_own(self):
        self.assertEqual(di.display_name("Israel", "Southern"), "Southern Israel")
        self.assertEqual(di.display_name("Egypt", "Red Sea"), "Red Sea")

    def test_a_region_that_repeats_its_country_is_shown_without_it(self):
        shown = {
            ("Philippines", "Philippines Puerto Galera"): "Puerto Galera",
            ("Philippines", "Philippines Anilao"): "Anilao",
            ("Philippines", "Philippines Donsol"): "Donsol",
            ("Philippines", "Philippines Malapascua"): "Malapascua",
            ("Philippines", "Philippines Palawan"): "Palawan",
            ("Philippines", "Philippines Tubbataha Reefs"): "Tubbataha Reefs",
            ("Thailand", "Thailand Similan Islands"): "Similan Islands",
            ("Norway", "Norway Lofoten Islands"): "Lofoten Islands",
            ("Cook Islands", "Cook Islands Rarotonga"): "Rarotonga",
            ("Jordan", "Jordan Aqaba"): "Aqaba",
            ("Jordan", "Jordan Aqaba | Red Sea"): "Aqaba",
            ("Philippines", "Philippines Palawan | Philippines Tubbataha Reefs"): "Palawan | Tubbataha Reefs",
        }
        for (country, region), name in shown.items():
            self.assertEqual(di.display_name(country, region), name, region)

    def test_proper_names_and_names_that_do_not_stand_alone_keep_the_country(self):
        for country, region in [("Belize", "Belize Barrier Reef"), ("Malta", "Malta and Gozo"),
                                ("Kenya", "Kenya Coast"), ("Finland", "Finland Proper")]:
            self.assertEqual(di.display_name(country, region), region)
        # The country alone, a different country's name, and a connector after the country stay as recorded.
        self.assertEqual(di.display_name("Fiji", "Fiji"), "Fiji")
        self.assertEqual(di.display_name("Netherlands", "Bonaire"), "Bonaire")
        self.assertEqual(di.display_name("Malta", "Malta and Comino"), "Malta and Comino")
        self.assertEqual(di.display_name("Philippines", "Philippinesville"), "Philippinesville")
        self.assertEqual(di.display_name("Curaçao", "Curacao Bonaire"), "Bonaire")

    def test_the_index_key_and_page_path_keep_the_recorded_name(self):
        groups = [{"country": "Philippines", "region": "Philippines Puerto Galera", "path": "/regions/philippines/philippines-puerto-galera/",
                   "sites": [site(13.5, 121, "1"), site(13.51, 121.01, "2"), site(13.52, 121.02, "3")]}]
        payload = di.build_index(groups)
        entry = payload["destinations"]["philippines|philippines puerto galera"]
        self.assertEqual((entry["n"], entry["p"]), ("Puerto Galera", "philippines/philippines-puerto-galera"))

    def test_a_shortened_name_that_matches_another_destination_folds_into_the_larger(self):
        long_bohol = {"country": "Philippines", "region": "Philippines Bohol", "path": "/regions/philippines/philippines-bohol/",
                      "sites": [site(9.6 + k / 100, 123.8, f"l{k}") for k in range(5)]}
        bohol = {"country": "Philippines", "region": "Bohol", "path": "/regions/philippines/bohol/",
                 "sites": [site(9.7, 123.9, f"s{k}") for k in range(3)]}
        aqaba = {"country": "Jordan", "region": "Aqaba", "path": "/regions/jordan/aqaba/", "sites": [site(29.5, 35, f"a{k}") for k in range(4)]}
        long_aqaba = {"country": "Jordan", "region": "Jordan Aqaba", "path": "/regions/jordan/jordan-aqaba/", "sites": [site(29.4, 35, f"j{k}") for k in range(2)]}
        red_sea = {"country": "Jordan", "region": "Jordan Aqaba | Red Sea", "path": "/regions/jordan/jordan-aqaba-red-sea/", "sites": [site(29.3, 35, f"r{k}") for k in range(3)]}
        payload = di.build_index([long_bohol, bohol, aqaba, long_aqaba, red_sea])
        self.assertEqual(sorted(payload["destinations"]), ["jordan|aqaba", "philippines|philippines bohol"])
        self.assertEqual(payload["destinations"]["philippines|philippines bohol"]["s"], 8)
        # "Jordan Aqaba | Red Sea" is an explicit fold (EXPLICIT_FOLDS), not a pipe rule: Aqaba has 4 + 2 + 3 sites.
        self.assertEqual(payload["destinations"]["jordan|aqaba"]["s"], 9)
        # The smaller page redirects to the larger one; the recorded-name keys still find it.
        self.assertEqual(payload["aliases"], {"philippines|bohol": "philippines|philippines bohol", "jordan|jordan aqaba": "jordan|aqaba",
                                              "jordan|jordan aqaba red sea": "jordan|aqaba"})
        self.assertEqual(di.redirects([long_bohol, bohol, aqaba, long_aqaba, red_sea]),
                         {"/regions/philippines/bohol/": "/regions/philippines/philippines-bohol/",
                          "/regions/jordan/jordan-aqaba/": "/regions/jordan/aqaba/",
                          "/regions/jordan/jordan-aqaba-red-sea/": "/regions/jordan/aqaba/"})

    def test_other_combined_names_are_not_folded_by_their_pipe(self):
        gili = {"country": "Indonesia", "region": "Gili Islands | Lombok", "path": "/regions/indonesia/gili-islands-lombok/", "sites": [site(-8.35, 116.05, f"g{k}") for k in range(3)]}
        lombok = {"country": "Indonesia", "region": "Lombok", "path": "/regions/indonesia/lombok/", "sites": [site(-8.5, 116.3, f"l{k}") for k in range(3)]}
        payload = di.build_index([gili, lombok])
        self.assertEqual(sorted(payload["destinations"]), ["indonesia|gili islands lombok", "indonesia|lombok"])
        self.assertEqual(payload["aliases"], {})

    def test_the_cross_country_fold_by_recorded_name_still_works_with_shown_names(self):
        main = {"country": "Cook Islands", "region": "Cook Islands Rarotonga", "path": "/regions/cook-islands/cook-islands-rarotonga/",
                "sites": [site(-21.2, -159.8, f"c{k}") for k in range(4)]}
        other = {"country": "New Zealand", "region": "Cook Islands Rarotonga", "path": "/regions/new-zealand/cook-islands-rarotonga/",
                 "sites": [site(-21.25, -159.8, f"n{k}") for k in range(2)]}
        payload = di.build_index([main, other])
        self.assertEqual(list(payload["destinations"]), ["cook islands|cook islands rarotonga"])
        self.assertEqual(payload["destinations"]["cook islands|cook islands rarotonga"]["n"], "Rarotonga")
        self.assertEqual(payload["aliases"], {"new zealand|cook islands rarotonga": "cook islands|cook islands rarotonga"})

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
