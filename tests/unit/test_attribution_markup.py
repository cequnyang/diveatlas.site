import unittest

from tools.attribution_markup import (
    HOST_CLASS,
    PILL_CLASS,
    SCRIPT,
    STYLESHEET,
    attribution_content,
    attribution_pill,
    install_attribution_pills,
)
from tools.generate_seo_pages import page_shell


CREDIT = 'Jane Diver · <a href="https://commons.wikimedia.org/wiki/File:x.jpg">Source</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>'


class AttributionMarkupTests(unittest.TestCase):
    def test_pill_wraps_credits_and_can_be_unwrapped(self):
        pill = attribution_pill(CREDIT)
        self.assertTrue(pill.startswith(f'<details class="{PILL_CLASS}"><summary'))
        self.assertIn('<summary class="attribution-pill__toggle" title="Toggle attribution" aria-label="Toggle attribution"></summary>', pill)
        self.assertEqual(attribution_content(pill), CREDIT)
        self.assertEqual(attribution_content(CREDIT), CREDIT)
        self.assertTrue(attribution_pill(CREDIT, open=True).startswith(f'<details class="{PILL_CLASS}" open>'))

    def test_photo_and_map_credits_become_folded_pills_once_with_assets(self):
        page = ('<html><head><title>x</title></head><body>'
                f'<figure class="site-photo destination-photo"><img src="a.webp" alt=""><figcaption class="destination-photo-caption">{CREDIT}</figcaption></figure>'
                f'<div class="destination-photo-credit-overlay">{CREDIT}</div>'
                '<div class="destination-map-inset__credits">© OpenStreetMap contributors</div>'
                '</body></html>')
        result = install_attribution_pills(page)
        self.assertEqual(install_attribution_pills(result), result)
        self.assertEqual(result.count(f'<details class="{PILL_CLASS}"'), 3)
        self.assertIn(f'<figcaption class="destination-photo-caption {HOST_CLASS}"><details class="{PILL_CLASS}"><summary', result)
        self.assertIn(f'<div class="destination-photo-credit-overlay {HOST_CLASS}"><details class="{PILL_CLASS}"><summary', result)
        self.assertNotIn(' open>', result)
        self.assertIn(f'<div class="destination-map-inset__credits {HOST_CLASS}"><details class="{PILL_CLASS}"><summary', result)
        # Every licence link and holder name survives the move into the pill.
        self.assertEqual(result.count('CC BY-SA 4.0</a>'), 2)
        self.assertEqual(result.count('Jane Diver'), 2)
        self.assertIn('© OpenStreetMap contributors', result)
        self.assertEqual(result.count(STYLESHEET), 1)
        self.assertEqual(result.count(SCRIPT), 1)
        self.assertLess(result.index(STYLESHEET), result.index('</head>'))

    def test_pages_without_credits_are_unchanged(self):
        page = '<html><head></head><body><figure class="trip-card"><figcaption>Note</figcaption></figure></body></html>'
        self.assertEqual(install_attribution_pills(page), page)

    def test_generated_pages_emit_pills(self):
        html = page_shell('Title', 'Description', '/regions/x/',
                          f'<figure class="site-photo"><img src="a.webp" alt=""><figcaption>{CREDIT}</figcaption></figure>')
        self.assertIn(f'<figcaption class="{HOST_CLASS}"><details class="{PILL_CLASS}"><summary', html)
        self.assertIn('/assets/attribution.css', html)
        self.assertIn('/js/attribution.js', html)


if __name__ == '__main__':
    unittest.main()
