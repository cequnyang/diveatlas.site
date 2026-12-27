"""Exported records and the area index keep the recorded place name; only rendered pages show the shorter one."""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import generate_seo_pages as seo  # noqa: E402

COUNTRY, RECORDED, SHOWN = "Philippines", "Philippines Puerto Galera", "Puerto Galera"


class LocationNodeLabelTests(unittest.TestCase):
    def test_a_node_keeps_the_recorded_label_and_key_and_carries_the_shown_name_apart(self):
        place = seo.location_nodes(COUNTRY, RECORDED)[-1]
        self.assertEqual((place["kind"], place["label"], place["shown"]), ("place", RECORDED, SHOWN))
        self.assertIn("philippines puerto galera", str(place["key"]))
        # Countries and continents show as recorded.
        for node in seo.location_nodes(COUNTRY, RECORDED)[:-1]:
            self.assertEqual(node["shown"], node["label"])

    def test_the_exported_hierarchy_and_the_area_index_use_the_recorded_label(self):
        hierarchy = [str(node["label"]) for node in seo.location_nodes(COUNTRY, RECORDED)]
        self.assertEqual(hierarchy[-1], RECORDED)
        row = [None] * 13
        row[0], row[1], row[2], row[9], row[10], row[12] = "A site", 13.5, 121.0, COUNTRY, RECORDED, "0a80fdcd-4e8d-4c66-92a1-1b9615e53176"
        areas = seo.public_region_index([row])["areas"]
        self.assertIn(RECORDED, [area["label"] for area in areas])
        self.assertNotIn(SHOWN, [area["label"] for area in areas])

    def test_breadcrumbs_print_the_shown_name_and_keep_the_recorded_area_key(self):
        html = seo.destination_breadcrumbs(COUNTRY, RECORDED)
        self.assertIn(f">{SHOWN}</a>", html)
        self.assertNotIn(RECORDED, html)
        self.assertIn("%22philippines%20puerto%20galera%22", html)

    def test_breadcrumbs_match_the_committed_destination_page(self):
        page = (ROOT / "regions/philippines/philippines-puerto-galera/index.html").read_text(encoding="utf-8")
        committed = re.search(r'<nav class="breadcrumbs".*?</nav>', page, re.S).group(0)
        self.assertEqual(
            seo.destination_breadcrumbs(COUNTRY, RECORDED, "/regions/philippines/philippines-puerto-galera/"),
            committed,
        )

    def test_the_place_crumb_links_to_its_destination_guide_when_one_is_published(self):
        guide = "/regions/philippines/philippines-puerto-galera/"
        html = seo.destination_breadcrumbs(COUNTRY, RECORDED, guide)
        links = re.findall(r'<a href="([^"]*)"', html)
        # The guide is indexable; the ?area= views of the area browser are noindex.
        self.assertEqual(links[-1], guide)
        self.assertTrue(all(link.startswith("/regions/?area=") for link in links[1:-1]))
        self.assertNotIn("%22philippines%20puerto%20galera%22", html)

    def test_a_country_crumb_never_takes_the_guide_link(self):
        html = seo.destination_breadcrumbs("Aruba", "", "/regions/aruba/aruba/")
        self.assertNotIn("/regions/aruba/aruba/", html)

    def test_committed_dive_site_pages_link_their_destination_guide(self):
        page = (ROOT / "dive-sites/batu-niti/index.html").read_text(encoding="utf-8")
        crumbs = re.search(r'<nav class="breadcrumbs".*?</nav>', page, re.S).group(0)
        self.assertIn('href="/regions/indonesia/bali/"', crumbs)


if __name__ == "__main__":
    unittest.main()
