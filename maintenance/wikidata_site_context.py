#!/usr/bin/env python3
"""Match dive sites to Wikidata items and write sourced context summaries.

Wikidata is CC0, so its structured facts (ship type, build and loss dates,
dimensions, lake depth and area) can be republished without a rights hold.
Every published sentence comes from a named Wikidata property, and each
summary links the Wikidata item plus its English Wikipedia article when one
exists.

Matching is deliberately conservative: a Wikidata item must be within a short
distance of the mapped site *and* share its name after removing generic
prefixes (SS, HMS, "wreck", ...). Distance alone never joins two records.

Usage:
  python maintenance/wikidata_site_context.py fetch   # query WDQS, write matches
  python maintenance/wikidata_site_context.py apply   # merge into summaries
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import re
import subprocess
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CANONICAL = ROOT / "datasets/dive-sites.js"
SUMMARIES = ROOT / "datasets/dive-site-summaries.json.gz"
MATCHES = ROOT / "maintenance/data/wikidata-site-context.json"
CACHE = ROOT / "data/wikidata-cache"
WDQS = "https://query.wikidata.org/sparql"
USER_AGENT = "DiveAtlasDataBuild/1.0 (open-data enrichment; https://diveatlas.site)"
RETRIEVED_AT = "2026-12-15"

# Candidate classes. Wrecks: explicit shipwreck items (P31 Q852190) and items
# whose significant event is a shipwrecking (P793 Q906512). One query for all of
# them is too large for WDQS, so they are fetched per class and latitude band,
# with labels in several languages: many wrecks only have a German, Dutch,
# Scandinavian or Japanese label.
WRECK_CLASSES = {"shipwreck": "?item wdt:P31 wd:Q852190 .", "wrecked": "?item wdt:P793 wd:Q906512 ."}
WRECK_BANDS = [(-90, -30), (-30, 0), (0, 20), (20, 35), (35, 45), (45, 52), (52, 58), (58, 90)]
WRECK_LANGS = "en de fr es it nl pt sv nb da fi pl el hr ja".split()
WRECK_BAND_QUERY = """
SELECT ?item ?coord ?label WHERE {
  %s ?item wdt:P625 ?coord .
  FILTER(geof:latitude(?coord) >= %d && geof:latitude(?coord) < %d)
  ?item rdfs:label ?label . FILTER(LANG(?label) IN (%s))
}"""
CANDIDATE_QUERIES = {
    "lake": """
SELECT ?item ?itemLabel ?coord WHERE {
  ?item wdt:P4511 [] ; wdt:P625 ?coord ; wdt:P31 ?cls .
  VALUES ?cls { wd:Q23397 wd:Q131681 wd:Q188025 wd:Q1311958 wd:Q3215290 wd:Q1898470 wd:Q204324 wd:Q9430 }
  ?item rdfs:label ?itemLabel . FILTER(lang(?itemLabel) = "en")
}""",
}

GENERIC_TOKENS = {
    "ss", "s", "ms", "mv", "m", "v", "hms", "hmas", "hmcs", "hmnzs", "hmt", "uss", "usat", "usns", "uscgc",
    "sms", "rms", "mt", "mts", "fv", "sv", "ps", "tss", "ts", "hnlms", "fs", "ins", "kri", "ss.",
    "wreck", "wrak", "wrack", "wrackt", "naufragio", "naufrágio", "epave", "épave", "relitto", "nave", "ship",
    "the", "of", "la", "le", "el", "il", "de", "del", "der", "die", "das", "lake", "lac", "lago", "see",
    "dive", "site", "steamer", "steamship", "shipwreck", "barge", "tug",
}


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\(.*?\)", " ", text)
    tokens = [t for t in re.split(r"[^a-z0-9]+", text) if t and t not in GENERIC_TOKENS]
    return " ".join(tokens)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def load_sites() -> list[list[Any]]:
    text = CANONICAL.read_text(encoding="utf-8-sig")
    marker = re.search(r"window\.DIVE_SITES_DATA\s*=\s*", text)
    sites, _ = json.JSONDecoder().raw_decode(text, marker.end())
    return sites


def sparql(query: str, cache_name: str) -> list[dict[str, Any]]:
    CACHE.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE / f"{cache_name}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))["results"]["bindings"]
    body = urlencode({"query": query}).encode()
    for attempt in range(4):
        try:
            request = Request(WDQS, data=body, headers={
                "Accept": "application/sparql-results+json", "User-Agent": USER_AGENT,
                "Content-Type": "application/x-www-form-urlencoded",
            })
            with urlopen(request, timeout=300) as response:
                raw = response.read()
            cache_file.write_bytes(raw)
            return json.loads(raw)["results"]["bindings"]
        except Exception as error:  # noqa: BLE001 - retry transient WDQS failures
            print(f"WDQS retry {attempt + 1}: {error}", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"WDQS query failed: {cache_name}")


def parse_point(value: str) -> tuple[float, float] | None:
    match = re.match(r"Point\(([-0-9.eE]+) ([-0-9.eE]+)\)", value or "")
    return (float(match.group(2)), float(match.group(1))) if match else None


def field(site: list[Any], index: int) -> Any:
    return site[index] if len(site) > index else None


def site_is_wreck(site: list[Any]) -> bool:
    features = " ".join(str(x) for x in (field(site, 16) or [])) + " " + str(field(site, 7) or "")
    return "wreck" in features.lower() or bool(re.search(r"wreck|wrak|wrack|naufrag|epave|épave|relitto", str(site[0]), re.I))


def site_is_lake(site: list[Any]) -> bool:
    setting = str(field(site, 14) or "").lower()
    return setting in {"lake", "quarry", "river"} or bool(re.search(r"lake|quarry|fresh", str(field(site, 7) or ""), re.I))


def name_match(site_names: list[str], label: str, exact_only: bool = False) -> bool:
    target = normalize(label)
    if len(target) < 3:
        return False
    for name in site_names:
        candidate = normalize(name)
        if not candidate:
            continue
        if candidate == target:
            return True
        if exact_only:
            continue
        # The Wikidata label may sit inside a longer site name ("Zenobia Wreck,
        # Cyprus"), but never the reverse: "Scapa Flow" must not match
        # "Rysa Little, Scapa Flow".
        if len(target) >= 5 and re.search(rf"(^| ){re.escape(target)}( |$)", candidate):
            return True
    return False


def match_candidates(kind: str, max_distance_m: float, near_m: float | None = None) -> list[dict[str, Any]]:
    near_m = max_distance_m if near_m is None else near_m
    if kind == "wreck":
        langs = ",".join(f'"{lang}"' for lang in WRECK_LANGS)
        rows = [row for name, clause in WRECK_CLASSES.items() for lo, hi in WRECK_BANDS
                for row in sparql(WRECK_BAND_QUERY % (clause, lo, hi, langs), f"wreck-{name}_{lo}_{hi}")]
    else:
        rows = sparql(CANDIDATE_QUERIES[kind], f"candidates-{kind}")
    items: dict[str, dict[str, Any]] = {}
    for row in rows:
        qid = row["item"]["value"].rsplit("/", 1)[-1]
        label = (row.get("label") or row.get("itemLabel") or {}).get("value", "")
        point = parse_point(row.get("coord", {}).get("value", ""))
        if not point or re.fullmatch(r"Q\d+", label):
            continue
        item = items.setdefault(qid, {"qid": qid, "label": label, "labels": [], "points": []})
        if label not in item["labels"]:
            item["labels"].append(label)  # the wreck query returns one row per language label
        if point not in item["points"]:
            item["points"].append(point)
    # Grid index by 0.1 degree for fast proximity lookups.
    grid: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for item in items.values():
        for lat, lon in item["points"]:
            grid.setdefault((int(math.floor(lat * 10)), int(math.floor(lon * 10))), []).append({**item, "lat": lat, "lon": lon})
    matches = []
    check = site_is_wreck if kind == "wreck" else site_is_lake
    for site in load_sites():
        if not check(site) or site[1] is None or site[2] is None:
            continue
        lat, lon = float(site[1]), float(site[2])
        names = [str(site[0])] + [part.strip() for part in str(field(site, 11) or "").split("|") if part.strip()]
        gy, gx = int(math.floor(lat * 10)), int(math.floor(lon * 10))
        best = None
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-2, -1, 0, 1, 2):
                for item in grid.get((gy + dy, gx + dx), []):
                    distance = haversine_m(lat, lon, item["lat"], item["lon"])
                    if distance > max_distance_m:
                        continue
                    # Wikidata often places a wreck only roughly; beyond the near radius
                    # the whole site name must equal the wreck's name.
                    exact = distance > near_m
                    label = next((l for l in item["labels"] if name_match(names, l, exact) and len(normalize(l)) >= 5 * exact), None)
                    if label and (best is None or distance < best[0]):
                        best = (distance, {**item, "label": label})
        if best:
            matches.append({
                "siteId": str(field(site, 12)).lower(), "siteName": site[0], "country": field(site, 9), "kind": kind,
                "qid": best[1]["qid"], "wikidataLabel": best[1]["label"], "distanceM": round(best[0]),
            })
    return matches


DETAIL_QUERY = """
SELECT ?item ?itemLabel ?itemDescription ?article ?typeLabel ?inception ?serviceEntry ?retirement ?dissolved
       ?length ?tonnage ?operatorLabel ?builderLabel ?registryLabel ?depth ?area ?eventLabel ?eventDate
       ?causeLabel ?deaths ?heritageLabel WHERE {
  VALUES ?item { %s }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
  OPTIONAL { ?item wdt:P31 ?type . }
  OPTIONAL { ?item wdt:P571 ?inception . }
  OPTIONAL { ?item wdt:P729 ?serviceEntry . }
  OPTIONAL { ?item wdt:P730 ?retirement . }
  OPTIONAL { ?item wdt:P576 ?dissolved . }
  OPTIONAL { ?item p:P2043/psn:P2043/wikibase:quantityAmount ?length . }
  OPTIONAL { ?item wdt:P1093 ?tonnage . }
  OPTIONAL { ?item wdt:P137 ?operator . }
  OPTIONAL { ?item wdt:P176 ?builder . }
  OPTIONAL { ?item wdt:P8047 ?registry . }
  OPTIONAL { ?item p:P4511/psn:P4511/wikibase:quantityAmount ?depth . }
  OPTIONAL { ?item p:P2046/psn:P2046/wikibase:quantityAmount ?area . }
  OPTIONAL { ?item p:P793 ?es . ?es ps:P793 ?event . OPTIONAL { ?es pq:P585 ?eventDate . } }
  OPTIONAL { ?item wdt:P770 ?cause . }
  OPTIONAL { ?item wdt:P1120 ?deaths . }
  OPTIONAL { ?item wdt:P1435 ?heritage . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}"""


def fetch_details(qids: list[str]) -> dict[str, dict[str, Any]]:
    details: dict[str, dict[str, Any]] = {}
    for start in range(0, len(qids), 60):
        chunk = qids[start:start + 60]
        rows = sparql(DETAIL_QUERY % " ".join(f"wd:{q}" for q in chunk), f"details-{hashlib.sha1(' '.join(chunk).encode()).hexdigest()[:16]}")
        for row in rows:
            qid = row["item"]["value"].rsplit("/", 1)[-1]
            entry = details.setdefault(qid, {"types": [], "events": [], "operators": [], "builders": [], "registry": [], "heritage": [], "causes": []})
            def val(key: str) -> str:
                return row.get(key, {}).get("value", "")
            for key in ("itemLabel", "itemDescription", "article", "inception", "serviceEntry", "retirement",
                        "dissolved", "length", "tonnage", "depth", "area", "deaths"):
                if val(key) and key not in entry and not re.fullmatch(r"Q\d+", val(key)):
                    entry[key] = val(key)
            for key, bucket in (("typeLabel", "types"), ("operatorLabel", "operators"), ("builderLabel", "builders"),
                                ("registryLabel", "registry"), ("heritageLabel", "heritage"), ("causeLabel", "causes")):
                value = val(key)
                if value and not re.fullmatch(r"Q\d+", value) and value not in entry[bucket]:
                    entry[bucket].append(value)
            if val("eventLabel") and not re.fullmatch(r"Q\d+", val("eventLabel")):
                event = [val("eventLabel"), val("eventDate")]
                if event not in entry["events"]:
                    entry["events"].append(event)
    return details


def fetch() -> None:
    matches = match_candidates("wreck", 12000, near_m=5000) + match_candidates("lake", 3000)
    seen: set[str] = set()
    unique = []
    for match in matches:  # one Wikidata context per site; wreck wins over lake
        if match["siteId"] not in seen:
            seen.add(match["siteId"])
            unique.append(match)
    details = fetch_details(sorted({m["qid"] for m in unique}))
    for match in unique:
        match["facts"] = details.get(match["qid"], {})
    MATCHES.parent.mkdir(parents=True, exist_ok=True)
    MATCHES.write_text(json.dumps({
        "schema": "dive-site-wikidata-context-v1",
        "retrievedAt": RETRIEVED_AT,
        "licence": "Wikidata structured data is CC0 1.0",
        "matchRule": "A Wikidata label in any of the fetched languages (generic ship/lake prefixes removed) appears in full in the site name within 5 km for wrecks (3 km for lakes), or equals the whole site name within 12 km for wrecks.",
        "matches": sorted(unique, key=lambda m: m["siteId"]),
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {len(unique)} matches to {MATCHES}")


# ---------------------------------------------------------------- prose

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def wd_date(value: str, *, full: bool = True) -> str:
    match = re.match(r"(-?\d{4})-(\d{2})-(\d{2})", value or "")
    if not match:
        return ""
    year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
    if year <= 0:
        return ""
    # WDQS returns year-precision dates as YYYY-01-01; only trust day precision
    # when the day/month are not both 1.
    if not full or (month == 1 and day == 1):
        return str(year)
    return f"{day} {MONTHS[month - 1]} {year}"


def number(value: str, digits: int = 0) -> str:
    try:
        amount = float(value)
    except (TypeError, ValueError):
        return ""
    if amount <= 0:
        return ""
    text = f"{amount:,.{digits}f}"
    return text.rstrip("0").rstrip(".") if digits else text


def sentence_case_description(text: str) -> str:
    text = text.strip().rstrip(".")
    return text


LOSS_EVENTS = re.compile(r"shipwreck|sinking|scuttl|capsiz|wreck|torpedo|ran aground|grounding|explosion|sunk", re.I)


VESSEL_WORDS = re.compile(r"ship|wreck|vessel|steamer|submarine|u-boat|boat|freighter|tanker|liner|frigate|destroyer|cruiser|battleship|schooner|barque|brig|ferry|trawler|tug|barge|galleon|corvette|minesweeper|carrier|maru|gunboat|yacht|collier|aircraft", re.I)


def is_vessel(facts: dict[str, Any]) -> bool:
    text = " ".join([facts.get("itemDescription", "")] + facts.get("types", []))
    return bool(VESSEL_WORDS.search(text)) and not re.search(r"\b(reef|island|park|preserve|bay|lighthouse)\b", facts.get("itemDescription", ""), re.I)


def wreck_prose(match: dict[str, Any]) -> tuple[str, list[str]]:
    facts = match["facts"]
    if not is_vessel(facts):
        return "", []
    label = re.sub(r"\s*\(.*?\)", "", facts.get("itemLabel") or match["wikidataLabel"]).strip()
    description = sentence_case_description(facts.get("itemDescription", ""))
    claims: list[str] = []
    sentences: list[str] = []
    if description and not re.fullmatch(r"(ship|shipwreck|wreck)", description, re.I):
        article = "an" if description[:1].lower() in "aeiou" else "a"
        if re.match(r"(a|an|the) ", description, re.I):
            sentences.append(f"The wreck here is identified as {label}, {description}.")
        else:
            sentences.append(f"The wreck here is identified as {label}, {article} {description}.")
        claims.append("identity-description")
    else:
        sentences.append(f"The wreck here is identified as {label}.")
        claims.append("identity")
    built = wd_date(facts.get("inception", ""), full=False) or wd_date(facts.get("serviceEntry", ""), full=False)
    if built and built in description:
        built = ""  # already stated in the item description
    builders = [b for b in facts.get("builders", [])[:1] if b.split()[0].lower() not in description.lower()]
    length = number(facts.get("length", ""), 1)
    tonnage = number(facts.get("tonnage", ""))
    build_bits = []
    if builders and built:
        build_bits.append(f"was built by {builders[0]} in {built}")
    elif builders:
        build_bits.append(f"was built by {builders[0]}")
    elif built:
        build_bits.append(f"dates from {built}")
    size = []
    if length:
        size.append(f"{length} m long")
    if tonnage:
        size.append(f"{tonnage} gross tons")
    if build_bits or size:
        text = "It " + (build_bits[0] if build_bits else "was")
        if size:
            text += (" and was " if build_bits else " ") + " and ".join(size)
        sentences.append(text + ".")
        claims += (["built"] if build_bits else []) + (["dimensions"] if size else [])
    loss = None
    for event, date in facts.get("events", []):
        if LOSS_EVENTS.search(event):
            loss = (event, wd_date(date))
            break
    # Service retirement is not a sinking date, so it is never used here.
    lost_date = loss[1] if loss and loss[1] else ""
    end_date = "" if lost_date else wd_date(facts.get("dissolved", ""))
    causes = [c for c in facts.get("causes", []) if c][:1]
    on = "on" if len(lost_date) > 4 else "in"
    if lost_date and lost_date not in description:
        cause = f", caused by {causes[0].lower()}" if causes else ""
        sentences.append(f"Wikidata records it as lost {on} {lost_date}{cause}.")
        claims += ["loss-date"] + (["loss-cause"] if causes else [])
    elif end_date and end_date not in description:
        sentences.append(f"Wikidata gives its end date as {end_date}.")
        claims.append("end-date")
    deaths = number(facts.get("deaths", ""))
    if deaths:
        sentences.append(f"Wikidata records {deaths} deaths in the loss, so treat the wreck as a grave site.")
        claims.append("casualties")
    heritage = [h for h in facts.get("heritage", []) if h][:1]
    if heritage:
        name = heritage[0]
        if "national register of historic places" in name.lower():
            sentences.append("It is listed on the US National Register of Historic Places.")
        else:
            sentences.append(f"Its heritage designation is: {name}.")
        claims.append("heritage-designation")
    return " ".join(sentences), claims


def lake_prose(match: dict[str, Any]) -> tuple[str, list[str]]:
    facts = match["facts"]
    label = facts.get("itemLabel") or match["wikidataLabel"]
    description = sentence_case_description(facts.get("itemDescription", ""))
    sentences, claims = [], []
    if description:
        article = "an" if description[:1].lower() in "aeiou" else "a"
        prefix = "" if re.match(r"(a|an|the) ", description, re.I) else f"{article} "
        sentences.append(f"{label} is {prefix}{description}.")
        claims.append("identity-description")
    depth = number(facts.get("depth", ""), 1)
    area = number(facts.get("area", ""), 2)
    if depth and area:
        sentences.append(f"Wikidata gives it a maximum depth of {depth} m and a surface area of {area} km².")
        claims += ["water-body-depth", "water-body-area"]
    elif depth:
        sentences.append(f"Wikidata gives it a maximum depth of {depth} m.")
        claims.append("water-body-depth")
    elif area:
        sentences.append(f"Wikidata gives it a surface area of {area} km².")
        claims.append("water-body-area")
    created = wd_date(facts.get("inception", ""), full=False)
    if created:
        sentences.append(f"It dates from {created}.")
        claims.append("inception")
    return " ".join(sentences), claims


def normalize_area(match: dict[str, Any]) -> None:
    # P2046 quantities normalised by WDQS (psn:) are in square metres.
    area = match["facts"].get("area")
    if area:
        try:
            match["facts"]["area"] = str(float(area) / 1_000_000)
        except ValueError:
            match["facts"].pop("area", None)


def apply() -> None:
    payload = json.loads(gzip.decompress(SUMMARIES.read_bytes()))
    by_site = payload["bySiteId"]
    context = json.loads(MATCHES.read_text(encoding="utf-8"))
    applied = skipped = 0
    for match in context["matches"]:
        if match["kind"] == "lake":
            normalize_area(match)
        prose, claims = (wreck_prose if match["kind"] == "wreck" else lake_prose)(match)
        if len(claims) < 2:  # identity alone adds too little over the category sentence
            skipped += 1
            continue
        site_id = match["siteId"]
        existing = by_site.get(site_id)
        if not existing:
            # A first summary can publish a new static page and destination,
            # which needs its own photo and review; only enrich existing pages.
            skipped += 1
            continue
        defaults = payload["profileSnapshotDefaults"] if (existing or {}).get("type") == "profileSnapshot" else payload["defaults"]
        if existing and existing.get("authoringMethod") not in (None, defaults.get("authoringMethod")):
            skipped += 1  # keep hand-checked syntheses untouched
            continue
        qid = match["qid"]
        facts = match["facts"]
        sources = [{
            "label": f"Wikidata: {facts.get('itemLabel') or match['wikidataLabel']} ({qid})",
            "url": f"https://www.wikidata.org/wiki/{qid}",
            "sourceClass": "open-knowledge-base-cc0",
            "retrievedAt": context["retrievedAt"],
            "limitations": (
                f"Matched by name within {match['distanceM']:,} m of the mapped site. Wikidata is community-edited; "
                "dates and dimensions describe the vessel or water body, not present dive conditions."
            ),
            "claims": claims,
        }]
        if facts.get("article"):
            title = facts["article"].rsplit("/", 1)[-1].replace("_", " ")
            from urllib.parse import unquote
            sources.append({
                "label": f"Wikipedia: {unquote(title)}",
                "url": facts["article"],
                "sourceClass": "encyclopedia-article",
                "retrievedAt": context["retrievedAt"],
                "limitations": "Further reading linked from the Wikidata item; the summary text above uses Wikidata fields only.",
                "claims": ["further-reading"],
            })
        old_description = (existing or {}).get("description", "")
        old_sources = []
        for source in (existing or {}).get("sources", []):
            if isinstance(source, list):
                entry = {"label": source[0]}
                if len(source) > 1 and source[1]:
                    entry["url"] = source[1]
                if len(source) > 2 and source[2]:
                    entry["referenceId"] = source[2]
                if len(source) > 3 and source[3]:
                    entry["claims"] = source[3]
                if existing.get("type") == "profileSnapshot":
                    entry.update({k: v for k, v in payload["sourceDefaults"]["snapshot"].items() if k not in entry})
                else:
                    kind = "linked" if entry.get("url") else "named"
                    entry.update({k: v for k, v in payload["sourceDefaults"][kind].items() if k not in entry})
                old_sources.append(entry)
            else:
                old_sources.append(source)
        description = prose if not old_description else f"{prose} {old_description}"
        by_site[site_id] = {
            "status": "published",
            "summaryReviewStatus": "open-data-synthesis",
            "language": "en",
            "authoringMethod": "Deterministic summary of a name- and coordinate-matched Wikidata item (CC0)",
            "description": description,
            "evidenceNote": (
                f"Matched to Wikidata item {qid} by name within {match['distanceM']:,} m. Historical and physical facts "
                + ("come from Wikidata; they do not describe current visibility, currents, access or the wreck's present state."
                   if match["kind"] == "wreck" else
                   "come from Wikidata and describe the whole lake, not this entry point or current dive conditions.")
            ),
            "sources": sources + old_sources,
        }
        applied += 1
    payload["bySiteId"] = dict(sorted(by_site.items()))
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    SUMMARIES.write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))
    print(f"Applied {applied} Wikidata summaries; skipped {skipped}")
    # The popup's one-sentence descriptions are built from these summaries.
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_site_descriptions.py")], check=True)


if __name__ == "__main__":
    {"fetch": fetch, "apply": apply}[sys.argv[1] if len(sys.argv) > 1 else "fetch"]()
