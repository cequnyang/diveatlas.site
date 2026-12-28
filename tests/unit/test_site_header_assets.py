import re
import unittest
from pathlib import Path

from tools.site_header_assets import THEME_BOOT_SCRIPT, install_shared_header_assets, install_initial_detail_appearance
from tools.generate_seo_pages import page_shell


class SharedHeaderAssetsTests(unittest.TestCase):
    def test_permalink_initial_layout_is_final_before_runtime_and_idempotent(self):
        original = ('<html><head></head><body class="seo-site-detail-layout">'
                    '<main class="detail-page" data-site-id="example"><section class="site-hero">'
                    '<button class="site-photo-preview-trigger"><img src="photo.webp" loading="lazy"></button>'
                    '<aside class="site-photo-gallery-rail"><section>Rating</section><a href="/?site=example">Map</a></aside>'
                    '<div class="hero-copy">Title</div></section><div class="site-intro-detail">Summary</div>'
                    '<img src="thumbnail.webp" loading="lazy"></main></body></html>')
        result = install_initial_detail_appearance(original)
        self.assertEqual(install_initial_detail_appearance(result), result)
        self.assertIn('class="seo-site-detail-layout cinematic-pilot"', result)
        self.assertIn('<main id="detailPage"', result)
        self.assertIn('dive-site-cinematic-pilot.css?v=130', result)
        self.assertIn('src="photo.webp" loading="eager" fetchpriority="high"', result)
        self.assertIn('src="thumbnail.webp" loading="lazy"', result)
        self.assertLess(result.index('Title</div></section>'), result.index('<aside'))
        self.assertLess(result.index('</aside>'), result.index('class="site-intro-detail"'))
        self.assertIn('href="/?site=example"', result)

    def test_full_server_header_is_styled_before_runtime(self):
        full = ('<html><head></head><body class="seo-site-detail-layout"><header class="site-header">'
                '<div class="top-menu-controls seo-top-menu-controls"></div></header><main></main></body></html>')
        result = install_shared_header_assets(install_shared_header_assets(full, '0.0.1'), '0.0.1')
        self.assertIn('<body class="seo-site-detail-layout has-shared-header">', result)
        self.assertIn('<header class="site-header shared-site-header">', result)
        # A logo-only fallback keeps its own look until the runtime builds the header.
        logo = '<html><head></head><body><header class="site-header"><a class="brand" href="/"></a></header></body></html>'
        result = install_shared_header_assets(logo, '0.0.1')
        self.assertNotIn('has-shared-header', result)
        self.assertNotIn('shared-site-header', result)

    def test_build_covers_every_html_shape_and_is_idempotent(self):
        for document in ['<html><head></head><body>Page</body></html>',
                         '<html lang="en"><title>Legacy</title><h1>Page</h1></html>',
                         '<h1>Minimal page</h1>']:
            with self.subTest(document=document):
                result = install_shared_header_assets(document, '1.2.3')
                self.assertEqual(install_shared_header_assets(result, '1.2.3'), result)
                self.assertEqual(result.count('/js/site-header.js?v=31'), 1)
                self.assertEqual(result.count('/assets/site-header.css?v=18'), 1)
                self.assertEqual(result.count('/assets/search-results-menu.css?v=37'), 1)
                upgraded = install_shared_header_assets(result, '2.0.0')
                self.assertIn('data-app-version="2.0.0"', upgraded)
                self.assertNotIn('data-app-version="1.2.3"', upgraded)

    def test_map_and_runtime_use_the_built_search_stylesheet_version(self):
        root = Path(__file__).resolve().parents[2]
        source = (root / 'index.html').read_text(encoding='utf-8')
        built = install_shared_header_assets(source, '1.2.3')
        runtime = (root / 'js/site-header.js').read_text(encoding='utf-8')
        pattern = r'(?<![\w-])/?assets/search-results-menu\.css\?v=(\d+)'
        source_versions = re.findall(pattern, source)
        built_versions = re.findall(pattern, built)
        runtime_versions = re.findall(pattern, runtime)
        self.assertEqual(len(source_versions), 1)
        self.assertEqual(built_versions, source_versions)
        self.assertEqual(runtime_versions, source_versions)
        self.assertGreater(int(source_versions[0]), 24)

    def test_generator_includes_header_for_plain_pages_too(self):
        for kind in ['', 'seo-site-detail-layout', 'region-browser-page',
                     'site-directory-page', 'destination-directory-page']:
            with self.subTest(kind=kind):
                result = page_shell('Test', 'Description', 'https://diveatlas.site/test/', '<main>Body</main>', kind)
                self.assertIn('/js/site-header.js?v=31', result)
                self.assertIn('/assets/site-header.css?v=18', result)
                if kind != 'seo-site-detail-layout':
                    self.assertIn('/js/seo-page-controls.js?v=65', result)

    def test_cached_generated_pages_upgrade_controller_contract(self):
        old = ('<html><head><link rel="stylesheet" href="/assets/seo-site-search.css?v=11">'
               '<link rel="stylesheet" href="/assets/search-results-menu.css?v=0"></head><body>'
               '<script src="/js/seo-browse-header.js?v=2" defer></script>'
               '<script src="/js/seo-page-controls.js?v=65" defer></script>'
               '<script src="/js/seo-site-search.js?v=54" defer></script></body></html>')
        result = install_shared_header_assets(old, '1.2.3')
        self.assertNotIn('seo-browse-header.js', result)
        self.assertIn('seo-page-controls.js?v=65', result)
        self.assertIn('seo-site-search.js?v=57', result)
        self.assertIn('seo-site-search.css?v=13', result)
        self.assertEqual(result.count('/assets/search-results-menu.css?v=37'), 1)
        self.assertNotIn('search-results-menu.css?v=0', result)
        self.assertEqual(result.count('/js/site-header.js?v=31'), 1)

    def test_cached_detail_pages_upgrade_glass_and_chart_assets(self):
        old = ('<html><head><link rel="stylesheet" href="/assets/seo.css?v=200"></head>'
               '<body><script src="/js/dive-conditions-chart.js?v=67"></script></body></html>')
        result = install_shared_header_assets(old, '1.2.3')
        self.assertGreater(int(re.search(r'/assets/seo\.css\?v=(\d+)', result).group(1)), 200)
        self.assertIn('/js/dive-conditions-chart.js?v=68', result)
        self.assertEqual(install_shared_header_assets(result, '1.2.3'), result)

    def test_dive_site_pages_get_the_nearest_airports_script_once(self):
        detail = ('<html><head></head><body><main><section class="detail-section facts-section" aria-label="Dive details">'
                  '</section></main></body></html>')
        result = install_shared_header_assets(detail, '1.2.3')
        self.assertEqual(result.count('<script src="/js/site-airports.js?v=5" defer></script>'), 1)
        self.assertLess(result.index('/js/site-airports.js'), result.index('</body>'))
        self.assertEqual(install_shared_header_assets(result, '1.2.3'), result)
        old = result.replace('site-airports.js?v=5', 'site-airports.js?v=5')
        self.assertIn('site-airports.js?v=5', install_shared_header_assets(old, '1.2.3'))
        region = '<html><head></head><body><main><h1>Regions</h1></main></body></html>'
        self.assertNotIn('site-airports.js', install_shared_header_assets(region, '1.2.3'))


    def test_dive_site_pages_get_the_tides_script_once(self):
        detail = ('<html><head></head><body><main><section class="detail-section facts-section" aria-label="Dive details">'
                  '</section></main></body></html>')
        result = install_shared_header_assets(detail, '1.2.3')
        self.assertEqual(result.count('<script src="/js/site-tides.js?v=7" defer></script>'), 1)
        self.assertLess(result.index('/js/site-tides.js'), result.index('</body>'))
        self.assertEqual(install_shared_header_assets(result, '1.2.3'), result)
        old = result.replace('site-tides.js?v=7', 'site-tides.js?v=7')
        self.assertIn('site-tides.js?v=7', install_shared_header_assets(old, '1.2.3'))
        region = '<html><head></head><body><main><h1>Regions</h1></main></body></html>'
        self.assertNotIn('site-tides.js', install_shared_header_assets(region, '1.2.3'))


class RatingFirstOrderTests(unittest.TestCase):
    PAGE = Path(__file__).resolve().parents[2] / 'dive-sites' / 'ss-thistlegorm-wreck' / 'index.html'

    def build(self, markup):
        return install_shared_header_assets(markup, '1.2.3')

    def test_committed_page_loads_the_rating_before_every_other_page_script(self):
        source = self.PAGE.read_text(encoding='utf-8')
        result = self.build(source)
        scripts = re.findall(r'<script\b[^>]*src="(/(?:js|datasets)/[^"?]+)', result.split('</head>')[1])
        self.assertEqual(scripts[:5], ['/js/data-assets-config.js', '/js/data-assets.js',
                                       '/js/dive-site-rating-first.js', '/js/site-score-precomputed.js',
                                       '/js/dive-site-rating-card.js'])
        self.assertEqual(len(scripts), len(set(scripts)))
        self.assertNotIn('/datasets/dive-site-name-translations.js', result)
        self.assertEqual(result.count('rel="modulepreload" href="/js/dive-experience-outlook-map.js?v=7"'), 1)
        self.assertEqual(result.count('<script data-photo-hold>'), 1)
        # Photos stay in the markup for readers without JavaScript.
        images = r'<img class="site-recommendations__image"[^>]*>'
        self.assertEqual(re.findall(images, result), re.findall(images, source))
        self.assertEqual(self.build(result), result)

    def test_newly_generated_pages_get_the_same_order(self):
        markup = page_shell('Reef', 'Reef', 'https://diveatlas.site/dive-sites/reef/',
                            '<main class="detail-page" data-site-id="x"><div class="site-photo-gallery-rating"></div></main>\n'
                            '<script src="/datasets/dive-site-name-translations.js?v=4" defer></script>'
                            '<script src="/js/data-assets-config.js" defer></script><script src="/js/data-assets.js" defer></script>'
                            '<script src="/js/seo-page-controls.js?v=65" defer></script><script src="/js/dive-site-rating-card.js?v=33" defer></script>',
                            'seo-site-detail-layout')
        result = self.build(markup)
        self.assertEqual(result.count('/js/dive-site-rating-card.js'), 1)
        self.assertLess(result.index('/js/dive-site-rating-card.js'), result.index('/js/seo-page-controls.js'))
        self.assertEqual(self.build(result), result)

    def test_pages_without_a_rating_are_left_alone(self):
        markup = ('<html><head></head><body><main>'
                  '</main><script src="/datasets/dive-site-name-translations.js?v=4" defer></script></body></html>')
        result = self.build(markup)
        self.assertIn('/datasets/dive-site-name-translations.js', result)
        self.assertNotIn('dive-site-rating-first', result)


if __name__ == '__main__':
    unittest.main()


class ThemeBootTests(unittest.TestCase):
    LEGACY = [
        "<script>try { if (localStorage.getItem('global-coral-map-theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch (_) {}</script>",
        "<script>try { document.documentElement.dataset.theme = localStorage.getItem('global-coral-map-theme') === 'dark' ? 'dark' : 'light'; } catch (_) {}</script>",
    ]

    def test_cached_pages_follow_the_system_theme_without_a_saved_choice(self):
        for legacy in self.LEGACY:
            with self.subTest(legacy=legacy[:40]):
                result = install_shared_header_assets(f'<html><head>{legacy}</head><body></body></html>', 'test')
                self.assertNotIn(legacy, result)
                self.assertEqual(result.count(THEME_BOOT_SCRIPT), 1)
                self.assertIn("prefers-color-scheme: dark", result)
                again = install_shared_header_assets(result, 'test')
                self.assertEqual(again.count(THEME_BOOT_SCRIPT), 1)

    def test_generated_and_hand_written_pages_share_one_boot_script(self):
        for kind in ['', 'seo-site-detail-layout', 'region-browser-page']:
            with self.subTest(kind=kind):
                result = page_shell('Test', 'Description', 'https://diveatlas.site/test/', '<main>Body</main>', kind)
                self.assertEqual(result.count(THEME_BOOT_SCRIPT), 1)
        root = Path(__file__).resolve().parents[2]
        for page in ['compare/index.html', 'destinations/index.html', 'dive-site.html']:
            with self.subTest(page=page):
                self.assertIn(THEME_BOOT_SCRIPT, (root / page).read_text(encoding='utf-8'))
        index = (root / 'index.html').read_text(encoding='utf-8')
        self.assertIn("matchMedia('(prefers-color-scheme: dark)')", index.split('</script>', 1)[0])
        self.assertNotIn('getHours()', index.split('</script>', 1)[0])


class SearchNameAssetVersionTests(unittest.TestCase):
    def test_cached_pages_upgrade_verified_search_names(self):
        old = ('<html><head><script src="/datasets/dive-site-name-translations.js?v=1"></script>'
               '<script src="/js/seo-search-catalog-loader.js?v=1"></script></head><body></body></html>')
        result = install_shared_header_assets(old, 'test')
        self.assertIn('/datasets/dive-site-name-translations.js?v=4', result)
        self.assertNotIn('/datasets/dive-site-name-translations.js?v=1', result)
        self.assertIn('/js/seo-search-catalog-loader.js?v=6', result)
        self.assertNotIn('/js/seo-search-catalog-loader.js?v=1', result)

    def test_cached_pages_upgrade_site_name_localization(self):
        old = '<html><head><script src="/js/dive-site-name-localization.js?v=1"></script></head><body></body></html>'
        result = install_shared_header_assets(old, 'test')
        self.assertIn('/js/dive-site-name-localization.js?v=2', result)
        self.assertNotIn('/js/dive-site-name-localization.js?v=1', result)

    def test_cached_destination_pages_upgrade_monthly_rating_assets(self):
        old = ('<html><head></head><body><script src="/js/destination-overview-i18n.js?v=5" defer></script>'
               '<script src="/js/seo-list-card-ratings.js?v=1" defer></script></body></html>')
        result = install_shared_header_assets(old, 'test')
        self.assertIn('/js/destination-overview-i18n.js?v=7', result)
        self.assertIn('/js/seo-list-card-ratings.js?v=2', result)
        self.assertEqual(install_shared_header_assets(result, 'test'), result)
