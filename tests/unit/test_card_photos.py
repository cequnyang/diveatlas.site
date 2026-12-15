import json
import tempfile
import unittest
from pathlib import Path

from tools.card_photos import CardPhotos

FALLBACK = 'https://assets.diveatlas.site/share-preview/v1/features/reef/reef-unsplash-050cfd30.jpg'


def card(slug: str, src: str = FALLBACK) -> str:
    return (f'<li><a class="site-recommendations__card" data-recommendation-card href="/dive-sites/{slug}/">'
            f'<img class="site-recommendations__image" src="{src}" alt="" loading="lazy" decoding="async"'
            f' title="Oleksandr Sushko · Unsplash License · Unsplash"><span>Name</span></a></li>')


class CardPhotosTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / 'assets/dive-sites').mkdir(parents=True)
        entry = {
            'site_id': '7d4eef63-b968-464a-8ad1-786147f4efc0', 'name': 'Atrevida Reef', 'slug': 'atrevida-reef',
            'role': 'main', 'hero': '/assets/dive-sites/photos/atrevida.jpg', 'creator': 'Reef Life Survey',
            'licence': 'CC BY 3.0', 'licence_url': 'https://creativecommons.org/licenses/by/3.0/',
            'source_page': 'https://example.org/source', 'label': 'Regional photograph',
        }
        other = dict(entry, site_id='00000000-0000-4000-8000-000000000000', slug='extra-photo', role='additional')
        (root / 'assets/dive-sites/assignments.json').write_text(json.dumps([entry, other]), encoding='utf-8')
        self.cards = CardPhotos(root)

    def tearDown(self):
        self.tmp.cleanup()

    def test_replaces_the_illustration_with_the_sites_own_photo(self):
        out = self.cards.install(card('atrevida-reef'))
        self.assertNotIn('share-preview/v1/features', out)
        self.assertIn('src="/assets/dive-sites/photos/atrevida.jpg"', out)
        self.assertIn('data-reviewed-thumbnail="7d4eef63-b968-464a-8ad1-786147f4efc0"', out)
        self.assertIn('title="Regional photograph · Reef Life Survey · CC BY 3.0 · Cropped/resized"', out)
        self.assertEqual(out.count('title='), 1)
        self.assertIn('loading="lazy" decoding="async"', out)

    def test_keeps_the_illustration_for_sites_without_a_main_photo(self):
        for slug in ('unknown-site', 'extra-photo'):
            markup = card(slug)
            self.assertEqual(self.cards.install(markup), markup)

    def test_never_writes_a_page_relative_photo_path(self):
        self.cards.by_slug['atrevida-reef']['src'] = 'assets/dive-sites/photos/atrevida.jpg'
        markup = card('atrevida-reef')
        self.assertEqual(self.cards.install(markup), markup)

    def test_leaves_real_photos_untouched(self):
        markup = card('atrevida-reef', 'https://assets.diveatlas.site/site-photos/v1/abc.jpg')
        self.assertEqual(self.cards.install(markup), markup)


if __name__ == '__main__':
    unittest.main()
