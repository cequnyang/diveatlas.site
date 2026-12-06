import json
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from tools import page_languages as languages


ROOT = Path(__file__).resolve().parents[2]
SITE_ID = "647473c3-216f-491f-80a8-3377db471342"
RELATIVE = Path("dive-sites/1000-rocks/index.html")


def page(*, canonical="https://diveatlas.site/dive-sites/1000-rocks/", robots="", site_id=SITE_ID,
         name="1000 Rocks", summary="SSI&#x27;s profile gives a maximum depth of 27 m."):
    return (
        '<!doctype html><html lang="en"><head><title>1000 Rocks</title>'
        f'<link rel="canonical" href="{canonical}">{robots}</head><body>'
        f'<main id="detailPage" class="detail-page has-photo" data-site-id="{site_id}">'
        f'<h1 id="site-title" data-seo-site-name>{name}</h1>'
        f'<p class="site-summary"><span data-seo-summary>{summary}</span></p>'
        '</main></body></html>'
    )


class HreflangTest(unittest.TestCase):
    def test_adds_english_every_language_and_default(self):
        markup = languages.install_hreflang(RELATIVE, page())
        head = markup.split("</head>", 1)[0]
        links = re.findall(r'<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">', head)
        self.assertEqual(len(links), len(languages.LANGUAGES) + 2)
        self.assertEqual(links[0], ("en", "https://diveatlas.site/dive-sites/1000-rocks/"))
        self.assertIn(("zh-Hans", "https://diveatlas.site/zh/dive-sites/1000-rocks/"), links)
        self.assertIn(("ja", "https://diveatlas.site/ja/dive-sites/1000-rocks/"), links)
        self.assertEqual(links[-1], ("x-default", "https://diveatlas.site/dive-sites/1000-rocks/"))
        self.assertNotIn("zh-TW", head)

    def test_is_idempotent(self):
        once = languages.install_hreflang(RELATIVE, page())
        self.assertEqual(languages.install_hreflang(RELATIVE, once), once)

    def test_skips_pages_that_are_not_their_own_indexed_canonical(self):
        cases = {
            "alias": page(canonical="https://diveatlas.site/dive-sites/other-rocks/"),
            "noindex": page(robots='<meta name="robots" content="noindex, follow">'),
            "no site id": page().replace(f' data-site-id="{SITE_ID}"', ""),
        }
        for label, markup in cases.items():
            with self.subTest(label):
                self.assertEqual(languages.install_hreflang(RELATIVE, markup), markup)
        for relative in (Path("dive-sites/index.html"), Path("regions/maldives/index.html"),
                         Path("dive-sites/1000-rocks/photos/index.html")):
            with self.subTest(str(relative)):
                self.assertEqual(languages.install_hreflang(relative, page()), page())

    def test_languages_match_the_browser_translations(self):
        source = (ROOT / "js" / "dive-site-detail-i18n.js").read_text(encoding="utf-8")
        browser = re.search(r"const languages = \[([^\]]+)\]", source).group(1)
        self.assertEqual(tuple(re.findall(r"'([a-zA-Z-]+)'", browser)), languages.LANGUAGES)
        worker = (ROOT / "workers" / "site-i18n" / "translate.js")
        if worker.is_file():
            listed = re.search(r"export const LANGUAGES = \[([^\]]+)\]", worker.read_text(encoding="utf-8")).group(1)
            self.assertEqual(tuple(re.findall(r"'([a-zA-Z-]+)'", listed)), languages.LANGUAGES)


class PageTranslationsTest(unittest.TestCase):
    def test_collects_unescaped_name_and_summary_only_from_pages_with_hreflang(self):
        translations = languages.PageTranslations()
        translations.add_page(RELATIVE, page(name="Rock &amp; Roll"))
        self.assertEqual(translations.sites, {})
        translations.add_page(RELATIVE, languages.install_hreflang(RELATIVE, page(name="Rock &amp; Roll")))
        self.assertEqual(translations.sites[SITE_ID], {
            "id": SITE_ID, "name": "Rock & Roll", "summary": "SSI's profile gives a maximum depth of 27 m.",
        })

    @unittest.skipUnless(shutil.which("node"), "Node.js is required")
    def test_writes_ui_strings_and_sharded_site_translations(self):
        translations = languages.PageTranslations()
        translations.add_page(RELATIVE, languages.install_hreflang(RELATIVE, page()))
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            summary = translations.write(output)
            self.assertEqual(summary["languages"], len(languages.LANGUAGES))
            self.assertEqual(summary["sites"], 1)
            root = output / languages.TRANSLATIONS_DIR
            for language in languages.LANGUAGES:
                self.assertEqual(len(list((root / "sites" / language).glob("*.json"))), 256)
            ui = json.loads((root / "ui" / "zh.json").read_text(encoding="utf-8"))
            self.assertEqual(ui["Dive Site"], "潜水点")
            shard = json.loads((root / "sites" / "zh" / f"{SITE_ID[:2]}.json").read_text(encoding="utf-8"))
            self.assertEqual(shard[SITE_ID][0], "1000 礁石")
            german = json.loads((root / "sites" / "de" / f"{SITE_ID[:2]}.json").read_text(encoding="utf-8"))
            self.assertEqual(german[SITE_ID][0], "1000 Felsen")


if __name__ == "__main__":
    unittest.main()
