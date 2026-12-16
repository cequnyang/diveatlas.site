import json
import tempfile
import unittest
from pathlib import Path

from tools.destination_species import DestinationSpecies, month_ranges, season

LANDING = ('<html><head><link rel="canonical" href="https://diveatlas.site/regions/x/reef/"></head><body>'
           '<main class="detail-page destination-overview" data-i18n-ignore><h1>Reef</h1></main></body></html>')


def dataset(root: Path, published=("whale-shark",)) -> None:
    (root / "datasets").mkdir()
    payload = {
        "schema": "species-sightings-v1",
        "source": {"fetched": "2026-12-08", "radius_km": 25, "filters": {"year": "2005,2026"}},
        "species": [
            {"slug": "whale-shark", "name": "Whale shark", "scientific": "Rhincodon typus",
             "destinations": [{"path": "/regions/x/reef/", "days": 40, "show_months": True,
                               "months": [0, 0, 1, 2, 12, 14, 9, 1, 1, 0, 0, 0]}]},
            {"slug": "dugong", "name": "Dugong", "scientific": "Dugong dugon",
             "destinations": [{"path": "/regions/x/reef/", "days": 90, "show_months": False,
                               "months": [1] * 12}]},
        ],
    }
    (root / "datasets" / "species-sightings.json").write_text(json.dumps(payload), encoding="utf-8")
    for slug in published:
        (root / "species" / slug).mkdir(parents=True)
        (root / "species" / slug / "index.html").write_text("<html></html>", encoding="utf-8")


class SeasonTests(unittest.TestCase):
    def test_concentrated_months_are_named(self):
        self.assertEqual(season([0, 0, 1, 2, 12, 14, 9, 1, 1, 0, 0, 0]), ("peak", [4, 5]))

    def test_even_year_reads_as_most_months(self):
        self.assertEqual(season([5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6]), ("spread", []))

    def test_unclear_pattern_names_nothing(self):
        self.assertEqual(season([3, 2, 3, 2, 3, 2, 3, 2, 3, 0, 0, 0]), ("", []))

    def test_ranges_wrap_round_the_year(self):
        self.assertEqual(month_ranges([11, 0, 1, 4]), "May, Dec–Feb")
        self.assertEqual(month_ranges([6]), "Jul")
        self.assertEqual(month_ranges(list(range(12))), "Jan–Dec")


class InstallTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_landing_page_lists_published_species_with_months(self):
        dataset(self.root)
        page = DestinationSpecies(self.root).install(LANDING)
        self.assertIn('id="destination-species"', page)
        self.assertIn('<a href="/species/whale-shark/">Whale shark</a>', page)
        self.assertIn('data-months="4,5">Most sightings: May–Jun', page)
        self.assertIn('href="https://www.gbif.org/"', page)
        self.assertIn('downloaded Dec 8, 2026', page)
        self.assertNotIn('/species/dugong/', page)
        self.assertLess(page.index('id="destination-species"'), page.index('</main>'))

    def test_install_is_idempotent_and_removes_stale_sections(self):
        dataset(self.root)
        installer = DestinationSpecies(self.root)
        page = installer.install(LANDING)
        self.assertEqual(installer.install(page), page)
        self.assertEqual(page.count('id="destination-species"'), 1)
        empty = self.root / "empty"
        empty.mkdir()
        dataset(empty, published=())
        self.assertEqual(DestinationSpecies(empty).install(page), LANDING)

    def test_other_pages_are_left_alone(self):
        dataset(self.root)
        other = LANDING.replace('detail-page destination-overview', 'detail-page')
        self.assertEqual(DestinationSpecies(self.root).install(other), other)

    def test_too_few_sightings_show_no_chart(self):
        dataset(self.root, published=("dugong",))
        page = DestinationSpecies(self.root).install(LANDING)
        self.assertIn('data-destination-text="speciesFewMonths"', page)
        self.assertNotIn('destination-species-months', page)


if __name__ == "__main__":
    unittest.main()
