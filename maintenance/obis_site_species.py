"""Add OBIS species records near each marine dive site to its summary.

For every marine site with a summary, ask the Ocean Biodiversity Information
System (OBIS, https://obis.org) two things about a box of about 2 km around the
mapped point:

* ``/v3/statistics``: how many species have occurrence records there;
* ``/v3/checklist`` limited to a fixed list of well-known animals: which of
  them have records there, and how many.

``fetch`` caches one JSON file per site in data/obis-cache/ (gitignored) and
can be stopped and resumed. ``apply`` writes one sentence per site into
datasets/dive-site-summaries.json.gz and cites OBIS.

Usage: python maintenance/obis_site_species.py fetch|apply
"""
from __future__ import annotations

import gzip
import json
import math
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CANONICAL = ROOT / "datasets" / "dive-sites.js"
SUMMARIES = ROOT / "datasets" / "dive-site-summaries.json.gz"
CACHE = ROOT / "data" / "obis-cache"
API = "https://api.obis.org/v3"
USER_AGENT = "DiveAtlasDataBuild/1.0 (open-data enrichment)"
RETRIEVED_AT = "2026-12-15"
HALF_BOX_KM = 2.0
FRESHWATER = {"lake", "pool", "quarry", "river", "spring"}
MIN_SPECIES = 15  # below this the records are too thin to say anything useful

# WoRMS/OBIS taxon IDs (checked against /v3/taxon on 2026-12-15) -> common name.
NOTABLE = {
    105847: "whale shark", 1026118: "oceanic manta ray", 1042871: "reef manta ray",
    137206: "green sea turtle", 137207: "hawksbill sea turtle", 137205: "loggerhead sea turtle",
    214557: "whitetip reef shark", 217337: "grey reef shark", 105795: "blacktip reef shark",
    105816: "scalloped hammerhead", 105817: "great hammerhead", 313100: "zebra shark",
    105846: "nurse shark", 105843: "sand tiger shark", 105799: "tiger shark",
    105838: "great white shark", 220019: "pelagic thresher shark", 218945: "humphead wrasse",
    219074: "bumphead parrotfish", 127405: "ocean sunfish", 220227: "dugong",
    159509: "West Indian manatee", 275187: "pygmy seahorse", 273264: "mandarinfish",
    159353: "Atlantic goliath grouper", 127036: "dusky grouper", 255005: "Galápagos sea lion",
    255003: "California sea lion", 231410: "Cape fur seal", 137080: "grey seal",
    217426: "spotted eagle ray", 159559: "red lionfish", 125416: "red coral",
    282254: "weedy seadragon", 282248: "leafy seadragon", 342305: "giant Pacific octopus",
    217529: "ribbon eel", 137111: "bottlenose dolphin", 137092: "humpback whale",
}


def load_sites() -> list[list]:
    text = CANONICAL.read_text(encoding="utf-8-sig")
    marker = re.search(r"window\.DIVE_SITES_DATA\s*=\s*", text)
    return json.JSONDecoder().raw_decode(text, marker.end())[0]


def field(site: list, index: int):
    return site[index] if len(site) > index else None


def box(lat: float, lon: float) -> str:
    dlat = HALF_BOX_KM / 111.32
    dlon = HALF_BOX_KM / (111.32 * max(math.cos(math.radians(lat)), 0.05))
    s, n = max(lat - dlat, -90), min(lat + dlat, 90)
    w, e = max(lon - dlon, -180), min(lon + dlon, 180)
    return f"POLYGON(({w:.5f} {s:.5f},{e:.5f} {s:.5f},{e:.5f} {n:.5f},{w:.5f} {n:.5f},{w:.5f} {s:.5f}))"


def get(path: str, params: dict) -> dict:
    url = f"{API}/{path}?{urlencode(params)}"
    for attempt in range(5):
        try:
            with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=120) as response:
                return json.loads(response.read())
        except Exception as error:  # noqa: BLE001 - retry transient API failures
            if attempt == 4:
                raise
            print(f"retry {path}: {error}", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    raise AssertionError


def targets() -> list[tuple[str, float, float]]:
    with_summary = set(json.loads(gzip.decompress(SUMMARIES.read_bytes()))["bySiteId"])
    result = []
    for site in load_sites():
        site_id = str(field(site, 12) or "").lower()
        if site_id not in with_summary or site[1] is None or site[2] is None:
            continue
        if str(field(site, 14) or "").lower() in FRESHWATER:
            continue
        result.append((site_id, float(site[1]), float(site[2])))
    return result


def fetch_one(target: tuple[str, float, float]) -> None:
    site_id, lat, lon = target
    out = CACHE / f"{site_id}.json"
    if out.exists():
        return
    geometry = box(lat, lon)
    stats = get("statistics", {"geometry": geometry})
    notable = []
    if stats.get("species"):
        checklist = get("checklist", {"geometry": geometry, "taxonid": ",".join(map(str, NOTABLE)), "size": 100})
        notable = [[row["taxonID"], row.get("records", 0)] for row in checklist.get("results", [])
                   if row.get("taxonID") in NOTABLE]
    out.write_text(json.dumps({"stats": stats, "notable": notable, "geometry": geometry}), encoding="utf-8")


def fetch() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    todo = [t for t in targets() if not (CACHE / f"{t[0]}.json").exists()]
    print(f"{len(todo)} sites to fetch", flush=True)
    done = 0
    with ThreadPoolExecutor(max_workers=int(os.environ.get("OBIS_WORKERS", "8"))) as pool:
        for _ in pool.map(fetch_one, todo):
            done += 1
            if done % 500 == 0:
                print(f"{done}/{len(todo)}", flush=True)


def join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def sentence(record: dict) -> str | None:
    stats = record["stats"]
    species = stats.get("species") or 0
    if species < MIN_SPECIES:
        return None
    years = [y for y in stats.get("yearrange") or [] if y]
    span = f", made between {years[0]} and {years[1]}" if len(years) == 2 and years[0] != years[1] else ""
    text = f"The Ocean Biodiversity Information System (OBIS) has records of {species:,} species within about 2 km of the site{span}"
    notable = sorted(record["notable"], key=lambda row: -row[1])
    names = list(dict.fromkeys(NOTABLE[taxon] for taxon, _ in notable))[:4]
    if names:
        text += f", including {join(names)}"
    return text + "."


def apply() -> None:
    payload = json.loads(gzip.decompress(SUMMARIES.read_bytes()))
    by_site = payload["bySiteId"]
    applied = 0
    for path in sorted(CACHE.glob("*.json")):
        site_id = path.stem
        entry = by_site.get(site_id)
        if not entry:
            continue
        record = json.loads(path.read_text(encoding="utf-8"))
        text = sentence(record)
        if not text or "Ocean Biodiversity Information System" in entry.get("description", ""):
            continue
        if isinstance(entry.get("sources", [None])[0] if entry.get("sources") else None, list) or "status" not in entry:
            # Compact default entry: expand it so the OBIS source can sit beside the old one.
            defaults = payload["profileSnapshotDefaults"] if entry.get("type") == "profileSnapshot" else payload["defaults"]
            sources = []
            for raw in entry.get("sources", []):
                if not isinstance(raw, list):
                    sources.append(raw)
                    continue
                source = {"label": raw[0]}
                if len(raw) > 1 and raw[1]:
                    source["url"] = raw[1]
                if len(raw) > 2 and raw[2]:
                    source["referenceId"] = raw[2]
                if len(raw) > 3 and raw[3]:
                    source["claims"] = raw[3]
                kind = "snapshot" if entry.get("type") == "profileSnapshot" else ("linked" if source.get("url") else "named")
                source.update({k: v for k, v in payload["sourceDefaults"][kind].items() if k not in source})
                sources.append(source)
            entry = {
                "status": "published",
                "summaryReviewStatus": "open-data-synthesis",
                "language": "en",
                "authoringMethod": defaults.get("authoringMethod", "Template summary of catalogue fields"),
                "description": entry.get("description", ""),
                "evidenceNote": "",
                "sources": sources,
            }
        entry = dict(entry)
        entry["description"] = f"{entry.get('description', '').strip()} {text}".strip()
        note = entry.get("evidenceNote", "")
        entry["evidenceNote"] = (note + " " if note else "") + (
            "The species count comes from OBIS occurrence records in a box of about 2 km around the mapped point; "
            "records come from surveys and observations over many years and do not mean a species will be seen on a dive."
        )
        entry["sources"] = list(entry.get("sources", [])) + [{
            "label": "OBIS (Ocean Biodiversity Information System) occurrence statistics",
            "url": "https://obis.org/",
            "sourceClass": "biodiversity-occurrence-database",
            "retrievedAt": RETRIEVED_AT,
            "limitations": "Counts species with occurrence records near the point; record density reflects survey effort, not abundance.",
            "claims": ["species-records-nearby"],
        }]
        by_site[site_id] = entry
        applied += 1
    SUMMARIES.write_bytes(gzip.compress(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), compresslevel=9, mtime=0))
    print(f"Added OBIS species records to {applied} summaries")
    # The popup's one-sentence descriptions are built from these summaries.
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_site_descriptions.py")], check=True)


if __name__ == "__main__":
    {"fetch": fetch, "apply": apply}[sys.argv[1]]()
