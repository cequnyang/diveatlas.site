import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import best_diving_pages as bd
from tools import destination_index, destination_scores

WINTER = [90, 92, 88, 80, 72, 60, 55, 55, 60, 70, 84, 90]  # best Nov-Mar
SUMMER = [60, 60, 60, 70, 80, 90, 95, 96, 90, 70, 60, 60]  # best Jun-Sep


def group(region="Alpha"):
    sites = [{"site_id": f"{region}-{i}", "name": f"{region} Site {i}", "slug": f"{region.lower()}-{i}",
              "lat": 1.0 + i * 0.001, "lon": 2.0} for i in range(3)]
    return {"path": f"/regions/testland/{region.lower()}/", "region": region, "country": "Testland", "sites": sites}


def scores_file(directory, target, monthly):
    path = Path(directory) / "scores.json"
    path.write_text(json.dumps({"schema": "site-scores-v1", "thresholds": {"excellent": 85, "good": 70},
                                "sites": {s["site_id"]: [s["lat"], s["lon"], *monthly] for s in target["sites"]}}),
                    encoding="utf-8")
    return path


def mask(months):
    return sum(1 << month for month in months)


class DestinationScoreTests(unittest.TestCase):
    def committed(self, target):
        ratings = {s["site_id"]: [s["lat"], s["lon"], *WINTER] for s in target["sites"]}
        index = destination_index.build_index([target], None, ratings, bd.MIN_RATED_SITES, bd.PEAK_MARGIN,
                                              bd._site_scores)
        index["destinations"]["testland|alpha"]["sp"] = ["kept-species"]
        return index

    def write(self, directory, target, monthly):
        root = Path(directory) / "root"
        (root / "regions").mkdir(parents=True)
        (root / destination_scores.INDEX).write_text(json.dumps(self.committed(target)), encoding="utf-8")
        photos = {target["path"]: {"src": "https://assets.diveatlas.site/x.webp"}}
        with patch.object(bd, "published_groups", return_value=[target]), \
                patch.object(bd, "ranking_inputs", return_value=([target], photos)):
            return destination_scores.write(scores_file(directory, target, monthly), Path(directory) / "work", root)

    def test_pages_and_best_months_follow_the_recomputed_scores_not_the_committed_ones(self):
        target = group()
        with tempfile.TemporaryDirectory() as directory:
            files = self.write(directory, target, SUMMER)
            self.assertEqual(len(files), 14)
            entry = json.loads(files[destination_scores.INDEX].read_text(encoding="utf-8"))["destinations"]["testland|alpha"]
            july = files[Path("best-diving/july/index.html")].read_text(encoding="utf-8")
            january = files[Path("best-diving/january/index.html")].read_text(encoding="utf-8")
        self.assertEqual(entry["m"], mask([6, 7]))  # committed: Nov-Mar
        self.assertEqual(entry["sp"], ["kept-species"])
        self.assertIn("<strong>95</strong>/100 <span>Excellent in July</span>", july)
        self.assertEqual(re.findall(r'best-diving-site-score">(\d+)<', july), ["95", "95", "95"])
        self.assertNotIn('class="best-diving-entry"', january)

    def test_a_site_without_any_score_is_not_counted_as_rated(self):
        target = group()
        with tempfile.TemporaryDirectory() as directory:
            path = scores_file(directory, target, SUMMER)
            payload = json.loads(path.read_text(encoding="utf-8"))
            payload["sites"]["unscored"] = [1.0, 2.0, *[None] * 12]
            path.write_text(json.dumps(payload), encoding="utf-8")
            ratings, _ = bd.load_ratings(path)
        self.assertEqual(sorted(ratings), [s["site_id"] for s in target["sites"]])

    def test_a_destination_without_a_season_loses_its_committed_best_months(self):
        target = group()
        with tempfile.TemporaryDirectory() as directory:
            files = self.write(directory, target, [80] * 12)
            entry = json.loads(files[destination_scores.INDEX].read_text(encoding="utf-8"))["destinations"]["testland|alpha"]
        self.assertNotIn("m", entry)

    def test_an_index_that_does_not_match_the_site_data_stops_the_build(self):
        with self.assertRaisesRegex(SystemExit, "does not match the site data"):
            destination_scores.refresh_index(self.committed(group()), [group("Bravo")], {})

    def test_a_missing_or_foreign_scores_file_stops_instead_of_using_committed_ratings(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(FileNotFoundError):
                bd.load_ratings(Path(directory) / "absent.json")
            other = Path(directory) / "other.json"
            other.write_text(json.dumps({"schema": bd.RATINGS_SCHEMA, "sites": {}, "thresholds": {}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unsupported"):
                bd.load_ratings(other)


if __name__ == "__main__":
    unittest.main()
