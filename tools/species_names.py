"""Which Wikidata names the site shows for a species, per site language.

The input is datasets/species-common-names.json (tools/build_species_profiles.py
--names); tools/build_site_species.py puts the accepted names into
datasets/site-species/index.json. A language with no reliable name keeps the
English one: nothing here translates or invents a name.
"""
from __future__ import annotations

import re
import unicodedata

LANGUAGES = ("zh", "es", "de", "fr", "ja", "pt", "it", "ru", "ko", "nl", "id", "sv", "no")
CODES = {"zh": ("zh-hans", "zh-cn", "zh"), "pt": ("pt", "pt-br"), "no": ("nb", "no")}
# The English word is also the everyday one in these languages.
SAME_AS_ENGLISH = {"Dugong dugon": {"de", "fr", "id", "sv", "no"}}
# The only species of its genus: the genus's everyday name is this species' name.
ONLY_IN_GENUS = {"Caretta caretta", "Chelonia mydas", "Dugong dugon", "Eretmochelys imbricata",
                 "Galeocerdo cuvier", "Megaptera novaeangliae", "Prionace glauca", "Rhincodon typus"}
# Characters written differently in simplified Chinese, as far as animal names use them.
# 魟 and 鯙 are left out: mainland text normally keeps them, their simplified forms
# being missing from many fonts.
TRADITIONAL = set("鯊鱝龜鷂鴨鰭連鉸傘烏長飛頭雙蝦蟬齒寬鯨魚鰻鱔鯛鸚鵡葉馬龍鰩鱘紅綠鷹鱗鮫鯖齊灣豬獅鯰鱸鯉鮪鰹鱷鯧鯔鱈鯡鰈鰨魷蠵貝鯢鯇鮃鱵鱉黿鰺纖絲網點藍黃銀鐮鈍無溝盤圓錐檸噬鬚擬態條鰕魨鱟")
SCRIPTS = {"zh": ("CJK",), "ja": ("CJK", "HIRAGANA", "KATAKANA"), "ru": ("CYRILLIC",), "ko": ("HANGUL",)}


def scripts_of(name: str) -> set[str]:
    return {re.split("[ -]", unicodedata.name(char, "?"))[0] for char in name if char.isalpha()}


def plain(name: str) -> str:
    return re.sub(r"[\s\-‐]+", "", name).casefold()


def clean(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub("[\u200b-\u200f\u2060\ufeff]", "", name)).strip()


def reason_to_reject(name: str, language: str, scientific: str, english: str, entry: dict) -> str | None:
    text = plain(name)
    genus = scientific.split()[0]
    if plain(scientific) in text:
        return "scientific name"
    same = text == plain(english)
    usual = same and language in SAME_AS_ENGLISH.get(scientific, ())
    if (text == plain(genus) and not usual) or name.endswith(("属", "屬", "科")):
        return "names a genus or family"
    wanted = SCRIPTS.get(language, ("LATIN",))
    found = scripts_of(name)
    if not found or not all(script in wanted for script in found):
        return "wrong script"
    if language == "zh" and TRADITIONAL & set(name):
        return "traditional Chinese"
    if re.search(r"[,;/().]", name):
        return "not a single name"
    if same:
        return None if usual else "English name"
    ranks = ("family",) if scientific in ONLY_IN_GENUS else ("genus", "family")
    for rank in ranks:
        taxon = entry.get(rank, {})
        for code in CODES.get(language, (language,)):
            others = [taxon.get("labels", {}).get(code, ""), *taxon.get("common", {}).get(code, ())]
            if any(plain(other) == text for other in others if other):
                return f"names the {rank}"
    return None


def display(name: str) -> str:
    """Sentence case, like the English names."""
    return name[:1].upper() + name[1:]


def judge(scientific: str, english: str, entry: dict, language: str) -> dict:
    """{status: accepted|rejected|missing, name, source, reason, disagrees}; the label comes first."""
    codes = CODES.get(language, (language,))
    candidates = [("label", entry["labels"][code]) for code in codes if code in entry["labels"]]
    candidates += [("P1843", text) for code in codes for text in entry["common"].get(code, ())]
    if not candidates:
        return {"status": "missing"}
    judged = [(source, clean(text), reason_to_reject(clean(text), language, scientific, english, entry))
              for source, text in candidates]
    accepted = [(source, text) for source, text, reason in judged if not reason]
    if not accepted:
        _, text, reason = judged[0]
        return {"status": "rejected", "name": text, "reason": reason}
    source, name = accepted[0]
    others = sorted({display(text) for kind, text in accepted if kind == "P1843"})
    disagrees = source == "label" and others and plain(name) not in {plain(text) for text in others}
    return {"status": "accepted", "name": display(name), "source": source, "disagrees": others if disagrees else []}


def names_for(scientific: str, english: str, entry: dict | None) -> dict[str, str]:
    if not entry:
        return {}
    judged = {language: judge(scientific, english, entry, language) for language in LANGUAGES}
    return {language: result["name"] for language, result in judged.items() if result["status"] == "accepted"}
