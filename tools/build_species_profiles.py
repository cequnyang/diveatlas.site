#!/usr/bin/env python3
"""Fill datasets/species-profiles.json: a photo, a short description and a conservation status per species.

Every species in datasets/species-sightings.json gets an entry, keyed by its
scientific name, so species added through the GBIF pipeline are picked up the
next time this runs. For each species the script reads, over the network:

- Wikidata (found by the GBIF taxon ID, P846): the IUCN Red List category
  (P141), the species' main image (P18) and its English Wikipedia article.
- Wikimedia Commons: the image's author, licence and a 960 px thumbnail URL.
  Only CC0, public-domain, CC BY and CC BY-SA files with a named author (or
  public-domain files) are used. When Wikidata has no image, or its image is
  not a usable photo (a drawing, too small, the wrong licence), the best-ranked
  usable photo in the species' Commons category is used instead.
- English Wikipedia: the first sentences of the article, used only when the
  species has no description yet, and credited on the page (CC BY-SA 4.0).

What is already in the dataset wins: a description stays as written, a photo
stays until --refresh-photos, and "photo_file" pins the Commons file to use
instead of Wikidata's image. tools/species_pages.py renders the result.

--names instead writes datasets/species-common-names.json: for every species,
looked up by scientific name, the Wikidata item with its labels, taxon common
names (P1843) and aliases (CC0) in the site's languages, the scientific names of
its synonyms (P1420, P566), and the same names for its genus and family. tools/species_names.py decides which of them the site shows.
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
SIGHTINGS = ROOT / "datasets" / "species-sightings.json"
OUTPUT = ROOT / "datasets" / "species-profiles.json"
SCHEMA = "species-profiles-v1"
NAMES_OUTPUT = ROOT / "datasets" / "species-common-names.json"
NAMES_SCHEMA = "species-common-names-v1"
# Wikidata language codes wanted for the site's languages (tools/species_names.py orders them).
NAME_LANGUAGES = ("en", "zh-hans", "zh-cn", "zh", "es", "de", "fr", "ja", "pt", "pt-br", "it", "ru", "ko",
                  "nl", "id", "sv", "nb", "no")
GENUS_RANK, FAMILY_RANK = "Q34740", "Q35409"
USER_AGENT = "DiveAtlasSpeciesProfiles/0.1 (+https://diveatlas.site)"
THUMB_WIDTH = 960
MIN_WIDTH = 800
PHOTO_TYPES = {"image/jpeg", "image/webp", "image/png"}
DESCRIPTION_SENTENCES = 3
WIKIPEDIA_TEXT_LICENSE = ("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/")

# Wikidata items for the IUCN Red List categories (values of P141).
IUCN_STATUS = {
    "Q211005": "LC", "Q719675": "NT", "Q278113": "VU", "Q11394": "EN",
    "Q219127": "CR", "Q239509": "EW", "Q237350": "EX", "Q3245245": "DD",
    "Q96377276": "EN",  # the newer "endangered" status item many shark and ray entries now use
}
STATUS_LABELS = {
    "LC": "Least Concern", "NT": "Near Threatened", "VU": "Vulnerable", "EN": "Endangered",
    "CR": "Critically Endangered", "EW": "Extinct in the Wild", "EX": "Extinct", "DD": "Data Deficient",
}

Fetch = Callable[[str], dict]


def http_json(url: str) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def plain_text(value: str | None) -> str:
    """Commons metadata fields are HTML; keep the visible text."""
    text = re.sub(r"<[^>]+>", " ", value or "")
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def accepted_license(short_name: str | None, url: str | None) -> tuple[str, str] | None:
    """(label, licence URL) for licences the site may reuse, or None.

    Non-commercial, no-derivatives, GFDL-only and unlabelled files are refused.
    """
    name = plain_text(short_name)
    lowered = f"{name} {url or ''}".lower()
    if re.search(r"\bnc\b|non-?commercial|\bnd\b|no-?deriv|gfdl|all rights reserved", lowered):
        return None
    if "cc0" in lowered or "publicdomain/zero" in lowered:
        return "CC0 1.0", url or "https://creativecommons.org/publicdomain/zero/1.0/"
    if re.search(r"public domain|\bpd\b|publicdomain/mark", lowered):
        return "Public domain", url or ""
    match = re.search(r"cc[ -]by(-sa)?[ -]?(\d\.\d)?", lowered) or re.search(r"/licenses/by(-sa)?/(\d\.\d)", lowered)
    if not match:
        return None
    kind = "BY-SA" if match.group(1) else "BY"
    version = match.group(2)
    if not version:
        return None  # an exact version is needed to link the right licence
    return f"CC {kind} {version}", url or f"https://creativecommons.org/licenses/{kind.lower()}/{version}/"


def wikidata_items(gbif_keys: list[str], fetch: Fetch) -> dict[str, dict]:
    """GBIF taxon key -> {item, status, image, article, category} from one SPARQL query."""
    values = " ".join(f'"{key}"' for key in gbif_keys)
    query = ("SELECT ?g ?x ?s ?i ?a ?c WHERE { VALUES ?g { " + values + " } ?x wdt:P846 ?g. "
             "OPTIONAL { ?x wdt:P141 ?s } OPTIONAL { ?x wdt:P18 ?i } OPTIONAL { ?x wdt:P373 ?c } "
             "OPTIONAL { ?a schema:about ?x; schema:isPartOf <https://en.wikipedia.org/> } }")
    payload = fetch("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(query))
    items: dict[str, dict] = {}
    for row in payload["results"]["bindings"]:
        key = row["g"]["value"]
        if key in items:  # a taxon with several images or statuses: keep the first
            continue
        def value(name: str) -> str | None:
            return row.get(name, {}).get("value")
        image = value("i")
        items[key] = {
            "item": value("x"),
            "status": IUCN_STATUS.get((value("s") or "").rsplit("/", 1)[-1]),
            "image": "File:" + urllib.parse.unquote(image.rsplit("/", 1)[-1]).replace("_", " ") if image else None,
            "article": value("a"),
            "category": value("c"),
        }
    return items


def wikidata_fallback(species: list[dict], fetch: Fetch) -> dict[str, dict]:
    """Scientific name -> {item, status, article} for species whose GBIF key found too little.

    A species' GBIF key can sit on another item than the one holding its status or article (a renamed
    species, a recently split one). This looks the species up by its scientific name, then through a
    taxon synonym (P1420) of that name, then by an English Wikipedia article titled with its common
    name, and takes each field from the first match in that order.
    """
    if not species:
        return {}
    def literal(text: str) -> str:
        return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'
    values = " ".join(f"({literal(s['scientific'])} {literal(s.get('name') or s['scientific'])}@en)" for s in species)
    query = ("SELECT ?n ?k ?x ?s ?a WHERE { VALUES (?n ?t) { " + values + " } "
             "{ ?x wdt:P225 ?n. BIND(1 AS ?k) } UNION "
             "{ ?y wdt:P225 ?n. { ?y wdt:P1420 ?x } UNION { ?x wdt:P1420 ?y } BIND(2 AS ?k) } UNION "
             "{ ?w schema:about ?x; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t. BIND(3 AS ?k) } "
             "OPTIONAL { ?x wdt:P141 ?s } "
             "OPTIONAL { ?a schema:about ?x; schema:isPartOf <https://en.wikipedia.org/> } }")
    payload = fetch("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(query))
    rows = [row for row in payload["results"]["bindings"] if "n" in row and "x" in row]
    rows.sort(key=lambda row: int(row.get("k", {}).get("value", 9)))
    found: dict[str, dict] = {}
    for row in rows:
        entry = found.setdefault(row["n"]["value"], {})
        status = IUCN_STATUS.get(row.get("s", {}).get("value", "").rsplit("/", 1)[-1])
        if status and "status" not in entry:
            entry.update(status=status, status_item=row["x"]["value"])
        if row.get("a") and "article" not in entry:
            entry["article"] = row["a"]["value"]
    return found


IMAGEINFO = {"prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": str(THUMB_WIDTH)}
# File titles that point to something other than a live animal in the wild.
NOT_A_FIELD_PHOTO = re.compile(
    r"\b(?:skeleton|specimens?|museum|taxiderm\w*|aquarium|captiv\w*|zoo|dead|carcass|stranded|caught|catch|"
    r"fisher\w*|market|maps?|range|distribution|drawing|illustration|plate|stamps?|coins?|logo|diagram|jaws?|"
    r"teeth|eggs?|hatchlings?|x-ray)\b", re.I)
SEARCH_CANDIDATES = 20


def commons_api(params: dict, fetch: Fetch) -> dict:
    return fetch("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({"action": "query", "format": "json", **params}))


def commons_photo(file_title: str, scientific: str, fetch: Fetch) -> tuple[dict | None, str]:
    """A photo record for one Commons file, or (None, reason it was refused)."""
    payload = commons_api({"titles": file_title, **IMAGEINFO}, fetch)
    pages = list(payload.get("query", {}).get("pages", {}).values())
    info = (pages[0].get("imageinfo") or [None])[0] if pages else None
    return judge_photo(file_title, info)


def category_photo(category: str, fetch: Fetch) -> tuple[dict | None, str]:
    """The best-ranked usable photo in the species' Commons category, for species whose Wikidata image fails.

    Commons search ranks the category's bitmap files; titles that suggest a
    specimen, captive animal, map or drawing are skipped.
    """
    payload = commons_api({"generator": "search", "gsrnamespace": "6", "gsrlimit": str(SEARCH_CANDIDATES),
                           "gsrsearch": f'incategory:"{category}" filetype:bitmap', **IMAGEINFO}, fetch)
    pages = sorted(payload.get("query", {}).get("pages", {}).values(), key=lambda page: page.get("index", 0))
    for page in pages:
        title = page.get("title", "")
        if NOT_A_FIELD_PHOTO.search(title):
            continue
        photo, reason = judge_photo(title, (page.get("imageinfo") or [None])[0])
        if photo:
            return photo, "ok"
    return None, f"no usable photo in Category:{category} ({len(pages)} files searched)"


def judge_photo(file_title: str, info: dict | None) -> tuple[dict | None, str]:
    if not info:
        return None, "file not found"
    if info.get("mime") not in PHOTO_TYPES:
        return None, f"not a photo ({info.get('mime')})"
    if int(info.get("width") or 0) < MIN_WIDTH:
        return None, "smaller than 800 px"
    meta = info.get("extmetadata", {})
    field = lambda name: meta.get(name, {}).get("value")
    licence = accepted_license(field("LicenseShortName"), field("LicenseUrl"))
    if not licence:
        return None, f"licence not accepted ({plain_text(field('LicenseShortName')) or 'none'})"
    # Some files ask for a specific credit line; otherwise credit the author.
    creator = plain_text(field("Attribution")) or plain_text(field("Artist"))
    if not creator and licence[0] not in {"CC0 1.0", "Public domain"}:
        return None, "no author to credit"
    title = file_title.removeprefix("File:")
    return {
        "file": file_title,
        "src": info.get("thumburl") or info["url"],
        "width": int(info.get("thumbwidth") or info["width"]),
        "height": int(info.get("thumbheight") or info["height"]),
        "source_page": info.get("descriptionurl") or "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(file_title.replace(" ", "_")),
        "title": re.sub(r"\.[a-z0-9]+$", "", title, flags=re.I),
        "creator": creator or "Unknown author",
        "license": licence[0],
        "license_url": licence[1],
    }, "ok"


def first_sentences(text: str, count: int = DESCRIPTION_SENTENCES) -> str:
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z])", re.sub(r"\s+", " ", text).strip())
    return " ".join(sentences[:count])


def wikipedia_description(article_url: str, fetch: Fetch) -> dict | None:
    title = article_url.rsplit("/wiki/", 1)[-1]
    payload = fetch("https://en.wikipedia.org/api/rest_v1/page/summary/" + title)
    text = first_sentences(payload.get("extract") or "")
    if not text:
        return None
    return {"text": text, "source": {"name": "Wikipedia", "title": urllib.parse.unquote(title).replace("_", " "),
                                     "url": article_url, "license": WIKIPEDIA_TEXT_LICENSE[0],
                                     "license_url": WIKIPEDIA_TEXT_LICENSE[1]}}


def update_profiles(sightings: dict, profiles: dict, fetch: Fetch, today: str,
                    refresh_photos: bool = False, pause: float = 0.0) -> tuple[dict, list[str]]:
    """Return the updated profiles payload and a log of what each species still lacks."""
    entries = dict(profiles.get("species", {}))
    species = sightings["species"]
    wikidata = wikidata_items([str(s["gbif_key"]) for s in species], fetch)
    short = [s for s in species if (not wikidata.get(str(s["gbif_key"]), {}).get("status")
                                    and not (entries.get(s["scientific"]) or {}).get("conservation"))
             or (not wikidata.get(str(s["gbif_key"]), {}).get("article")
                 and not ((entries.get(s["scientific"]) or {}).get("description") or {}).get("text"))]
    fallback = wikidata_fallback(short, fetch)
    log = []
    for item in species:
        scientific = item["scientific"]
        entry = dict(entries.get(scientific) or {})
        found = dict(wikidata.get(str(item["gbif_key"]), {}))
        extra = fallback.get(scientific, {})
        if not found.get("status") and extra.get("status"):
            found["status"], found["item"] = extra["status"], extra["status_item"]
        if not found.get("article") and extra.get("article"):
            found["article"] = extra["article"]
        if found.get("status"):
            entry["conservation"] = {"code": found["status"], "source": "IUCN Red List", "via": "Wikidata",
                                     "url": found["item"], "checked": today}
        elif not entry.get("conservation"):
            log.append(f"{scientific}: no conservation status on Wikidata")
        if not (entry.get("description") or {}).get("text"):
            description = wikipedia_description(found["article"], fetch) if found.get("article") else None
            if description:
                entry["description"] = description
            else:
                log.append(f"{scientific}: no description")
        if refresh_photos or not entry.get("photo"):
            file_title = entry.get("photo_file") or found.get("image")
            photo, reason = commons_photo(file_title, scientific, fetch) if file_title else (None, "no image on Wikidata")
            if not photo and not entry.get("photo_file"):
                # Wikidata's image is missing or unusable: look through the species' Commons category.
                photo, reason = category_photo(found.get("category") or scientific, fetch)
                reason = f"no usable image on Wikidata; {reason}" if not photo else reason
            if photo:
                photo["checked"] = today
            else:  # with --refresh-photos, a file that no longer qualifies is dropped
                log.append(f"{scientific}: no photo ({reason})")
            entry["photo"] = photo
        entries[scientific] = entry
        if pause:
            time.sleep(pause)
    payload = {"schema": SCHEMA, "note": profiles.get("note") or "", "species": entries}
    return payload, log


# Wikidata keeps the names of these species on the item filed under an older or
# differently spelled scientific name; the item for the current one is a stub.
NAMED_UNDER = {
    "Carcharhinus perezii": "Carcharhinus perezi",
    "Hypanus americanus": "Dasyatis americana",
    "Mobula alfredi": "Manta alfredi",
}


def name_items(scientific: list[str], fetch: Fetch) -> dict[str, str]:
    """Scientific name -> Wikidata item; of several items with that name, the one with most sitelinks."""
    values = " ".join(json.dumps(name) for name in scientific)
    query = ("SELECT ?n ?x ?links WHERE { VALUES ?n { " + values + " } ?x wdt:P225 ?n; wikibase:sitelinks ?links. }")
    payload = fetch("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(query))
    best: dict[str, tuple[int, str]] = {}
    for row in payload["results"]["bindings"]:
        name, item = row["n"]["value"], row["x"]["value"].rsplit("/", 1)[-1]
        rank = (int(row["links"]["value"]), item)
        if name not in best or rank > best[name]:
            best[name] = rank
    return {name: item for name, (_, item) in best.items()}


def entities(ids: list[str], fetch: Fetch) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for start in range(0, len(ids), 50):
        found.update(fetch("https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({
            "action": "wbgetentities", "format": "json", "ids": "|".join(ids[start:start + 50]),
            "props": "labels|aliases|claims", "languages": "|".join(NAME_LANGUAGES)}))["entities"])
    return found


def claim_values(entity: dict, prop: str) -> list:
    """Values of one property: preferred statements first, deprecated ones left out."""
    claims = [c for c in entity.get("claims", {}).get(prop, []) if c.get("rank") != "deprecated"
              and "datavalue" in c["mainsnak"]]
    claims.sort(key=lambda c: c.get("rank") != "preferred")
    return [c["mainsnak"]["datavalue"]["value"] for c in claims]


def names_of(entity: dict) -> dict:
    common: dict[str, list[str]] = {}
    for value in claim_values(entity, "P1843"):
        if value["language"] in NAME_LANGUAGES:
            common.setdefault(value["language"], []).append(value["text"])
    return {"labels": {code: label["value"] for code, label in sorted(entity.get("labels", {}).items())},
            "common": dict(sorted(common.items())),
            "aliases": {code: [alias["value"] for alias in values]
                        for code, values in sorted(entity.get("aliases", {}).items())}}


def synonym_names(known: dict[str, dict], fetch: Fetch) -> dict[str, list[str]]:
    """Scientific name -> the other scientific names Wikidata links to it (P1420, P566)."""
    linked = {name: [value["id"] for prop in ("P1420", "P566") for value in claim_values(entity, prop)]
              for name, entity in known.items()}
    found = entities(sorted({item for items in linked.values() for item in items}), fetch)
    return {name: sorted({taxon for item in items for taxon in claim_values(found[item], "P225")} - {name})
            for name, items in linked.items()}


def species_names(sightings: dict, fetch: Fetch, today: str) -> tuple[dict, list[str]]:
    scientific = sorted(s["scientific"] for s in sightings["species"])
    items = name_items(scientific, fetch)
    if any(name in NAMED_UNDER for name in scientific):
        older = name_items(sorted(NAMED_UNDER[name] for name in scientific if name in NAMED_UNDER), fetch)
        items.update({name: older[NAMED_UNDER[name]] for name in scientific
                      if NAMED_UNDER.get(name) in older})
    known = entities(sorted(items.values()), fetch)
    # Walk up the parent taxa (P171) as far as the family.
    ancestors: dict[str, dict] = {name: {} for name in items}
    at = {name: known[item] for name, item in items.items()}
    for _ in range(10):
        parents = {name: claim_values(entity, "P171")[0]["id"] for name, entity in at.items()
                   if "family" not in ancestors[name] and claim_values(entity, "P171")}
        if not parents:
            break
        found = entities(sorted(set(parents.values())), fetch)
        at = {name: found[parent] for name, parent in parents.items()}
        for name, entity in at.items():
            ranks = [value["id"] for value in claim_values(entity, "P105")]
            for rank, key in ((GENUS_RANK, "genus"), (FAMILY_RANK, "family")):
                if rank in ranks:
                    ancestors[name][key] = {"item": entity["id"], **names_of(entity)}
    synonyms = synonym_names({name: known[item] for name, item in items.items()}, fetch)
    for name, older in NAMED_UNDER.items():
        if name in synonyms:
            synonyms[name] = sorted({*synonyms[name], older} - {name})
    entries = {name: {"item": items[name], **names_of(known[items[name]]), "synonyms": synonyms[name],
                      **ancestors[name]}
               for name in scientific if name in items}
    payload = {"schema": NAMES_SCHEMA, "source": {"name": "Wikidata", "license": "CC0 1.0", "fetched": today},
               "species": entries}
    return payload, [f"{name}: no Wikidata item" for name in scientific if name not in items]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--refresh-photos", action="store_true", help="look up every photo again, not only missing ones")
    parser.add_argument("--names", action="store_true", help="only fetch the common names in the site's languages")
    args = parser.parse_args()
    sightings = json.loads(SIGHTINGS.read_text(encoding="utf-8"))
    if args.names:
        payload, log = species_names(sightings, http_json, dt.date.today().isoformat())
        NAMES_OUTPUT.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
        print(json.dumps({"species": len(payload["species"]), "missing": log}, ensure_ascii=False))
        return
    profiles = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else {}
    if profiles and profiles.get("schema") != SCHEMA:
        raise ValueError("Unsupported species profiles dataset")
    payload, log = update_profiles(sightings, profiles, http_json, dt.date.today().isoformat(),
                                   refresh_photos=args.refresh_photos, pause=1.0)
    OUTPUT.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"species": len(payload["species"]), "missing": log}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
