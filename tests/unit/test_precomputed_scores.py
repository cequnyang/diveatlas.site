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
INPUTS = "0123456789abcdef"


def scores_file(directory: Path, entry, *, version="sha256-new") -> Path:
    path = directory / "scores.json"
    path.write_text(json.dumps({"schema": "site-scores-v1", "outlookDataVersion": version, "scoringVersion": "dive-experience-v5",
                                "thresholds": THRESHOLDS, "sites": {SITE_ID: entry}}), encoding="utf-8")
    return path


class CardDataTest(unittest.TestCase):
    def install(self, entry, markup=None):
        with tempfile.TemporaryDirectory() as directory:
            ratings = extras.MonthlyRatings(Path(directory), scores_file(Path(directory), entry), inputs_version=INPUTS)
            return ratings.install(markup or page())

    def test_the_card_carries_the_twelve_scores_and_the_data_they_came_from(self):
        markup = self.install([2.9498, 73.5228, *YEAR])
        self.assertIn('data-rating-months="70,71,72,73,74,75,76,77,78,79,80,81"', markup)
        self.assertIn('data-rating-data-version="sha256-new" data-rating-scoring-version="dive-experience-v5" '
                      f'data-rating-inputs-version="{INPUTS}" data-rating-thresholds="85,70,55"', markup)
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
            committed = Path(directory) / "datasets" / "site-months" / "00.json"
            committed.parent.mkdir(parents=True)
            committed.write_text(json.dumps({"inputsVersion": INPUTS}), encoding="utf-8")
            markup = extras.MonthlyRatings(Path(directory)).install(page())
        self.assertIn('data-rating-data-version="sha256-test"', markup)
        self.assertIn(f'data-rating-inputs-version="{INPUTS}"', markup)

    def test_without_the_stamp_of_the_scoring_code_the_card_carries_nothing(self):
        with tempfile.TemporaryDirectory() as directory:
            ratings = extras.MonthlyRatings(Path(directory), scores_file(Path(directory), [2.9498, 73.5228, *YEAR]), inputs_version="")
            original = page()
            self.assertNotIn("data-rating-months", ratings.install(original))

    def test_an_unknown_scores_schema_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scores.json"
            path.write_text('{"schema": "other"}', encoding="utf-8")
            with self.assertRaises(ValueError):
                extras.MonthlyRatings(Path(directory), path)



import hashlib

from tools import script_versions
from tools.script_versions import ScriptVersions


def differences(values):
    previous, result = 0, []
    for value in values:
        result.append(None if value is None else value - previous)
        previous = previous if value is None else value
    return result


def shard(version="sha256-new", inputs=INPUTS, sites=None, none=None, coordinates=None):
    return {"schema": "site-months-v1", "outlookDataVersion": version, "scoringVersion": "dive-experience-v5", "inputsVersion": inputs,
            "thresholds": THRESHOLDS, "scales": [0.01, 0.5, 0.01], "sites": sites or {}, "none": none or [],
            "coordinates": coordinates or {}}


def source_tree(root: Path, *, detail_refs=True):
    (root / "js").mkdir(parents=True)
    (root / "js" / "dive-site-rating-card.js").write_text(
        "const MONTHS_SCRIPT = '/js/site-months.js?v=" + "0" * 16 + "';\nconst INPUTS_VERSION = '" + "0" * 16 + "';\n", encoding="utf-8")
    (root / "js" / "site-season.js").write_text("const MONTHS_SCRIPT = '/js/site-months.js?v=" + "0" * 16 + "';\n", encoding="utf-8")
    (root / "js" / "site-score-precomputed.js").write_text("// helper\n", encoding="utf-8")
    (root / "js" / "dive-site-detail.js").write_text(
        ("loadScript('/js/site-score-precomputed.js?v=1'); const src = '/js/dive-site-rating-card.js?v=33';\n" if detail_refs else "// none\n"),
        encoding="utf-8")


class ScriptVersionsTest(unittest.TestCase):
    def versions(self, **options):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_tree(root)
            return ScriptVersions(root, shard_version=options.get("shards", "1" * 16), inputs_version=options.get("inputs", INPUTS))

    def test_each_reference_names_the_hash_of_the_deployed_text(self):
        versions = self.versions()
        page = '<script src="/js/dive-site-rating-card.js?v=33"></script><link href="/js/site-season.js?v=2">'
        rewritten = versions.rewrite(page)
        self.assertIn(f"/js/dive-site-rating-card.js?v={versions.hashes[script_versions.CARD]}", rewritten)
        self.assertIn(f"/js/site-season.js?v={versions.hashes[script_versions.SEASON]}", rewritten)
        self.assertEqual(versions.rewrite(rewritten), rewritten)

    def test_the_card_and_season_scripts_carry_the_shards_hash_and_the_stamp(self):
        versions = self.versions()
        self.assertIn("/js/site-months.js?v=" + "1" * 16, versions.texts[script_versions.CARD])
        self.assertIn(f"INPUTS_VERSION = '{INPUTS}'", versions.texts[script_versions.CARD])
        self.assertIn("/js/site-months.js?v=" + "1" * 16, versions.texts[script_versions.SEASON])

    def test_other_shards_or_another_stamp_change_the_scripts_version_and_so_their_reference(self):
        base = self.versions().hashes
        for options in ({"shards": "2" * 16}, {"inputs": "fedcba9876543210"}):
            changed = self.versions(**options).hashes
            self.assertNotEqual(changed[script_versions.CARD], base[script_versions.CARD], options)
        # The shards change the season script too; the stamp does not (it is not in it).
        self.assertNotEqual(self.versions(shards="2" * 16).hashes[script_versions.SEASON], base[script_versions.SEASON])

    def test_the_detail_script_follows_the_card_it_names(self):
        base = self.versions()
        changed = self.versions(inputs="fedcba9876543210")
        self.assertIn(f"/js/dive-site-rating-card.js?v={changed.hashes[script_versions.CARD]}", changed.texts[script_versions.DETAIL])
        self.assertNotEqual(changed.hashes[script_versions.DETAIL], base.hashes[script_versions.DETAIL])

    def test_a_script_without_its_line_stops_the_build(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_tree(root)
            (root / "js" / "dive-site-rating-card.js").write_text("const MONTHS_SCRIPT = 'x';\n", encoding="utf-8")
            with self.assertRaises(SystemExit):
                ScriptVersions(root, shard_version="1" * 16, inputs_version=INPUTS)


def output_tree(output: Path, *, inputs=INPUTS, shard_inputs=INPUTS, card_months=",".join(map(str, YEAR)), cards=1, with_attributes=True,
                structure_changed=False, page_ref=None):
    """A built output in miniature: shards, scripts, dive-site.html and `cards` pages with a rating card."""
    key = SITE_ID[:13]
    shard_dir = output / "datasets" / "site-months"
    shard_dir.mkdir(parents=True)
    for index in range(256):
        name = f"{index:02x}"
        content = shard(inputs=shard_inputs, **({"sites": {key: differences(YEAR) + [None] * 36}, "coordinates": {key: [2949800, 73522800]}}
                                               if name == SITE_ID[:2] else {}))
        (shard_dir / f"{name}.json").write_text(json.dumps(content) + "\n", encoding="utf-8")
    digest = hashlib.sha256()
    for path in sorted(shard_dir.glob("*.json")):
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    shard_version = digest.hexdigest()[:16]
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        source_tree(root)
        versions = ScriptVersions(root, shard_version=shard_version, inputs_version=inputs)
    (output / "js").mkdir(exist_ok=True)
    (output / "js" / "site-months.js").write_text(f"const DATA_VERSION = '?v={shard_version}';\n", encoding="utf-8")
    versions.install(output)
    (output / "js" / "site-score-precomputed.js").write_text(versions.texts[script_versions.HELPER], encoding="utf-8")
    (output / "dive-site.html").write_text(versions.rewrite(
        '<link rel="preload" href="/js/dive-site-rating-card.js?v=33"><script src="/js/site-season.js?v=2"></script>'), encoding="utf-8")
    card_ref = page_ref or versions.hashes[script_versions.CARD]
    for number in range(cards):
        page_dir = output / "dive-sites" / f"reef-{number}"
        page_dir.mkdir(parents=True)
        site_id = SITE_ID if number == 0 else f"{number:08x}" + SITE_ID[8:]
        attributes = (f'data-rating-lat="2.949800" data-rating-lng="73.522800" data-rating-months="{card_months}" '
                      f'data-rating-data-version="sha256-new" data-rating-scoring-version="dive-experience-v5" '
                      f'data-rating-inputs-version="{INPUTS}" data-rating-thresholds="85,70,55"' if with_attributes else "")
        rating_class = "site-photo-gallery-rating" if not structure_changed else "site-photo-gallery-rating site-photo-gallery-rating--new"
        (page_dir / "index.html").write_text(
            f'<script src="/js/dive-site-rating-card.js?v={card_ref}"></script><main class="detail-page" data-site-id="{site_id}">'
            f'<section class="{rating_class}" {attributes}></section></main>', encoding="utf-8")
    return versions


class VerifyTest(unittest.TestCase):
    def verify(self, **options):
        require = options.pop("require_every_page", False)
        with tempfile.TemporaryDirectory() as directory:
            output_tree(Path(directory), **options)
            return verify_precomputed_scores(Path(directory), require_every_page=require)

    def test_a_consistent_output_verifies(self):
        result = self.verify()
        self.assertEqual((result["pagesWithRatingCard"], result["pagesWithScores"]), (1, 1))

    def test_a_page_with_other_scores_than_its_shard_fails(self):
        with self.assertRaisesRegex(ValueError, "different scores than its shard"):
            self.verify(card_months="70,71,72,73,74,75,76,77,78,79,80,82")

    def test_a_page_stamped_by_other_scoring_code_than_the_shards_fails(self):
        with self.assertRaisesRegex(ValueError, "expects scores computed by"):
            self.verify(shard_inputs="fedcba9876543210")

    def test_a_card_script_stamped_for_other_scoring_code_than_the_shards_fails(self):
        with self.assertRaisesRegex(ValueError, "expects scores computed by"):
            self.verify(inputs="fedcba9876543210")

    def test_a_page_that_loads_an_old_card_script_fails(self):
        with self.assertRaisesRegex(ValueError, "loads /js/dive-site-rating-card.js"):
            self.verify(page_ref="33")

    def test_a_changed_page_structure_is_an_error_not_a_pass_with_nothing_checked(self):
        with self.assertRaisesRegex(ValueError, "0 of 1 pages"):
            self.verify(structure_changed=True)

    def test_a_deployment_build_needs_scores_on_every_card(self):
        with self.assertRaisesRegex(ValueError, "without its precomputed scores"):
            self.verify(with_attributes=False, require_every_page=True)

    def test_a_build_with_no_cards_at_all_fails(self):
        with self.assertRaisesRegex(ValueError, "0 of 0 pages"):
            self.verify(cards=0)

    def test_shards_stamped_differently_from_each_other_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            output_tree(output)
            odd = output / "datasets" / "site-months" / "ff.json"
            data = json.loads(odd.read_text(encoding="utf-8"))
            data["inputsVersion"] = "fedcba9876543210"
            odd.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "more than one data version"):
                verify_precomputed_scores(output)


class InstallTest(unittest.TestCase):
    def test_installing_names_the_shards_in_the_loader(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "out"
            (output / "js").mkdir(parents=True)
            (output / "js" / "site-months.js").write_text("const DATA_VERSION = '?v=" + "0" * 16 + "';\n", encoding="utf-8")
            work = Path(directory) / "work"
            (work / "site-months").mkdir(parents=True)
            for index in range(256):
                (work / "site-months" / f"{index:02x}.json").write_text("{}", encoding="utf-8")
            precomputed_scores.PrecomputedScores(work, {"shardVersion": "a" * 16, "inputsVersion": INPUTS}).install(output)
            self.assertIn("?v=" + "a" * 16, (output / "js" / "site-months.js").read_text(encoding="utf-8"))

    def test_a_missing_shard_file_stops_the_install(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory) / "work"
            (work / "site-months").mkdir(parents=True)
            with self.assertRaises(SystemExit):
                precomputed_scores.PrecomputedScores(work, {"shardVersion": "0" * 16}).install(Path(directory) / "out")


if __name__ == "__main__":
    unittest.main()
