#!/usr/bin/env python3
"""Correct reviewed label errors in datasets/dive-sites.js.

Dry run by default; pass --apply to write. Only these classes are touched:

* Country "ANT" is a source placeholder, not a place: sites carrying it lie in
  Thailand, Brazil, the US, Germany and elsewhere. The country comes from the
  same land/EEZ lookup as tools/enrich_dive_site_locations.py, and an empty
  region is filled only from its admin-1 polygon match. Unresolved rows stop
  the run instead of guessing.
* Saba appeared under three country labels; it is consolidated under
  "Netherlands", which the boundary lookup and the Sint Eustatius records use.
* Region names with capitalised connectors ("Malta And Gozo") are corrected
  from an explicit list. Slugs are lowercase, so URLs do not change.
* Site names written entirely in lowercase get word capitals, keeping common
  connectors lowercase ("le rocher de la vacca sud" -> "Le Rocher de la Vacca
  Sud"). ALL-CAPS names are left alone: some are acronyms and need review.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools import enrich_dive_site_locations as locations  # noqa: E402

PLACEHOLDER_COUNTRY = "ANT"
SABA_COUNTRY = "Netherlands"
SABA_ALTERNATE_COUNTRIES = {"Bonaire, Sint Eustatius and Saba", PLACEHOLDER_COUNTRY}
REGION_NAMES = {
    "Malta And Gozo": "Malta and Gozo",
    "Antigua And Barbuda": "Antigua and Barbuda",
    "St Kitts And Nevis": "St Kitts and Nevis",
    "Turks And Caicos": "Turks and Caicos",
    "La Paz Sea Of Cortez": "La Paz Sea of Cortez",
    "Bocas Del Toro": "Bocas del Toro",
}
# Lowercase inside a name, never as its first word.
CONNECTORS = {
    "a", "à", "and", "at", "au", "aux", "da", "das", "de", "dei", "del", "della", "der", "des", "di",
    "do", "dos", "du", "e", "el", "en", "et", "in", "la", "las", "le", "les", "lo", "los", "of", "on",
    "sur", "the", "to", "van", "von", "y",
}
# French/Italian elided articles: "l'arche" -> "L'Arche", "isolotti dell'ogliastra" -> "dell'Ogliastra".
ELISION = re.compile(r"^(l|d|dell|dall|all|nell|sull)(['’])(.+)$")


def capitalise_part(part: str) -> str:
    # Leave "2nd" and "4x4" alone; skip leading quotes or brackets before the first letter.
    for index, character in enumerate(part):
        if character.isalpha():
            return part[:index] + character.upper() + part[index + 1:]
        if character.isdigit():
            return part
    return part


def capitalise_word(word: str) -> str:
    # Capitalise each hyphen- or slash-joined part ("sous-marin" -> "Sous-Marin").
    return "".join(capitalise_part(part) for part in re.split(r"([-/])", word))


def title_case_name(name: str) -> str:
    if re.search(r"www\.|\.(com|net|org)|&#?\w+;", name):
        return name  # Web addresses and HTML-entity names need a reviewed fix, not casing.
    result = []
    for index, word in enumerate(name.split(" ")):
        elided = ELISION.match(word)
        if elided:
            prefix = elided[1].capitalize() if index == 0 else elided[1]
            result.append(prefix + elided[2] + capitalise_word(elided[3]))
        elif index > 0 and word in CONNECTORS:
            result.append(word)
        else:
            result.append(capitalise_word(word))
    return " ".join(result)


def is_all_lowercase(name: str) -> bool:
    return any(character.isalpha() for character in name) and name == name.lower()


def plan_changes(rows: list[list[object]], sidecar: dict, lookup) -> list[tuple[int, int, object, object, str]]:
    changes = []
    for index, row in enumerate(rows):
        name, country, region = str(row[0]), str(row[9] or ""), str(row[10] or "")
        if country == PLACEHOLDER_COUNTRY:
            resolved, basis = lookup.resolve(float(row[1]), float(row[2]))
            if not resolved:
                raise SystemExit(f"Unresolved placeholder country for {name!r} ({row[12]}); fix by hand")
            changes.append((index, 9, country, resolved, f"placeholder country; {basis}"))
            if not region:
                candidate, region_basis = locations.choose_region(row, sidecar.get(str(row[12]), {}), resolved)
                if candidate:
                    changes.append((index, 10, region, candidate, region_basis))
        elif region == "Saba" and country in SABA_ALTERNATE_COUNTRIES:
            changes.append((index, 9, country, SABA_COUNTRY, "consolidate Saba"))
        if region in REGION_NAMES:
            changes.append((index, 10, region, REGION_NAMES[region], "region connector case"))
        if is_all_lowercase(name) and title_case_name(name) != name:
            changes.append((index, 0, name, title_case_name(name), "all-lowercase name"))
    return changes


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the corrections")
    parser.add_argument("--dataset", type=Path, default=locations.SITE_DATA)
    args = parser.parse_args()

    source, rows, start, consumed = locations.read_rows(args.dataset)
    sidecar, lookup = locations.read_location_inputs(
        locations.LOCATION_SIDECAR, locations.LAND_BOUNDARIES, locations.MARITIME_BOUNDARIES)
    changes = plan_changes(rows, sidecar, lookup)
    for index, field, before, after, reason in changes:
        print(f"{rows[index][12]}  [{field}] {before!r} -> {after!r}  ({reason})")
    if args.apply:
        for index, field, _before, after, _reason in changes:
            rows[index][field] = after
        locations.write_rows(args.dataset, source, rows, start, consumed)
    print(f"{'Applied' if args.apply else 'Would apply'} {len(changes)} changes", file=sys.stderr)


if __name__ == "__main__":
    main()
