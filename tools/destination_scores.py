"""Destination values computed from the scores recomputed for this deployment.

best-diving/ and the best months in regions/destination-index.json are committed files derived from
the committed ratings (datasets/dive-site-monthly-ratings.json.gz). A dive-site page shows the scores
tools/prepare_pages.py recomputes from the deployed outlook data, so the build derives these again
from the same scores.json and packages the result in place of the committed files. Any failure stops
the build: it never falls back to the committed values.
"""

from __future__ import annotations

import json
from pathlib import Path

if __package__:
    from . import best_diving_pages as best
    from . import destination_index
else:
    import best_diving_pages as best
    import destination_index

INDEX = Path("regions/destination-index.json")


def refresh_index(committed: dict, groups: list[dict], ratings: dict[str, list]) -> dict:
    """The committed destination index with only its best months (m) taken from `ratings`."""
    fresh = destination_index.build_index(groups, None, ratings, best.MIN_RATED_SITES,
                                          best.PEAK_MARGIN, best._site_scores)["destinations"]
    stale = sorted(set(committed["destinations"]) ^ set(fresh))
    if stale:
        raise SystemExit(f"{INDEX.as_posix()} does not match the site data ({len(stale)} destinations differ, "
                         f"first: {stale[0]}); run python tools/destination_index.py")
    destinations = {}
    for key, entry in committed["destinations"].items():
        destinations[key] = {name: value for name, value in entry.items() if name != "m"}
        if "m" in fresh[key]:
            destinations[key]["m"] = fresh[key]["m"]
    return {**committed, "destinations": destinations}


def write(scores_file: Path, work: Path, root: Path = best.ROOT) -> dict[Path, Path]:
    """Write the destination files for these scores under `work`; return {site path: file to package}."""
    ratings = best.load_ratings(scores_file)
    groups = best.published_groups()
    index = refresh_index(json.loads((root / INDEX).read_text(encoding="utf-8")), groups, ratings[0])
    target = work / INDEX
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n",
                      encoding="utf-8", newline="\n")
    ranked_groups, photos = best.ranking_inputs(groups)
    best.build_pages(ranked_groups, photos, ratings, work / "best-diving")
    pages = [Path("best-diving/index.html"), *(Path("best-diving") / slug / "index.html" for slug in best.MONTH_SLUGS)]
    return {relative: work / relative for relative in (INDEX, *pages)}
