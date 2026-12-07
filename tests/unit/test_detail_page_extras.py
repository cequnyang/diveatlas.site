import gzip
import json
import tempfile
import unittest
from pathlib import Path

from tools import detail_page_extras as extras


SITE_ID = "647473c3-216f-491f-80a8-3377db471342"
ALIAS_ID = "11111111-2222-4333-8444-555555555555"
THRESHOLDS = {"excellent": 85, "good": 70, "fair": 55}
CANDIDATES = "recommendation-candidates-0123456789ab.json"


def page(*, lat="2.949800", lng="73.522800", nearby=extras.EMPTY_NEARBY, members=""):
    member_attr = f' data-identity-members="{members}"' if members else ""
    return (
        '<!doctype html><html><head><title>1000 Rocks</title>'
        '<link rel="stylesheet" href="/assets/seo.css?v=183"></head><body>'
        # prepare_pages adds id="detailPage" before these steps run.
        f'<main id="detailPage" class="detail-page has-photo" data-site-id="{SITE_ID}"{member_attr}>'
        f'<section class="site-photo-gallery-rating" data-rating-lat="{lat}" data-rating-lng="{lng}" aria-label="diveAtlas Rating">'
        '</section>'
        '<section class="detail-section facts-section" aria-label="Dive details"></section>'
        '<section class="detail-section source-section" aria-labelledby="sources-heading"></section>'
        '</main><aside class="site-recommendations"><div data-recommendation-content>'
        f'{nearby}'
        f'<section class="site-recommendations__group" data-recommendation-group="rating"><ul '
        f'data-recommendation-rating-candidates-src="/dive-sites/{CANDIDATES}"></ul></section>'
        '</div></aside></body></html>'
    )


def candidate(site_id, name, lat, lon, **extra):
    return {"site_id": site_id, "name": name, "slug": name.lower().replace(" ", "-"),
            "detail_url": f"/dive-sites/{name.lower().replace(' ', '-')}/", "region": "", "lat": lat, "lon": lon,
            "photo": "", "photo_credit": "", "features": ["Reef"], **extra}


class MonthRangesTest(unittest.TestCase):
    def test_names_runs_and_wraps_december_into_january(self):
        self.assertEqual(extras.month_ranges([3, 4, 5]), "March–May")
        self.assertEqual(extras.month_ranges([1, 2, 12]), "December–February")
        self.assertEqual(extras.month_ranges([6, 9, 11]), "June, September and November")
        self.assertEqual(extras.month_ranges([1, 3, 4]), "January and March–April")
        self.assertEqual(extras.month_ranges(list(range(1, 13))), "all year")


class SeasonSummaryTest(unittest.TestCase):
    def test_names_best_and_lowest_months(self):
        scores = [72, 72, 75, 76, 78, 79, 77, 74, 79, 76, 78, 73]
        summary = extras.season_summary(scores, THRESHOLDS)
        self.assertIn("<strong>May–July, September and November</strong>", summary)
        self.assertIn("up to 79/100, Good", summary)
        self.assertIn("Lowest rated: January–February (72/100, Good)", summary)

    def test_flat_year_is_described_as_year_round(self):
        summary = extras.season_summary([88, 89, 88, 88, 89, 90, 89, 88, 88, 89, 90, 90], THRESHOLDS)
        self.assertIn("about the same all year: 88–90/100 (Excellent)", summary)

    def test_missing_months_are_ignored_and_rendered_as_unrated(self):
        scores = [None, 50, 60, 70, 86, None, None, None, None, None, None, None]
        self.assertIn("Lowest rated: February (50/100, Challenging)", extras.season_summary(scores, THRESHOLDS))
        section = extras.season_section(scores, THRESHOLDS)
        self.assertEqual(section.count('class="season-month '), 12)
        self.assertIn("season-month--none", section)
        self.assertIn("season-month--excellent", section)

    def test_section_carries_summary_facts_for_translation(self):
        section = extras.season_section([72, 72, 75, 76, 78, 79, 77, 74, 79, 76, 78, 73], THRESHOLDS)
        for attribute in ('data-season-peak="79"', 'data-season-low="72"', 'data-season-peak-label="good"',
                          'data-season-low-label="good"', 'data-season-best="5,6,7,9,11"',
                          'data-season-worst="1,2"', 'data-season-flat="0"'):
            self.assertIn(attribute, section)
        flat = extras.season_section([88, 89, 88, 88, 89, 90, 89, 88, 88, 89, 90, 90], THRESHOLDS)
        self.assertIn('data-season-flat="1"', flat)


class MonthlyRatingsTest(unittest.TestCase):
    def ratings(self, root: Path, entry):
        path = root / extras.MONTHLY_RATINGS
        path.parent.mkdir(parents=True)
        path.write_bytes(gzip.compress(json.dumps({
            "schema": extras.MONTHLY_RATINGS_SCHEMA, "outlookDataVersion": "sha256-test",
            "thresholds": THRESHOLDS, "sites": {SITE_ID: entry},
        }).encode("utf-8")))
        return extras.MonthlyRatings(root)

    def test_inserts_section_before_sources_and_links_stylesheet_once(self):
        with tempfile.TemporaryDirectory() as directory:
            ratings = self.ratings(Path(directory), [2.9498, 73.5228, *range(70, 82)])
            markup = ratings.install(page())
            self.assertLess(markup.index("season-section"), markup.index("source-section"))
            self.assertGreater(markup.index("season-section"), markup.index("facts-section"))
            self.assertEqual(markup.count(extras.SEASON_STYLESHEET), 1)
            self.assertEqual(ratings.install(markup), markup)
            self.assertEqual(ratings.installed, 1)

    def test_skips_page_whose_coordinates_moved(self):
        with tempfile.TemporaryDirectory() as directory:
            ratings = self.ratings(Path(directory), [2.9498, 73.5228, *range(70, 82)])
            original = page(lat="2.959800")
            self.assertEqual(ratings.install(original), original)

    def test_missing_dataset_leaves_pages_unchanged(self):
        with tempfile.TemporaryDirectory() as directory:
            original = page()
            self.assertEqual(extras.MonthlyRatings(Path(directory)).install(original), original)

    def test_rejects_unknown_schema(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / extras.MONTHLY_RATINGS
            path.parent.mkdir(parents=True)
            path.write_bytes(gzip.compress(b'{"schema":"other"}'))
            with self.assertRaises(ValueError):
                extras.MonthlyRatings(Path(directory))


class NearbyFallbackTest(unittest.TestCase):
    def fallback(self, root: Path, candidates):
        (root / "dive-sites").mkdir()
        (root / "dive-sites" / CANDIDATES).write_text(json.dumps(candidates), encoding="utf-8")
        return extras.NearbyFallback(root)

    def test_fills_empty_nearby_with_closest_sites_within_radius(self):
        with tempfile.TemporaryDirectory() as directory:
            fallback = self.fallback(Path(directory), [
                candidate(SITE_ID, "1000 Rocks", 2.9498, 73.5228),
                candidate(ALIAS_ID, "Alias Rocks", 2.9499, 73.5229),
                candidate("a0000000-0000-4000-8000-000000000001", "Far Reef", 3.9, 73.5),
                candidate("a0000000-0000-4000-8000-000000000002", "Big Cave", 2.96, 73.53),
                candidate("a0000000-0000-4000-8000-000000000003", "Pink Wall", 2.98, 73.52),
                candidate("a0000000-0000-4000-8000-000000000004", "Third Rock", 3.05, 73.6),
                candidate("a0000000-0000-4000-8000-000000000005", "Fourth Rock", 3.1, 73.6),
                candidate("a0000000-0000-4000-8000-000000000006", "Duplicate Cave", 2.961, 73.53,
                          canonical_id="a0000000-0000-4000-8000-000000000002"),
            ])
            markup = fallback.install(page(members=f"{SITE_ID},{ALIAS_ID}"))
            self.assertNotIn(extras.EMPTY_NEARBY, markup)
            names = [name for name in ("Big Cave", "Pink Wall", "Third Rock", "Fourth Rock", "Far Reef",
                                       "Alias Rocks", "Duplicate Cave") if name in markup]
            self.assertEqual(names, ["Big Cave", "Pink Wall", "Third Rock"])
            self.assertLess(markup.index("Big Cave"), markup.index("Pink Wall"))
            self.assertIn('href="/dive-sites/big-cave/"', markup)
            self.assertNotIn('href="/dive-sites/1000-rocks/"', markup)
            self.assertIn("site-recommendations__card", markup)

    def test_wraps_across_the_antimeridian(self):
        with tempfile.TemporaryDirectory() as directory:
            fallback = self.fallback(Path(directory), [
                candidate("a0000000-0000-4000-8000-000000000007", "East Reef", -16.8, -179.95),
            ])
            markup = fallback.install(page(lat="-16.800000", lng="179.950000"))
            self.assertIn("East Reef", markup)

    def test_leaves_page_alone_without_neighbours_or_when_nearby_exists(self):
        with tempfile.TemporaryDirectory() as directory:
            fallback = self.fallback(Path(directory), [candidate("a0000000-0000-4000-8000-000000000001", "Far Reef", 9.0, 73.5)])
            lonely = page()
            self.assertEqual(fallback.install(lonely), lonely)
            populated = page(nearby='<section class="site-recommendations__group" data-recommendation-group="nearby"><ul><li>x</li></ul></section>')
            self.assertEqual(fallback.install(populated), populated)
            self.assertEqual(fallback.installed, 0)


if __name__ == "__main__":
    unittest.main()
