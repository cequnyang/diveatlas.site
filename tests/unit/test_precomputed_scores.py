import json
import re
import tempfile
import unittest
from pathlib import Path

from tests.unit.test_detail_page_extras import SITE_ID, THRESHOLDS, page
from tools import detail_page_extras as extras
from tools import precomputed_scores
from tools.verify_pages_build import verify_precomputed_scores

YEAR = [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81]


def scores_file(directory: Path, entry, *, version="sha256-new") -> Path:
    path = directory / "scores.json"
    path.write_text(json.dumps({"schema": "site-scores-v1", "outlookDataVersion": version, "scoringVersion": "dive-experience-v5",
                                "thresholds": THRESHOLDS, "sites": {SITE_ID: entry}}), encoding="utf-8")
    return path


class CardDataTest(unittest.TestCase):
    def install(self, entry, markup=None):
        with tempfile.TemporaryDirectory() as directory:
            ratings = extras.MonthlyRatings(Path(directory), scores_file(Path(directory), entry))
            return ratings.install(markup or page())

    def test_the_card_carries_the_twelve_scores_and_the_data_they_came_from(self):
        markup = self.install([2.9498, 73.5228, *YEAR])
        self.assertIn('data-rating-months="70,71,72,73,74,75,76,77,78,79,80,81"', markup)
        self.assertIn('data-rating-data-version="sha256-new" data-rating-scoring-version="dive-experience-v5" '
                      'data-rating-thresholds="85,70,55"', markup)
        self.assertIn("season-section", markup)
        self.assertIn('data-rating-lat="2.949800" data-rating-lng="73.522800" data-rating-months=', markup)

    def test_a_missing_month_is_written_empty(self):
        markup = self.install([2.9498, 73.5228, None, *YEAR[1:11], None])
        self.assertIn('data-rating-months=",71,72,73,74,75,76,77,78,79,80,"', markup)

    def test_a_site_with_no_score_says_so_on_the_card_and_gets_no_section(self):
        markup = self.install([2.9498, 73.5228, *([None] * 12)])
        self.assertIn('data-rating-months=",,,,,,,,,,,"', markup)
        self.assertNotIn("season-section", markup)

    def test_a_page_whose_coordinates_moved_carries_nothing(self):
        original = page(lat="2.959800")
        self.assertEqual(self.install([2.9498, 73.5228, *YEAR], original), original)

    def test_a_second_run_changes_nothing(self):
        once = self.install([2.9498, 73.5228, *YEAR])
        self.assertEqual(self.install([2.9498, 73.5228, *YEAR], once), once)

    def test_the_committed_ratings_also_label_the_card(self):
        with tempfile.TemporaryDirectory() as directory:
            import gzip
            path = Path(directory) / extras.MONTHLY_RATINGS
            path.parent.mkdir(parents=True)
            path.write_bytes(gzip.compress(json.dumps({
                "schema": extras.MONTHLY_RATINGS_SCHEMA, "outlookDataVersion": "sha256-test", "scoringVersion": "dive-experience-v5",
                "thresholds": THRESHOLDS, "sites": {SITE_ID: [2.9498, 73.5228, *YEAR]}}).encode("utf-8")))
            markup = extras.MonthlyRatings(Path(directory)).install(page())
        self.assertIn('data-rating-data-version="sha256-test"', markup)

    def test_an_unknown_scores_schema_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scores.json"
            path.write_text('{"schema": "other"}', encoding="utf-8")
            with self.assertRaises(ValueError):
                extras.MonthlyRatings(Path(directory), path)


def shard(version="sha256-new", sites=None, none=None, coordinates=None):
    return {"schema": "site-months-v1", "outlookDataVersion": version, "scoringVersion": "dive-experience-v5",
            "thresholds": THRESHOLDS, "scales": [0.01, 0.5, 0.01], "sites": sites or {}, "none": none or [],
            "coordinates": coordinates or {}}


def differences(values):
    previous, result = 0, []
    for value in values:
        result.append(None if value is None else value - previous)
        previous = previous if value is None else value
    return result


class InstallAndVerifyTest(unittest.TestCase):
    def output(self, directory: Path, *, card_months=",".join(map(str, YEAR)), version="sha256-new", shard_version="sha256-new"):
        key = SITE_ID[:13]
        for index in range(256):
            name = f"{index:02x}"
            content = shard(shard_version if name != SITE_ID[:2] else version, **(
                {"sites": {key: differences(YEAR) + [None] * 36}, "coordinates": {key: [2949800, 73522800]}}
                if name == SITE_ID[:2] else {}))
            (directory / "datasets" / "site-months").mkdir(parents=True, exist_ok=True)
            (directory / "datasets" / "site-months" / f"{name}.json").write_text(json.dumps(content) + "\n", encoding="utf-8")
        text = ("const DATA_VERSION = '?v=" + "0" * 16 + "';\nconst MONTHS_SCRIPT = '/js/site-months.js?v=" + "0" * 16 + "';\n")
        for relative in ("js/site-months.js", "js/site-season.js", "js/dive-site-rating-card.js"):
            (directory / relative).parent.mkdir(parents=True, exist_ok=True)
            (directory / relative).write_text(text, encoding="utf-8")
        (directory / "dive-sites" / "reef").mkdir(parents=True)
        (directory / "dive-sites" / "reef" / "index.html").write_text(
            f'<main class="detail-page" data-site-id="{SITE_ID}"><section class="site-photo-gallery-rating" '
            f'data-rating-lat="2.949800" data-rating-lng="73.522800" data-rating-months="{card_months}" '
            'data-rating-data-version="sha256-new" data-rating-scoring-version="dive-experience-v5" '
            'data-rating-thresholds="85,70,55"></section></main>', encoding="utf-8")

    def install_then_verify(self, **options):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            self.output(output, **options)
            # Pretend the build computed these shards: copy them to a work folder, as precompute does.
            work = output.parent / (output.name + "-work")
            (work / "site-months").mkdir(parents=True)
            for shard_file in (output / "datasets" / "site-months").glob("*.json"):
                (work / "site-months" / shard_file.name).write_bytes(shard_file.read_bytes())
            import hashlib
            digest = hashlib.sha256()
            for shard_file in sorted((work / "site-months").glob("*.json")):
                digest.update(shard_file.name.encode())
                digest.update(shard_file.read_bytes())
            version = digest.hexdigest()[:16]
            precomputed_scores.PrecomputedScores(work, {"shardVersion": version}).install(output)
            for relative in ("js/site-months.js", "js/site-season.js", "js/dive-site-rating-card.js"):
                self.assertIn(version, (output / relative).read_text(encoding="utf-8"))
            return verify_precomputed_scores(output)

    def test_the_installed_shards_and_a_matching_page_verify(self):
        self.assertEqual(self.install_then_verify()["pagesWithScores"], 1)

    def test_a_page_with_other_scores_than_its_shard_fails(self):
        with self.assertRaisesRegex(ValueError, "different scores than its shard"):
            self.install_then_verify(card_months="70,71,72,73,74,75,76,77,78,79,80,82")

    def test_shards_from_two_data_versions_fail(self):
        with self.assertRaisesRegex(ValueError, "more than one data version"):
            self.install_then_verify(shard_version="sha256-old")

    def test_a_page_from_other_data_than_its_shards_fails(self):
        with self.assertRaisesRegex(ValueError, "carries scores from"):
            self.page_from_other_data()

    def page_from_other_data(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            self.output(output)
            page_file = output / "dive-sites" / "reef" / "index.html"
            page_file.write_text(page_file.read_text(encoding="utf-8").replace('"sha256-new"', '"sha256-older"', 1), encoding="utf-8")
            work = output.parent / (output.name + "-work2")
            (work / "site-months").mkdir(parents=True)
            import hashlib
            digest = hashlib.sha256()
            for shard_file in sorted((output / "datasets" / "site-months").glob("*.json")):
                (work / "site-months" / shard_file.name).write_bytes(shard_file.read_bytes())
                digest.update(shard_file.name.encode())
                digest.update(shard_file.read_bytes())
            precomputed_scores.PrecomputedScores(work, {"shardVersion": digest.hexdigest()[:16]}).install(output)
            verify_precomputed_scores(output)

    def test_a_missing_shard_file_stops_the_install(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory) / "work"
            (work / "site-months").mkdir(parents=True)
            with self.assertRaises(SystemExit):
                precomputed_scores.PrecomputedScores(work, {"shardVersion": "0" * 16}).install(Path(directory) / "out")


if __name__ == "__main__":
    unittest.main()
