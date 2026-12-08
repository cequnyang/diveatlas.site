import unittest

from tools import best_diving_pages as bd

THRESHOLDS = {"excellent": 85, "good": 70}


def destination(path, region, lat, lon, monthly, site_count=3):
    """A destination whose sites all score `monthly` (12 values)."""
    sites = [{"site_id": f"{path}-{i}", "name": f"{region} Site {i}", "slug": f"{region.lower()}-site-{i}",
              "lat": lat + i * 0.001, "lon": lon} for i in range(site_count)]
    ratings = {site["site_id"]: [site["lat"], site["lon"], *monthly] for site in sites}
    group = {"path": path, "region": region, "country": "Testland", "sites": sites}
    return group, ratings


def merged(*pairs):
    groups, ratings = [], {}
    for group, rating in pairs:
        groups.append(group)
        ratings.update(rating)
    return groups, ratings


SEASONAL = [90, 92, 88, 80, 72, 60, 55, 55, 60, 70, 84, 90]  # best Dec–Feb
WINTER_ONLY = [70, 70, 70, 70, 70, 80, 95, 95, 80, 70, 70, 70]  # best Jul–Aug
STEADY = [91, 92, 92, 91, 90, 91, 92, 93, 92, 91, 91, 92]  # within 5 points all year


class BestDivingRankingTests(unittest.TestCase):
    def test_months_rank_only_destinations_near_their_peak_and_list_steady_ones_separately(self):
        groups, ratings = merged(
            destination("/regions/a/", "Alpha", 0, 0, SEASONAL),
            destination("/regions/b/", "Bravo", 10, 10, WINTER_ONLY),
            destination("/regions/c/", "Charlie", 20, 20, STEADY),
        )
        rankings, steady = bd.month_rankings(bd.rated_destinations(groups, ratings), THRESHOLDS["good"])
        names = [[d["group"]["region"] for d in month] for month in rankings]
        self.assertEqual(names[0], ["Alpha"])  # January: Alpha 90 is within 3 of its 92 peak
        self.assertEqual(names[6], ["Bravo"])  # July
        self.assertEqual(names[3], [])  # April: nobody at their best
        self.assertEqual([d["group"]["region"] for d in steady], ["Charlie"])
        self.assertNotIn("Charlie", sum(names, []))

    def test_nearby_duplicate_spellings_keep_only_the_largest_destination(self):
        groups, ratings = merged(
            destination("/regions/aqaba/", "Aqaba", 29.5, 35.0, SEASONAL, site_count=6),
            destination("/regions/jordan-aqaba/", "Jordan Aqaba", 29.6, 35.0, SEASONAL, site_count=4),
            destination("/regions/far/", "Far", 40.0, 35.0, SEASONAL),
        )
        kept = [d["group"]["region"] for d in bd.rated_destinations(groups, ratings)]
        self.assertEqual(kept, ["Aqaba", "Far"])

    def test_sites_with_moved_coordinates_or_too_few_ratings_are_ignored(self):
        group, ratings = destination("/regions/a/", "Alpha", 0, 0, SEASONAL)
        ratings[group["sites"][0]["site_id"]][0] += 0.5  # recorded for an old position
        self.assertEqual(bd.rated_destinations([group], ratings), [])

    def test_peak_months_wrap_around_the_year(self):
        self.assertEqual(bd._peak_months(SEASONAL), "Dec–Feb")
        self.assertEqual(bd._peak_months(WINTER_ONLY), "Jul–Aug")
        self.assertEqual(bd._peak_months([80] * 12), "all year")
        self.assertEqual(bd._peak_months([90, 90, 90, 70, 70, 70, 70, 70, 70, 70, 90, 70]), "Jan–Mar, Nov")


class BestDivingPageTests(unittest.TestCase):
    def test_month_page_links_destinations_and_top_sites_with_escaped_names(self):
        group, ratings = destination("/regions/a/", "Alpha <Reef>", 0, 0, SEASONAL)
        rankings, steady = bd.month_rankings(bd.rated_destinations([group], ratings), THRESHOLDS["good"])
        photos = {"/regions/a/": {"src": "https://assets.diveatlas.site/x.webp", "alt": "x"}}
        page = bd.month_page(0, rankings[0], steady, photos, THRESHOLDS)
        self.assertIn("<title>Best Places to Dive in January | DiveAtlas</title>", page)
        self.assertIn('<link rel="canonical" href="https://diveatlas.site/best-diving/january/">', page)
        self.assertIn('<a href="/regions/a/">Alpha &lt;Reef&gt;</a>', page)
        self.assertIn('href="/dive-sites/alpha%20%3Creef%3E-site-0/"', page)
        self.assertIn('<a href="/best-diving/january/" aria-current="page">Jan</a>', page)
        self.assertIn("<strong>90</strong>/100 <span>Excellent in January</span>", page)
        self.assertIn(bd.STYLESHEET, page)
        self.assertIn('"@type": "ItemList"', page)
        self.assertNotIn("<Reef>", page)


if __name__ == "__main__":
    unittest.main()
