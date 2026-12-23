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
# Decisions of a person reading the table, which override the rules. A chosen name
# is one of the species' Wikidata labels, P1843 names or aliases, as written
# there; None keeps the English name.
REVIEWED = {
    ("Carcharhinus perezii", "es"): ("Tiburón Coralino", "Cabeza Dura means hard head"),
    ("Carcharhinus perezii", "fr"): (None, "Requin de recif is any reef shark"),
    ("Carcharhinus longimanus", "es"): ("Tiburón oceánico de puntas blancas", "the listed label lacks its accent"),
    ("Carcharhinus melanopterus", "ru"): ("Черноперая рифовая акула", "the label names another shark"),
    ("Triaenodon obesus", "ru"): ("Белопёрая рифовая акула", "Рифовая акула is any reef shark"),
    ("Synchiropus splendidus", "zh"): ("花斑连鳍䲗", "老鼠 means mouse"),
    ("Epinephelus itajara", "es"): ("Mero Guasa", "Cherna is a general word"),
    ("Arctocephalus pusillus", "es"): (None, "australiano is one subspecies; sudafricano is not on Wikidata"),
    ("Zalophus californianus", "es"): ("León marino de California", "lobo común is another animal's name"),
    ("Alopias vulpinus", "es"): ("Zorro marino", "Zorro alone means fox"),
    ("Sphyrna mokarran", "es"): (None, "Cornuda is any hammerhead; no name for this one"),
    ("Chelonia mydas", "es"): ("Tortuga verde", "Tortuga Blanca is not the usual name"),
    ("Ginglymostoma cirratum", "es"): ("Tiburón nodriza", "Gata alone means cat"),
    ("Mola mola", "es"): ("Pez luna", "Peixe Lua is Portuguese"),
    ("Mobula birostris", "es"): ("Manta gigante", "Manta birostris is a scientific name"),
    ("Carcharias taurus", "es"): (None, "Toro Bacota is regional; Tiburón toro is not on Wikidata"),
    ("Stenella longirostris", "es"): ("Delfín girador", "the common name"),
    ("Caretta caretta", "es"): ("Tortuga boba", "the common name"),
    ("Stenella longirostris", "de"): ("Spinnerdelfin", "Ostpazifischer Delfin names one population"),
    ("Phyllopteryx taeniolatus", "de"): ("Kleiner Fetzenfisch", "Seedrache is too general"),
    ("Epinephelus itajara", "fr"): ("Mérou Géant", "Mérou is any grouper"),
    ("Chelonia mydas", "fr"): ("Tortue verte", "the common name"),
    ("Mola mola", "fr"): ("Poisson-lune", "the common name"),
    ("Bolbometopon muricatum", "fr"): ("Perroquet À Bosse", "Filambase is not the usual name"),
    ("Aetobatus narinari", "fr"): ("Aigle de mer-léopard", "Raie léopard is another ray"),
    ("Arctocephalus pusillus", "pt"): (None, "australiano is one subspecies; do-cabo is not on Wikidata"),
    ("Mobula birostris", "pt"): (None, "jamanta is any manta; no name for this one"),
    ("Mobula birostris", "it"): ("manta gigante", "Manta birostris is a scientific name"),
    ("Tursiops truncatus", "it"): ("Tursiope", "the usual spelling"),
    ("Mobula birostris", "ru"): ("Гигантский морской дьявол", "манта is any manta"),
    ("Taeniura lymma", "ko"): (None, "꽁지가오리 is not this species' name"),
    ("Metasepia pfefferi", "ko"): (None, "not a usable name"),
    ("Epinephelus itajara", "nl"): (None, "Itajara is the species epithet"),
    ("Triaenodon obesus", "id"): (None, "Hiu karang is any reef shark"),
    ("Mobula birostris", "sv"): (None, "manta and djävulsrocka are general words"),
    ("Phyllopteryx taeniolatus", "sv"): (None, "Sjödrake is too general"),
    ("Sphyrna mokarran", "no"): (None, "hammerhai is any hammerhead"),
    ("Tursiops truncatus", "nl"): ("tuimelaar", "everyday name, though also the genus's"),
    ("Tursiops truncatus", "id"): ("Lumba-lumba hidung botol", "everyday name, though also the genus's"),
    ("Tursiops truncatus", "sv"): ("öresvin", "everyday name, though also the genus's"),
}
# Words that keep their capitals when a name is put in sentence case.
PROPER = ("Afrique du Sud", "Amerika Utara", "California", "Californie", "Caraibi", "Karibia", "Galapagos", "Galápagos", "Napoleon",
          "Napoléon", "Pacifique", "Pacífico", "Pasifik")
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


def is_scientific(name: str, scientific: str, entry: dict) -> bool:
    """The current name, a synonym, the epithet alone, or an older genus with the same epithet."""
    text = plain(name)
    epithet = scientific.split()[-1]
    if plain(scientific) in text or any(plain(synonym) == text for synonym in entry.get("synonyms", ())):
        return True
    return text == plain(epithet) or bool(re.fullmatch(rf"[A-Z][a-z]+ {re.escape(epithet)}", name))


def reason_to_reject(name: str, language: str, scientific: str, english: str, entry: dict) -> str | None:
    text = plain(name)
    genus = scientific.split()[0]
    if is_scientific(name, scientific, entry):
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


def display(name: str, language: str) -> str:
    """Sentence case, like the English names; German keeps its noun capitals."""
    if language != "de":
        name = name.lower()
        for proper in PROPER:
            name = re.sub(rf"\b{proper}\b", proper, name, flags=re.I)
    return name[:1].upper() + name[1:]


def candidates_of(entry: dict, language: str, kinds: tuple = ("labels", "common")) -> list[tuple[str, str]]:
    """(source, text) in the order they are tried: labels, then P1843, then aliases if asked."""
    codes = CODES.get(language, (language,))
    found = []
    for kind in kinds:
        for code in codes:
            values = entry.get(kind, {}).get(code, [])
            source = {"labels": "label", "common": "P1843", "aliases": "alias"}[kind]
            found += [(source, text) for text in ([values] if isinstance(values, str) else values)]
    return found


def judge(scientific: str, english: str, entry: dict, language: str) -> dict:
    """{status: accepted|rejected|missing, name, source, reason, disagrees}; the label comes first."""
    candidates = candidates_of(entry, language)
    if (scientific, language) in REVIEWED:
        chosen, why = REVIEWED[scientific, language]
        if chosen is None:
            first = clean(candidates[0][1]) if candidates else ""
            return {"status": "rejected", "name": first, "reason": f"reviewed: {why}"}
        return {"status": "accepted", "name": display(chosen, language), "source": "reviewed", "disagrees": []}
    if not candidates:
        return {"status": "missing"}
    judged = [(source, clean(text), reason_to_reject(clean(text), language, scientific, english, entry))
              for source, text in candidates]
    accepted = [(source, text) for source, text, reason in judged if not reason]
    if not accepted:
        _, text, reason = judged[0]
        return {"status": "rejected", "name": text, "reason": reason}
    source, name = accepted[0]
    others = sorted({display(text, language) for kind, text in accepted if kind == "P1843"})
    disagrees = source == "label" and others and plain(name) not in {plain(text) for text in others}
    return {"status": "accepted", "name": display(name, language), "source": source,
            "disagrees": others if disagrees else []}


def names_for(scientific: str, english: str, entry: dict | None) -> dict[str, str]:
    if not entry:
        return {}
    judged = {language: judge(scientific, english, entry, language) for language in LANGUAGES}
    return {language: result["name"] for language, result in judged.items() if result["status"] == "accepted"}
