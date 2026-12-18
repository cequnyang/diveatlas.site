#!/usr/bin/env python3
"""Build the historical-wreck map layer from a Wikidata shipwreck snapshot.

Input is a WDQS JSON response (item, itemLabel, itemDescription, coord,
article), normally from maintenance/fetch_wikidata_wrecks.py. A response cut
off by the server is still read with a tolerant row parser.

Each wreck gets an approximate seabed depth from the local GEBCO sample grid
(data/depth_samples, 7.4 km cells). That cell value is a regional hint for the
surrounding water, not the depth of the wreck itself, so the map labels it as
such. Wrecks too deep to dive are kept and flagged instead of removed.

Output rows: [lat, lon, name, qid, description, enwikiTitle, depthM|null, band]
band: 0 = recreational (<= 40 m), 1 = technical (40-100 m),
      2 = beyond diving (> 100 m), 3 = no sea depth (coastal/inland cell)

Usage: python maintenance/build_wreck_layer.py <wdqs-response.json>
"""

from __future__ import annotations

import gzip
import json
import math
import re
import struct
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_ROOT = ROOT / "data/depth_samples"
OUTPUT = ROOT / "datasets/wikidata-wrecks-v1.json.gz"
CHUNK_DEGREES = 15
GRID_SIZE = 225


def recover_rows(text: str) -> list[dict[str, str]]:
    rows = []
    for block in text.split("}, {"):
        def value(key: str) -> str:
            match = re.search(rf'"{key}" : \{{[^}}]*?"value" : "((?:[^"\\]|\\.)*)"', block)
            return json.loads(f'"{match.group(1)}"') if match else ""
        item, coord, label = value("item"), value("coord"), value("itemLabel")
        if item and coord and label:
            rows.append({"item": item, "coord": coord, "label": label,
                         "description": value("itemDescription"), "article": value("article")})
    return rows


class DepthGrid:
    def __init__(self) -> None:
        self.cache: dict[tuple[int, int], bytes | None] = {}

    def elevation(self, lat: float, lon: float) -> int | None:
        x = max(0, min(360 // CHUNK_DEGREES - 1, math.floor((lon + 180) / CHUNK_DEGREES)))
        y = max(0, min(180 // CHUNK_DEGREES - 1, math.floor((90 - lat) / CHUNK_DEGREES)))
        if (y, x) not in self.cache:
            path = SAMPLE_ROOT / str(y) / f"{x}.bin.gz"
            self.cache[(y, x)] = gzip.decompress(path.read_bytes()) if path.is_file() else None
        payload = self.cache[(y, x)]
        if payload is None:
            return None
        per_degree = GRID_SIZE / CHUNK_DEGREES
        column = max(0, min(GRID_SIZE - 1, math.floor((lon - (-180 + x * CHUNK_DEGREES)) * per_degree)))
        row = max(0, min(GRID_SIZE - 1, math.floor(((90 - y * CHUNK_DEGREES) - lat) * per_degree)))
        return struct.unpack_from("<h", payload, 2 * (row * GRID_SIZE + column))[0]


def band(depth: int | None) -> int:
    if depth is None:
        return 3
    return 0 if depth <= 40 else 1 if depth <= 100 else 2


def main(source: Path) -> None:
    text = source.read_text(encoding="utf-8", errors="ignore")
    try:  # complete responses (fetch_wikidata_wrecks.py); else recover rows
        rows = [{
            "item": b["item"]["value"], "coord": b.get("coord", {}).get("value", ""),
            "label": b.get("itemLabel", {}).get("value", ""),
            "description": b.get("itemDescription", {}).get("value", ""),
            "article": b.get("article", {}).get("value", ""),
            "kind": b.get("kind", {}).get("value", "wreck"),
        } for b in json.loads(text)["results"]["bindings"]]
    except (json.JSONDecodeError, KeyError):
        rows = recover_rows(text)
    grid = DepthGrid()
    by_qid: dict[str, list] = {}
    for row in rows:
        qid = row["item"].rsplit("/", 1)[-1]
        point = re.match(r"Point\(([-0-9.eE]+) ([-0-9.eE]+)\)", row["coord"])
        if not point or re.fullmatch(r"Q\d+", row["label"]) or qid in by_qid:
            continue
        lon, lat = float(point.group(1)), float(point.group(2))
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        elevation = grid.elevation(lat, lon)
        depth = -elevation if elevation is not None and elevation < 0 else None
        if row.get("kind") == "decommissioned" and depth is None:
            continue  # decommissioned vessel ashore or in port, not a wreck
        title = unquote(row["article"].rsplit("/", 1)[-1]).replace("_", " ") if row["article"] else ""
        by_qid[qid] = [round(lat, 5), round(lon, 5), row["label"], qid,
                       row["description"][:160], title, depth, band(depth)]
    records = sorted(by_qid.values(), key=lambda r: (r[0], r[1]))
    payload = {
        "schema": "wikidata-wrecks-v1",
        "retrievedAt": "2026-12-15",
        "licence": "Wikidata CC0 1.0; depth hint from GEBCO 2026 2-arc-minute grid",
        "fields": ["lat", "lon", "name", "qid", "description", "enwiki", "depthM", "band"],
        "rows": records,
    }
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUTPUT.write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))
    counts = [sum(1 for r in records if r[7] == b) for b in range(4)]
    print(f"Wrote {len(records):,} wrecks ({len(encoded):,} -> {OUTPUT.stat().st_size:,} bytes); bands {counts}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
