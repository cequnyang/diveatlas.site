"""Publish plain-language rewrites of the source-checked site drafts.

The research drafts in data/content-enrichment-local/v1/sites/ (gitignored)
compare each site's public sources and record what they say. Their overviews
were written as audit notes ("the profile describes ... unverified"), so each
one was rewritten into one to three plain sentences that keep only facts the
draft already states. The rewrites live in maintenance/data/site-draft-rewrites.tsv
(``id8<TAB>text``, where id8 is the first eight characters of the site UUID).

Usage: python maintenance/apply_site_draft_rewrites.py [--drafts DIR]
"""
from __future__ import annotations

import argparse
import gzip
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMMARIES = ROOT / "datasets" / "dive-site-summaries.json.gz"
REWRITES = Path(__file__).with_name("data") / "site-draft-rewrites.tsv"
DEFAULT_DRAFTS = ROOT / "data" / "content-enrichment-local" / "v1" / "sites"
WIKIDATA_METHOD = "Deterministic summary of a name- and coordinate-matched Wikidata item (CC0)"


def source_class(label: str, publisher: str) -> str:
    text = f"{label} {publisher}".casefold()
    if "ssi" in text or "scubago" in text:
        return "SSI-dive-site-profile"
    if "padi" in text:
        return "PADI-contributor-site-profile"
    if any(word in text for word in ("government", "ministry", "authority", "municipal", "national park",
                                     "heritage", "fish & wildlife", "register", "university", "inventory")):
        return "official-or-academic-reference"
    if any(word in text for word in ("tourism", "visit ", "convention")):
        return "official-tourism-guide"
    return "dive-site-reference"


def expand(existing: dict, payload: dict) -> list[dict]:
    """Return the entry's current sources as full dicts (compact tuples expanded)."""
    result = []
    snapshot = existing.get("type") == "profileSnapshot"
    for source in existing.get("sources", []):
        if not isinstance(source, list):
            result.append(source)
            continue
        entry = {"label": source[0]}
        if len(source) > 1 and source[1]:
            entry["url"] = source[1]
        if len(source) > 2 and source[2]:
            entry["referenceId"] = source[2]
        if len(source) > 3 and source[3]:
            entry["claims"] = source[3]
        kind = "snapshot" if snapshot else ("linked" if entry.get("url") else "named")
        entry.update({k: v for k, v in payload["sourceDefaults"][kind].items() if k not in entry})
        result.append(entry)
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--drafts", type=Path, default=DEFAULT_DRAFTS)
    args = parser.parse_args()

    rewrites = {}
    for line in REWRITES.read_text(encoding="utf-8").splitlines():
        key, _, text = line.partition("\t")
        if key and text.strip():
            rewrites[key] = text.strip()

    drafts = {}
    for path in sorted(args.drafts.glob("*.json")):
        draft = json.loads(path.read_text(encoding="utf-8"))
        drafts.setdefault(draft["site_id"][:8], []).append(draft)

    payload = json.loads(gzip.decompress(SUMMARIES.read_bytes()))
    by_site = payload["bySiteId"]
    counts = {"applied": 0, "no-draft": 0, "ambiguous": 0, "no-summary": 0, "reviewed": 0}
    for key, text in sorted(rewrites.items()):
        matches = drafts.get(key, [])
        if not matches:
            counts["no-draft"] += 1
            continue
        if len(matches) > 1:
            counts["ambiguous"] += 1
            continue
        draft = matches[0]
        site_id = draft["site_id"]
        existing = by_site.get(site_id)
        if not existing:
            counts["no-summary"] += 1  # a first summary would publish a new page; leave for review
            continue
        defaults = payload["profileSnapshotDefaults"] if existing.get("type") == "profileSnapshot" else payload["defaults"]
        method = existing.get("authoringMethod")
        if method not in (None, defaults.get("authoringMethod"), WIKIDATA_METHOD):
            counts["reviewed"] += 1  # keep hand-checked syntheses untouched
            continue
        new_sources = []
        for source in draft.get("sources", []):
            url = source.get("url")
            if not url:
                continue
            new_sources.append({
                "label": source.get("label") or source.get("publisher") or url,
                "url": url,
                "sourceClass": source_class(source.get("label", ""), source.get("publisher", "")),
                "retrievedAt": source.get("retrieved_at") or source.get("checked_at"),
                "limitations": source.get("limitations")
                or "Describes the site's features; it is not a current-conditions report.",
                "claims": ["site-description"],
            })
        if not new_sources:
            counts["no-draft"] += 1
            continue
        old_sources = expand(existing, payload)
        old_description = existing.get("description", "")
        if method == WIKIDATA_METHOD:
            description = f"{old_description} {text}"  # history first, then what divers find
            status, authoring = existing["summaryReviewStatus"], f"{method}; plus a rewrite of a source-checked research draft"
            note = existing.get("evidenceNote", "")
        else:
            description = f"{text} {old_description}".strip()
            status, authoring = "source-checked-synthesis", "Plain-language rewrite of a source-checked research draft"
            note = ""
        note = (note + " " if note else "") + (
            "The site description is rewritten from a research draft that compared the listed sources. "
            "It describes the site's features, not current visibility, currents, access or wildlife."
        )
        by_site[site_id] = {
            "status": "published",
            "summaryReviewStatus": status,
            "language": "en",
            "authoringMethod": authoring,
            "description": description,
            "evidenceNote": note,
            "sources": new_sources + old_sources,
        }
        counts["applied"] += 1

    SUMMARIES.write_bytes(gzip.compress(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), compresslevel=9, mtime=0))
    print(counts)
    # The popup's one-sentence descriptions are built from these summaries.
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_site_descriptions.py")], check=True)


if __name__ == "__main__":
    main()
