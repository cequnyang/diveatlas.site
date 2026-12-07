import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from tools import seo_build_extras as extras


SITE_ID = "647473c3-216f-491f-80a8-3377db471342"
ALIAS_ID = "11111111-2222-4333-8444-555555555555"
NS = {"s": extras.SITEMAP_NS}


def page(title="1000 Rocks Dive Site in Maldives | DiveAtlas", description="Explore 1000 Rocks &amp; more.",
         canonical="https://diveatlas.site/dive-sites/1000-rocks/", body="", version="183"):
    canonical_tag = f'<link rel="canonical" href="{canonical}">' if canonical else ""
    return (f'<!doctype html><html><head><title>{title}</title>'
            f'<meta name="description" content="{description}">{canonical_tag}'
            f'<link rel="stylesheet" href="/assets/seo.css?v={version}"></head><body>{body}</body></html>')


def write_sitemap(root: Path, urls: list[str]) -> None:
    items = "".join(f"<url><loc>{url}</loc></url>" for url in urls)
    (root / "sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="{extras.SITEMAP_NS}">{items}</urlset>', encoding="utf-8")


class SocialMetaTest(unittest.TestCase):
    def test_adds_open_graph_and_twitter_tags_from_head(self):
        markup = extras.install_social_meta(page())
        head = markup.split("</head>")[0]
        self.assertIn('<meta property="og:title" content="1000 Rocks Dive Site in Maldives | DiveAtlas">', head)
        self.assertIn('<meta property="og:description" content="Explore 1000 Rocks &amp; more.">', head)
        self.assertIn('<meta property="og:url" content="https://diveatlas.site/dive-sites/1000-rocks/">', head)
        self.assertIn(f'<meta property="og:image" content="{extras.DEFAULT_SOCIAL_IMAGE["url"]}">', head)
        self.assertIn('<meta name="twitter:card" content="summary_large_image">', head)

    def test_is_idempotent_and_respects_existing_tags(self):
        once = extras.install_social_meta(page())
        self.assertEqual(extras.install_social_meta(once), once)
        existing = page().replace("</head>", '<meta property="og:title" content="Custom"></head>')
        self.assertEqual(extras.install_social_meta(existing), existing)

    def test_skips_pages_without_title_and_omits_missing_canonical(self):
        self.assertEqual(extras.install_social_meta("<html><head></head></html>"), "<html><head></head></html>")
        markup = extras.install_social_meta(page(canonical=""))
        self.assertNotIn("og:url", markup)
        self.assertIn("og:title", markup)

    def test_default_social_image_is_the_share_worker_fallback(self):
        # The image is not in the repository; it must be an absolute, publicly served URL.
        self.assertTrue(extras.DEFAULT_SOCIAL_IMAGE["url"].startswith(
            "https://share.diveatlas.site/image/share-preview/v1/fallbacks/"))


class AnalyticsTest(unittest.TestCase):
    def test_injects_queue_stub_and_deferred_script_once(self):
        markup = extras.install_analytics(page())
        head = markup.split("</head>")[0]
        self.assertIn("window.DiveAtlasAnalytics=window.DiveAtlasAnalytics||{q:[]", head)
        self.assertIn('<script src="/js/analytics.js?v=1" defer></script>', head)
        self.assertEqual(extras.install_analytics(markup), markup)
        self.assertTrue((extras.ROOT / "js" / "analytics.js").is_file())


class StaticSiteIndexTest(unittest.TestCase):
    def test_maps_primary_and_identity_members_to_canonical_static_path(self):
        index = extras.StaticSiteIndex()
        body = f'<main data-site-id="{SITE_ID}" data-identity-members="{SITE_ID},{ALIAS_ID}"></main>'
        index.add_page(Path("dive-sites/1000-rocks/index.html"), page(body=body))
        self.assertEqual(index.entries(), {SITE_ID: "/dive-sites/1000-rocks/", ALIAS_ID: "/dive-sites/1000-rocks/"})

    def test_skips_alias_pages_that_canonicalise_to_the_browser_page(self):
        index = extras.StaticSiteIndex()
        canonical = f"https://diveatlas.site/dive-site.html?id={SITE_ID}"
        index.add_page(Path("dive-sites/alias/index.html"), page(canonical=canonical, body=f'<main data-site-id="{ALIAS_ID}">'))
        index.add_page(Path("dive-sites/page/2/index.html"), page(body=f'<main data-site-id="{SITE_ID}">'))
        self.assertEqual(index.entries(), {})

    def test_writes_all_256_shards(self):
        index = extras.StaticSiteIndex()
        index.add_page(Path("dive-sites/1000-rocks/index.html"), page(body=f'<main data-site-id="{SITE_ID}">'))
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            self.assertEqual(index.write(output), 1)
            shards = list((output / extras.SHARE_INDEX_DIR).glob("*.json"))
            self.assertEqual(len(shards), 256)
            self.assertEqual(json.loads((output / extras.SHARE_INDEX_DIR / "64.json").read_text()),
                             {SITE_ID: "/dive-sites/1000-rocks/"})


class SitemapTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        (self.root / "datasets").mkdir()
        (self.root / "dive-sites/1000-rocks").mkdir(parents=True)
        (self.root / "regions/maldives").mkdir(parents=True)
        (self.root / "index.html").write_text(page(canonical="https://diveatlas.site/"), encoding="utf-8")
        (self.root / "dive-sites/1000-rocks/index.html").write_text(page(), encoding="utf-8")
        (self.root / "regions/maldives/index.html").write_text(page(title="Maldives"), encoding="utf-8")
        write_sitemap(self.root, ["https://diveatlas.site/", "https://diveatlas.site/dive-sites/1000-rocks/",
                                  "https://diveatlas.site/regions/maldives/"])

    def tearDown(self):
        self.directory.cleanup()

    def lastmods(self, output: Path, name: str) -> dict[str, str]:
        tree = ET.parse(output / name)
        return {item.find("s:loc", NS).text: getattr(item.find("s:lastmod", NS), "text", "")
                for item in tree.getroot().findall("s:url", NS)}

    def test_lastmod_moves_only_when_content_changes(self):
        extras.update_lastmod(self.root, today="2026-11-01")
        # A cache-busting version bump is not a content change.
        (self.root / "dive-sites/1000-rocks/index.html").write_text(page(version="209"), encoding="utf-8")
        (self.root / "regions/maldives/index.html").write_text(page(title="Maldives reefs"), encoding="utf-8")
        counts = extras.update_lastmod(self.root, today="2026-12-05")
        self.assertEqual(counts["changed"], 1)
        state = extras.load_lastmod_state(self.root)
        self.assertEqual(state["/dive-sites/1000-rocks/"][1], "2026-11-01")
        self.assertEqual(state["/regions/maldives/"][1], "2026-12-05")

    def test_renamed_recommendations_file_is_not_a_content_change(self):
        linked = lambda name: page(body=f'<aside data-recommendation-rating-candidates-src="/dive-sites/{name}"></aside>')
        (self.root / "dive-sites/1000-rocks/index.html").write_text(
            linked("recommendation-candidates-cbf5dd6733ef.json"), encoding="utf-8")
        extras.update_lastmod(self.root, today="2026-11-01")
        (self.root / "dive-sites/1000-rocks/index.html").write_text(
            linked("recommendation-candidates-565bba9ffe2e.json"), encoding="utf-8")
        counts = extras.update_lastmod(self.root, today="2026-12-05")
        self.assertEqual(counts["changed"], 0)
        self.assertEqual(extras.load_lastmod_state(self.root)["/dive-sites/1000-rocks/"][1], "2026-11-01")

    def test_writes_index_and_omits_lastmod_for_unrecorded_content(self):
        extras.update_lastmod(self.root, today="2026-11-01")
        (self.root / "regions/maldives/index.html").write_text(page(title="Edited after recording"), encoding="utf-8")
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            summary = extras.write_sitemaps(self.root, output)
            self.assertEqual(summary, {"urls": 3, "dated_urls": 2, "child_sitemaps": 3})
            index = ET.parse(output / "sitemap.xml").getroot()
            self.assertEqual(index.tag, f"{{{extras.SITEMAP_NS}}}sitemapindex")
            self.assertEqual(sorted(loc.text for loc in index.iter(f"{{{extras.SITEMAP_NS}}}loc")), [
                "https://diveatlas.site/sitemap-dive-sites.xml",
                "https://diveatlas.site/sitemap-pages.xml",
                "https://diveatlas.site/sitemap-regions.xml",
            ])
            self.assertEqual(self.lastmods(output, "sitemap-dive-sites.xml"),
                             {"https://diveatlas.site/dive-sites/1000-rocks/": "2026-11-01"})
            self.assertEqual(self.lastmods(output, "sitemap-regions.xml"),
                             {"https://diveatlas.site/regions/maldives/": ""})

    def test_seed_dates_apply_only_to_unrecorded_pages(self):
        counts = extras.update_lastmod(self.root, today="2026-12-05",
                                       seed_dates={"/": "2026-10-26", "/regions/maldives/": ""})
        self.assertEqual((counts["seeded"], counts["undated"], counts["new"]), (1, 1, 1))
        state = extras.load_lastmod_state(self.root)
        self.assertEqual(state["/"][1], "2026-10-26")
        self.assertEqual(state["/regions/maldives/"][1], "")
        with tempfile.TemporaryDirectory() as directory:
            extras.write_sitemaps(self.root, Path(directory))
            self.assertEqual(self.lastmods(Path(directory), "sitemap-regions.xml"),
                             {"https://diveatlas.site/regions/maldives/": ""})
        # The next content change gives an undated page a real date.
        (self.root / "regions/maldives/index.html").write_text(page(title="Changed"), encoding="utf-8")
        extras.update_lastmod(self.root, today="2026-12-20")
        self.assertEqual(extras.load_lastmod_state(self.root)["/regions/maldives/"][1], "2026-12-20")

    def test_parse_git_log_keeps_newest_date(self):
        log = "\x012026-12-01\n\nindex.html\n\x012026-10-01\n\nindex.html\nregions/x/index.html\n"
        self.assertEqual(extras.parse_git_log_dates(log, {"index.html", "regions/x/index.html"}),
                         {"index.html": "2026-12-01", "regions/x/index.html": "2026-10-01"})


if __name__ == "__main__":
    unittest.main()
