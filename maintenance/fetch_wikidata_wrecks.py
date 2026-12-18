#!/usr/bin/env python3
"""Fetch Wikidata wreck candidates tile by tile for the historical-wreck layer.

One global query was cut off by WDQS at ~32 MB, and it also missed wrecks that
Wikidata types only by vessel class (e.g. the Coron Bay seaplane tender
Akitsushima is a "seaplane tender" with a sinking event, not a "shipwreck").

Each tile asks for items with coordinates in a lon/lat box that are
  - typed shipwreck / wreck site, or have a shipwrecking event, or
  - a vessel (any watercraft subclass) with a loss event (sinking, scuttling,
    destruction ...) or an end date, or decommissioned and positioned at sea,
excluding museum ships, broken-up / scrapped vessels and heritage-listed ships.
Tiles that time out are split into four and retried.

Output: a WDQS-shaped JSON file that maintenance/build_wreck_layer.py reads.
Usage: python maintenance/fetch_wikidata_wrecks.py <output.json>
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

WDQS = "https://query.wikidata.org/sparql"
USER_AGENT = "DiveAtlasDataBuild/1.0 (open-data enrichment)"
QUERY = """
SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord ?article ?kind WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerSouthWest "Point(%(w)s %(s)s)"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(%(e)s %(n)s)"^^geo:wktLiteral .
  }
  {
    { ?item wdt:P31 wd:Q852190 . } UNION { ?item wdt:P31 wd:Q1155015 . }
    UNION { ?item wdt:P793 wd:Q906512 . }
    BIND("wreck" AS ?kind)
  } UNION {
    ?item wdt:P31/wdt:P279* wd:Q1229765 .
    {
      # sinking, scuttling, destruction, explosion, collision, disappearance,
      # rediscovery, salvage, sinking of the RMS Lusitania
      VALUES ?loss { wd:Q30880545 wd:Q1786766 wd:Q17781833 wd:Q179057 wd:Q2192508
                     wd:Q3030513 wd:Q38131096 wd:Q107281362 wd:Q5551560 }
      ?item wdt:P793 ?loss .
      BIND("lost" AS ?kind)
    } UNION {
      ?item wdt:P576 [] .
      BIND("lost" AS ?kind)
    } UNION {
      # decommissioned only: kept by the builder if the position is at sea
      ?item wdt:P793 wd:Q7497952 .
      BIND("decommissioned" AS ?kind)
    }
    # Vessels only: protected wreck sites carry heritage designations too.
    FILTER NOT EXISTS { ?item wdt:P31 wd:Q575727 . }
    FILTER NOT EXISTS { ?item wdt:P793 ?kept . VALUES ?kept { wd:Q575727 wd:Q336332 wd:Q9393330 } }
    FILTER NOT EXISTS { ?item wdt:P1435 [] . }
  }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,es,it,nl,ja". }
}"""


def run(box: tuple[float, float, float, float]) -> list[dict] | None:
    w, s, e, n = box
    body = urlencode({"query": QUERY % {"w": w, "s": s, "e": e, "n": n}}).encode()
    request = Request(WDQS, data=body, headers={
        "Accept": "application/sparql-results+json", "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=90) as response:
                return json.loads(response.read())["results"]["bindings"]
        except json.JSONDecodeError:
            return None  # truncated by a server timeout: split the tile
        except Exception as error:  # noqa: BLE001
            status = getattr(error, "code", None)
            if status in (429, 503):
                time.sleep(10 * (attempt + 1))
                continue
            if status in (500, 502, 504) or "timed out" in str(error):
                return None
            print(f"  error {box}: {error}", file=sys.stderr)
            time.sleep(3)
    return None


def fetch(box: tuple[float, float, float, float], rows: list[dict], depth: int = 0) -> None:
    result = run(box)
    if result is None and depth < 4:
        w, s, e, n = box
        mx, my = (w + e) / 2, (s + n) / 2
        for sub in ((w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)):
            fetch(sub, rows, depth + 1)
        return
    if result is None:
        print(f"  gave up on {box}", file=sys.stderr)
        return
    rows.extend(result)
    print(f"  {box}: {len(result)}", file=sys.stderr)


def main(output: Path) -> None:
    rows: list[dict] = []
    step = 30
    for s in range(-90, 90, step):
        for w in range(-180, 180, step):
            fetch((w, s, w + step, s + step), rows)
            time.sleep(1)
    output.write_text(json.dumps({"head": {}, "results": {"bindings": rows}}, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(rows):,} rows to {output}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
