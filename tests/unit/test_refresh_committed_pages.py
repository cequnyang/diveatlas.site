import unittest

from tools.detail_page_extras import refresh_facts_and_intro

PAGE = ('<title>Blue Hole, Dahab Dive Site in Red Sea, Egypt | DiveAtlas</title>'
        '<main class="detail-page" data-site-id="x"><h1 id="site-title" data-seo-site-name>Blue Hole, Dahab</h1>'
        '<p class="site-intro-detail">{intro}</p>'
        '<section class="detail-section facts-section"><dl class="fact-grid">'
        '<div class="fact fact-features"><dt>Features</dt><dd>drift · reef · wall</dd></div>'
        '<div class="fact"><dt>Difficulty</dt><dd>Advanced</dd></div>'
        '<div class="fact"><dt>Recorded depth</dt><dd>29 m</dd></div></dl></section></main>')
TEMPLATE = 'Blue Hole, Dahab in Egypt is a marine dive site with drift diving, a reef and a wall. It is a shore-entry dive.'


class RefreshCommittedPagesTest(unittest.TestCase):
    def test_labels_and_features_follow_the_generator(self):
        result = refresh_facts_and_intro(PAGE.format(intro=f'<span data-seo-summary>{TEMPLATE} Written.</span>'))
        self.assertIn('<dt>Depth</dt>', result)
        self.assertIn('<dt>Level</dt>', result)
        self.assertIn('<dd>Drift · Reef · Wall</dd>', result)
        self.assertNotIn('Recorded depth', result)

    def test_intro_keeps_only_what_the_facts_do_not_say(self):
        result = refresh_facts_and_intro(PAGE.format(intro=f'<span data-seo-summary>{TEMPLATE} Written &amp; kept.</span>'))
        self.assertIn('<span data-seo-summary>Written &amp; kept.</span>', result)
        self.assertNotIn('shore-entry', result)

    def test_empty_intro_is_hidden_but_keeps_the_whole_summary_for_translations(self):
        result = refresh_facts_and_intro(PAGE.format(intro=f'<span data-seo-summary>{TEMPLATE}</span>'))
        self.assertIn(f'<p class="site-intro-detail" hidden><span data-seo-summary hidden>{TEMPLATE}</span></p>', result)

    def test_aliases_keep_the_paragraph_visible(self):
        intro = f'<strong>Also recorded as:</strong> <span data-i18n-ignore>BH</span>.<br><span data-seo-summary>{TEMPLATE}</span>'
        result = refresh_facts_and_intro(PAGE.format(intro=intro))
        self.assertIn('<p class="site-intro-detail"><strong>', result)
        self.assertIn('<span data-seo-summary hidden>', result)

    def test_written_summary_and_second_run_are_unchanged(self):
        page = PAGE.format(intro='<span data-seo-summary>A written sentence about the wall.</span>')
        once = refresh_facts_and_intro(page)
        self.assertEqual(refresh_facts_and_intro(once), once)
        hidden = refresh_facts_and_intro(PAGE.format(intro=f'<span data-seo-summary>{TEMPLATE}</span>'))
        self.assertEqual(refresh_facts_and_intro(hidden), hidden)


if __name__ == '__main__':
    unittest.main()
