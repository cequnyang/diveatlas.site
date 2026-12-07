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
SUMMARY = "SSI's profile gives a maximum depth of 27 m."


def page(*, canonical="https://diveatlas.site/dive-sites/1000-rocks/", robots="", site_id=SITE_ID,
         name="1000 Rocks", summary="SSI&#x27;s profile gives a maximum depth of 27 m."):
    summary_markup = f'<p class="site-summary"><span data-seo-summary>{summary}</span></p>' if summary else ""
    return (
        '<!doctype html><html lang="en"><head><title>1000 Rocks</title>'
        f'<link rel="canonical" href="{canonical}">{robots}</head><body>'
        f'<main id="detailPage" class="detail-page has-photo" data-site-id="{site_id}">'
        f'<h1 id="site-title" data-seo-site-name>{name}</h1>{summary_markup}'
        '</main></body></html>'
    )


def page_languages(translated=("zh", "es", "de", "ja"), launched=("zh", "es", "de", "ja")):
    summaries = {language: ({SUMMARY: f"[{language}] {SUMMARY}"} if language in translated else {}) for language in launched}
    return languages.PageLanguages(ROOT, launched, summaries=summaries)


def alternates(markup):
    head = markup.split("</head>", 1)[0]
    return re.findall(r'<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">', head)


class HreflangTest(unittest.TestCase):
    def test_declares_english_each_translated_launched_language_and_default(self):
        links = alternates(page_languages(translated=("zh", "de")).install(RELATIVE, page()))
        self.assertEqual(links, [
            ("en", "https://diveatlas.site/dive-sites/1000-rocks/"),
            ("zh-Hans", "https://diveatlas.site/zh/dive-sites/1000-rocks/"),
            ("de", "https://diveatlas.site/de/dive-sites/1000-rocks/"),
            ("x-default", "https://diveatlas.site/dive-sites/1000-rocks/"),
        ])

    def test_launches_only_a_few_languages_for_the_free_worker_plan(self):
        self.assertEqual(languages.LAUNCHED_LANGUAGES, ("zh", "es", "de", "ja"))
        self.assertTrue(set(languages.LAUNCHED_LANGUAGES) <= set(languages.LANGUAGES))
        wrangler = ROOT / "workers" / "site-i18n" / "wrangler.jsonc"
        if wrangler.is_file():
            routes = re.findall(r'"pattern": "diveatlas\.site/([a-z]+)/\*"', wrangler.read_text(encoding="utf-8"))
            self.assertEqual(tuple(routes), languages.LAUNCHED_LANGUAGES)

    def test_is_idempotent(self):
        installer = page_languages()
        once = installer.install(RELATIVE, page())
        self.assertEqual(installer.install(RELATIVE, once), once)

    def test_skips_pages_without_a_language_version(self):
        cases = {
            "alias": page(canonical="https://diveatlas.site/dive-sites/other-rocks/"),
            "noindex": page(robots='<meta name="robots" content="noindex, follow">'),
            "no site id": page().replace(f' data-site-id="{SITE_ID}"', ""),
            "no summary": page(summary=""),
            "untranslated summary": page(summary="A summary nobody translated."),
        }
        for label, markup in cases.items():
            with self.subTest(label):
                installer = page_languages()
                self.assertEqual(installer.install(RELATIVE, markup), markup)
                self.assertEqual(installer.sites, {})
        for relative in (Path("dive-sites/index.html"), Path("regions/maldives/index.html"),
                         Path("dive-sites/1000-rocks/photos/index.html")):
            with self.subTest(str(relative)):
                self.assertEqual(page_languages().install(relative, page()), page())

    def test_records_unescaped_name_summary_and_versions(self):
        installer = page_languages(translated=("ja",))
        installer.install(RELATIVE, page(name="Rock &amp; Roll"))
        self.assertEqual(installer.sites[SITE_ID], {
            "id": SITE_ID, "name": "Rock & Roll", "summary": SUMMARY, "languages": ["ja"],
        })

    def test_languages_match_the_browser_and_worker(self):
        source = (ROOT / "js" / "dive-site-detail-i18n.js").read_text(encoding="utf-8")
        browser = re.search(r"const languages = \[([^\]]+)\]", source).group(1)
        self.assertEqual(tuple(re.findall(r"'([a-zA-Z-]+)'", browser)), languages.LANGUAGES)
        worker = ROOT / "workers" / "site-i18n" / "translate.js"
        if worker.is_file():
            listed = re.search(r"export const LANGUAGES = \[([^\]]+)\]", worker.read_text(encoding="utf-8")).group(1)
            self.assertEqual(tuple(re.findall(r"'([a-zA-Z-]+)'", listed)), languages.LANGUAGES)


@unittest.skipUnless(shutil.which("node"), "Node.js is required")
class TranslationFilesTest(unittest.TestCase):
    def test_writes_launched_languages_and_declared_versions_only(self):
        installer = languages.PageLanguages(ROOT, ("zh", "de"))
        summary = installer.summaries["zh"] and next(iter(installer.summaries["zh"]))
        self.assertTrue(summary, "the zh summary dataset is empty")
        installer.summaries["de"] = {}
        markup = installer.install(RELATIVE, page(summary=summary.replace("&", "&amp;").replace("<", "&lt;")))
        self.assertEqual([code for code, _ in alternates(markup)], ["en", "zh-Hans", "x-default"])
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            result = installer.write(output)
            self.assertEqual(result["languages"], ["zh", "de"])
            self.assertEqual(result["versions"], {"zh": 1, "de": 0})
            root = output / languages.TRANSLATIONS_DIR
            self.assertEqual(sorted(path.stem for path in (root / "ui").glob("*.json")), ["de", "zh"])
            self.assertEqual(len(list((root / "sites" / "zh").glob("*.json"))), 256)
            ui = json.loads((root / "ui" / "zh.json").read_text(encoding="utf-8"))
            self.assertEqual(ui["Dive Site"], "潜水点")
            shard = json.loads((root / "sites" / "zh" / f"{SITE_ID[:2]}.json").read_text(encoding="utf-8"))
            # The localized name from datasets/dive-site-name-translations.js, by stable ID.
            self.assertEqual(shard[SITE_ID], ["1000岩", installer.summaries["zh"][summary]])
            german = json.loads((root / "sites" / "de" / f"{SITE_ID[:2]}.json").read_text(encoding="utf-8"))
            self.assertEqual(german, {})


if __name__ == "__main__":
    unittest.main()
