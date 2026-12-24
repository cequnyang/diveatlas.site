"""One descriptive sentence per dive site, for the map popup.

Most summaries are generated from site attributes ("X is a marine dive site with
a reef."). Those repeat what the popup already shows. Only records whose text was
written (research rewrites, diver accounts, Wikidata facts) can hold a real
description, so the authoring method picks the records, and the first sentence of
each that is not a generated one is published.

Writes datasets/site-descriptions/<language>/<last hex digit of the site id>.json:
``{siteId: sentence}``. In a translated file, ``[sentence]`` (a list) is the
English sentence, used where the translation's sentences do not line up.

Usage: python tools/build_site_descriptions.py [--samples FILE]
"""
from __future__ import annotations

import argparse
import gzip
import json
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMMARIES = ROOT / "datasets/dive-site-summaries.json.gz"
TRANSLATIONS = ROOT / "datasets/dive-site-summary-translations"
OUTPUT = ROOT / "datasets/site-descriptions"
# Records written by these methods are attribute templates from start to end.
TEMPLATE_METHODS = {
    "Deterministic summary of reviewed DiveAtlas categories",
    "Summary from a coordinate-matched SSI profile snapshot",
}
MINIMUM_LENGTH = 25
# Generated sentences that also appear inside written records, and sentences that
# only give a depth, which the popup's facts already show.
GENERATED = re.compile(
    r"\bis an? (marine |lake |river |quarry |pool |freshwater |cave |spring )?dive site\b"
    r"|^SSI['’]s profile\b"
    r"|^The Ocean Biodiversity Information System\b"
    r"|^It is (reached|a shore-entry dive)\b"
    r"|^(Dive|Local) operators (report|give|list) (a )?(maximum |recorded )?depth"
    r"|^(Its |The )?(maximum|recorded) depth (is|of)\b",
    re.IGNORECASE,
)
ABBREVIATIONS = {
    "st", "ste", "mt", "dr", "mr", "mrs", "ms", "capt", "cpt", "lt", "cmdr", "col", "gen", "sgt", "rev", "prof",
    "no", "co", "ft", "pt", "is", "ca", "c", "approx", "vs", "etc", "inc", "ltd", "bros", "jr", "sr", "av", "e.g", "i.e",
}
BOUNDARY = re.compile(r"[.!?]['\"”’)]?(?=\s+[\"“'‘(]?[A-ZÀ-ÞА-Я0-9\u3040-\u9fff\uac00-\ud7a3¿¡])|[。！？][」』”）)]?")


def sentences(text: str) -> list[str]:
    parts, start = [], 0
    for match in BOUNDARY.finditer(text):
        if match.group()[0] == ".":
            word = re.search(r"([\w.]+)$", text[start:match.start()])
            token = word.group(1) if word else ""
            # "St. John", "M.V. Salem Express", "U.S. Navy" and initials do not end a sentence;
            # "18 m." and "60 ft." do.
            unit = re.search(r"\d\s*(m|ft|km)$", text[start:match.start()])
            initial = len(token) == 1 and token.isupper()
            if not unit and (token.lower() in ABBREVIATIONS or initial or re.fullmatch(r"(\w\.)+\w", token)):
                continue
        parts.append(text[start:match.end()].strip())
        start = match.end()
    parts.append(text[start:].strip())
    return [part for part in parts if part]


def pick(parts: list[str]) -> int | None:
    for index, part in enumerate(parts):
        if len(part) >= MINIMUM_LENGTH and part[-1] in ".!?”\"')" and not GENERATED.search(part):
            return index
    return None


def load(path: Path) -> dict:
    return json.loads(gzip.decompress(path.read_bytes()))


def build() -> tuple[dict[str, dict], dict]:
    """Return {language: {siteId: value}} and the summaries by site."""
    payload = load(SUMMARIES)
    by_site = payload["bySiteId"]
    chosen: dict[str, tuple[str, int, list[str]]] = {}
    for site_id, record in by_site.items():
        defaults = payload["profileSnapshotDefaults" if record.get("type") == "profileSnapshot" else "defaults"]
        if record.get("status", defaults.get("status")) != "published":
            continue
        if (record.get("authoringMethod") or defaults.get("authoringMethod")) in TEMPLATE_METHODS:
            continue
        english = record.get("description", "")
        parts = sentences(english)
        index = pick(parts)
        if index is not None:
            chosen[site_id.lower()] = (english, index, parts)
    result = {"en": {site_id: parts[index] for site_id, (_, index, parts) in chosen.items()}}
    for path in sorted(TRANSLATIONS.glob("*.json.gz")):
        by_english = load(path)["byEnglish"]
        entries = {}
        for site_id, (english, index, parts) in chosen.items():
            source, translated = parts, by_english.get(english)
            if not translated:
                # The species-count sentence was added after most records were translated.
                source = [part for part in parts if not part.startswith("The Ocean Biodiversity Information System")]
                translated = by_english.get(" ".join(source))
            lines = sentences(translated) if translated else []
            matched = len(lines) == len(source) and index < len(lines) and lines[index] != parts[index]
            entries[site_id] = lines[index] if matched else [parts[index]]
        result[path.name.split(".")[0]] = entries
    return result, by_site


def shards(entries: dict) -> dict[str, str]:
    files = {}
    for digit in "0123456789abcdef":
        lines = [f"{json.dumps(site_id)}:{json.dumps(value, ensure_ascii=False)}"
                 for site_id, value in sorted(entries.items()) if site_id.endswith(digit)]
        files[f"{digit}.json"] = "{\n" + ",\n".join(lines) + "\n}\n"
    return files


def output_files(result: dict[str, dict]) -> dict[str, bytes]:
    """Every file of the output directory, by its path in it."""
    return {f"{language}/{name}": content.encode("utf-8")
            for language, entries in result.items() for name, content in shards(entries).items()}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--samples", type=Path, help="write review samples to this text file")
    args = parser.parse_args()
    result, by_site = build()
    files = output_files(result)
    for stale in [path for path in OUTPUT.rglob("*") if path.is_file() and path.relative_to(OUTPUT).as_posix() not in files]:
        stale.unlink()
    for name, content in files.items():
        (OUTPUT / name).parent.mkdir(parents=True, exist_ok=True)
        (OUTPUT / name).write_bytes(content)
    english = result["en"]
    for language, entries in result.items():
        files = [content.encode("utf-8") for content in shards(entries).values()]
        translated = sum(isinstance(value, str) for value in entries.values())
        print(f"{language}: {translated} of {len(entries)} in this language; one shard is at most "
              f"{max(map(len, files))} bytes, {max(len(gzip.compress(f)) for f in files)} gzipped")
    if args.samples:
        random.seed(20261223)
        without = sorted(set(by_site) - {site_id for site_id in by_site if site_id.lower() in english})
        lines = [f"{len(english)} of {len(by_site)} sites have a description.", "", "60 random descriptions"]
        lines += [f"{site_id}  {english[site_id]}" for site_id in random.sample(sorted(english), 60)]
        lines += ["", "30 random sites judged to have none (full summary shown)"]
        lines += [f"{site_id}  {by_site[site_id].get('description', '')}" for site_id in random.sample(without, 30)]
        args.samples.write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
