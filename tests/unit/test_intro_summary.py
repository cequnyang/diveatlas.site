import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))
from intro_summary import visible_summary  # noqa: E402

OBIS = "The Ocean Biodiversity Information System (OBIS) has records of 20 species within about 2 km of the site, made between 2018 and 2026."

# (description, name, place, what the intro shows)
CASES = [
    (f"Blue Hole, Dahab in Red Sea, Egypt is a marine dive site with drift diving, a reef and a wall. It is a shore-entry dive. {OBIS}",
     "Blue Hole, Dahab", "Red Sea, Egypt", OBIS),
    (f"Pilar is a marine dive site with a reef. It is reached by boat. {OBIS}", "Pilar", "", OBIS),
    # Written sentences stay, whatever surrounds them.
    (f"A river site with polished rock formations. Tegna is a river dive site with a reef. {OBIS}",
     "Tegna", "", f"A river site with polished rock formations. {OBIS}"),
    (f"Whip corals and gorgonians. Foo in Spain is a dive site with a wall. It is reached by boat. SSI's profile gives 20 m.",
     "Foo", "Spain", "Whip corals and gorgonians. SSI's profile gives 20 m."),
    ("Pilar is a marine dive site with a reef. It is reached by boat.", "Pilar", "", ""),
    ("West Seal Dog is a dive site with a cave.", "West Seal Dog", "", ""),
    # Letter case of the name, an abbreviation in the place, a name with a suffix.
    (f"alfasma in Saudi Arabia is a dive site with a reef. {OBIS}", "Alfasma", "Saudi Arabia", OBIS),
    (f"Monito in Puerto Rico / U.S. Virgin Islands, United States is a marine dive site. {OBIS}",
     "Monito", "Puerto Rico / U.S. Virgin Islands, United States", OBIS),
    ("Mercers Lake is a lake dive site.", "Mercers Lake - Redhill", "", ""),
    # Not a template: kept whole.
    ("El Faro is a beach-entry dive site on La Palma's southern coast.", "El Faro", "", "El Faro is a beach-entry dive site on La Palma's southern coast."),
    ("The Labyrinth is a boat-access dive site in Lombok where rock formations create a maze-like route.", "The Labyrinth", "",
     "The Labyrinth is a boat-access dive site in Lombok where rock formations create a maze-like route."),
    ("It is listed on the US National Register of Historic Places.", "Foo", "", "It is listed on the US National Register of Historic Places."),
    ("Pilar is a dive site with a reef and a dragon.", "Pilar", "", "Pilar is a dive site with a reef and a dragon."),
    ("Other is a dive site with a reef.", "Foo", "", "Other is a dive site with a reef."),
    (f"A dive site with a reef. {OBIS}", "Foo", "", f"A dive site with a reef. {OBIS}"),
]


class IntroSummaryTest(unittest.TestCase):
    def test_only_whole_template_sentences_go(self):
        for description, name, place, expected in CASES:
            with self.subTest(description=description[:60]):
                self.assertEqual(visible_summary(description, name, place), expected)

    def test_empty_input(self):
        self.assertEqual(visible_summary("", "Foo"), "")
        self.assertEqual(visible_summary(None, "Foo"), "")


if __name__ == "__main__":
    unittest.main()
