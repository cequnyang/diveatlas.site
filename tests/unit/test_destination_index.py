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

    def test_duplicate_keys_rejected(self):
        group = {"country": "A", "region": "B", "path": "/regions/a/b/", "sites": [site(1, 1, "1")]}
        with self.assertRaises(ValueError):
            di.build_index([group, dict(group, region="b")], None)

    def test_committed_index_in_step_with_pages(self):
        payload = json.loads((ROOT / "regions" / "destination-index.json").read_text(encoding="utf-8"))
        self.assertEqual(payload["schema"], di.SCHEMA)
        for entry in payload["destinations"].values():
            self.assertTrue((ROOT / "regions" / entry["p"] / "index.html").is_file(), entry["p"])


if __name__ == "__main__":
    unittest.main()
