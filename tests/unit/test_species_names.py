import json
import re
import unittest
from pathlib import Path

from tools import species_names

ROOT = Path(__file__).resolve().parents[2]


def entry(labels=None, common=None, genus=None):
    return {"labels": labels or {}, "common": common or {}, **({"genus": {"labels": genus, "common": {}}} if genus else {})}


class SpeciesNameFilterTest(unittest.TestCase):
    def judge(self, language, label, scientific="Galeo exemplus", english="Example shark", **extra):
        return species_names.judge(scientific, english, entry({language: label}, **extra), language)

    def reason(self, language, label, **extra):
        return self.judge(language, label, **extra).get("reason")

    def test_rejections(self):
        self.assertEqual(self.reason("es", "Galeo exemplus"), "scientific name")
        self.assertEqual(self.reason("es", "Tiburón (Galeo exemplus)"), "scientific name")
        self.assertEqual(self.reason("id", "Galeoexemplus"), "scientific name")
        self.assertEqual(self.reason("de", "Galeo"), "names a genus or family")
        self.assertEqual(self.reason("zh", "真鲨属"), "names a genus or family")
        self.assertEqual(self.reason("de", "Haie", genus={"de": "Haie"}), "names the genus")
        self.assertEqual(self.reason("fr", "Example Shark"), "English name")
        self.assertEqual(self.reason("ja", "サメshark"), "wrong script")
        self.assertEqual(self.reason("ru", "Akula"), "wrong script")
        self.assertEqual(self.reason("de", "鲨"), "wrong script")
        self.assertEqual(self.reason("zh", "鉸口鯊"), "traditional Chinese")
        self.assertEqual(self.reason("nl", "dikkopschildpad, karetschildpad"), "not a single name")

    def test_accepted_names(self):
        self.assertEqual(self.judge("ja", "オーストラリアコウイカ")["name"], "オーストラリアコウイカ")
        self.assertEqual(self.judge("fr", "requin-baleine")["name"], "Requin-baleine")
        dugong = species_names.judge("Dugong dugon", "Dugong", entry({"de": "Dugong"}, genus={"de": "Dugong"}), "de")
        self.assertEqual(dugong["name"], "Dugong")

    def test_label_before_common_name_and_the_difference_is_listed(self):
        both = species_names.judge("Galeo exemplus", "Example shark", entry({"de": "Erster"}, {"de": ["Zweiter"]}), "de")
        self.assertEqual((both["name"], both["disagrees"]), ("Erster", ["Zweiter"]))
        fallback = species_names.judge("Galeo exemplus", "Example shark",
                                       entry({"de": "Galeo exemplus"}, {"de": ["zweiter"]}), "de")
        self.assertEqual((fallback["name"], fallback["source"]), ("Zweiter", "P1843"))
        self.assertEqual(species_names.judge("Galeo exemplus", "x", entry(), "de"), {"status": "missing"})


class SpeciesNameDataTest(unittest.TestCase):
    def test_index_carries_exactly_the_accepted_names(self):
        common = json.loads((ROOT / "datasets/species-common-names.json").read_text(encoding="utf-8"))["species"]
        index = json.loads((ROOT / "datasets/site-species/index.json").read_text(encoding="utf-8"))["species"]
        rows = json.loads((ROOT / "datasets/site-species.json").read_text(encoding="utf-8"))["species"]
        for slug, english, scientific in rows:
            if slug not in index:
                continue
            self.assertRegex(common[scientific]["item"], re.compile(r"^Q\d+$"))
            self.assertEqual(index[slug].get("names", {}),
                             species_names.names_for(scientific, english, common[scientific]), slug)
