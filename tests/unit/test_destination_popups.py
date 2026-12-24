import json
import unittest

from tools import destination_index, destination_popups

ROOT = destination_popups.ROOT


class DestinationPopupDataTest(unittest.TestCase):
    def test_files_match_the_guide_pages_ratings_and_index(self):
        changed = destination_popups.stale(destination_popups.build())
        self.assertEqual(changed, [], "Run: python tools/destination_popups.py")

    def test_every_destination_has_a_photo_and_credited_sites(self):
        index = json.loads((ROOT / "regions/destination-index.json").read_text(encoding="utf-8"))
        files = {path.name for path in (ROOT / destination_popups.OUTPUT).glob("*.json")}
        self.assertEqual(files, {destination_popups.file_name(e["p"]) for e in index["destinations"].values()})
        for name in sorted(files):
            data = json.loads((ROOT / destination_popups.OUTPUT / name).read_text(encoding="utf-8"))
            self.assertTrue(data["hero"]["src"] and data["hero"]["credit"], name)
            self.assertTrue(data["sites"], name)
            for site in data["sites"]:
                self.assertTrue(site["id"] and site["src"] and site["credit"], name)


class BestMonthsTest(unittest.TestCase):
    """The rule of js/site-months.js, which the popup's bar is shaded by."""

    def test_months_within_two_points_of_the_best(self):
        self.assertEqual(destination_index.best_month_mask([90, 88, 87] + [70] * 9), 0b011)

    def test_a_year_within_four_points_has_no_best_months(self):
        self.assertEqual(destination_index.best_month_mask([90] * 11 + [86]), 0)
        self.assertNotEqual(destination_index.best_month_mask([90] * 11 + [85]), 0)

    def test_scores_need_three_rated_sites_or_all_of_them(self):
        score_of = lambda site, ratings: ratings.get(site)
        ratings = {"a": [10] * 12, "b": [21] * 12}
        self.assertIsNone(destination_index.month_scores(["a", "b", "c", "d"], ratings, 3, score_of))
        self.assertEqual(destination_index.month_scores(["a", "b"], ratings, 3, score_of), [16] * 12)


if __name__ == "__main__":
    unittest.main()
