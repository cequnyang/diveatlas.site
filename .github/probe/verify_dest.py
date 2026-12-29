"""Independent check: built destination values equal those derived from the built score shards
(the data the dive-site pages read), without using the generator's ranking code to read scores."""
import json, re, statistics, sys
from pathlib import Path

worktree = Path(sys.argv[1])
site = worktree / "_site"
sys.path.insert(0, str(worktree))
from tools import best_diving_pages as bd

shards = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (site / "datasets/site-months").glob("*.json")}


def decode(stored):
    total, out = 0, []
    for difference in stored[:12]:
        if difference is None:
            out.append(None)
        else:
            total += difference
            out.append(total)
    return out


def scores_of(row, _ratings=None):
    shard = shards[row["site_id"][:2]]
    key = row["site_id"][:13]
    if key not in shard["sites"]:
        return None
    at = shard["coordinates"][key]
    if abs(float(row["lat"]) - at[0] / 1e6) > 1e-6 or abs(float(row["lon"]) - at[1] / 1e6) > 1e-6:
        return None
    return decode(shard["sites"][key])


bd._site_scores = scores_of
groups = bd.published_groups()
ranked_groups, photos = bd.ranking_inputs(groups)
thresholds = next(iter(shards.values()))["thresholds"]
rankings, steady = bd.month_rankings(bd.rated_destinations(ranked_groups, {}), thresholds["good"])

entries = top = 0
for month, slug in enumerate(bd.MONTH_SLUGS):
    html = (site / "best-diving" / slug / "index.html").read_text(encoding="utf-8")
    shown = re.findall(r'<h2><a href="([^"]+)">.*?</a></h2>.*?<strong>([\d.]+)</strong>', html, re.S)
    expected = [(d["group"]["path"], f'{d["medians"][month]:g}') for d in rankings[month]]
    assert shown == expected, (slug, len(shown), len(expected), [p for p in zip(shown, expected) if p[0] != p[1]][:3])
    shown_sites = re.findall(r'best-diving-site-score">([\d.]+)<', html)
    expected_sites = [f"{v:g}" for d in rankings[month] for v in sorted(
        (s[month] for _, s in d["sites"] if s[month] is not None), reverse=True)[:bd.TOP_SITES]]
    assert shown_sites == expected_sites, slug
    counts = [int(n) for n in re.findall(r"(\d+) rated dive sites", html)]
    assert counts == [len(d["sites"]) for d in rankings[month]], slug
    entries += len(shown)
    top += len(shown_sites)

from tools import destination_index
fresh = destination_index.build_index(groups, None, {"x": 1}, bd.MIN_RATED_SITES, bd.PEAK_MARGIN, scores_of)["destinations"]
built = json.loads((site / "regions/destination-index.json").read_text(encoding="utf-8"))["destinations"]
assert {k: v.get("m") for k, v in built.items()} == {k: v.get("m") for k, v in fresh.items()}
committed = json.loads((worktree / "regions/destination-index.json").read_text(encoding="utf-8"))["destinations"]
print(json.dumps({"ranked_entries_checked": entries, "top_site_scores_checked": top,
                  "index_destinations_checked": len(built), "with_best_months": sum("m" in v for v in built.values()),
                  "index_m_differs_from_committed": sum(built[k].get("m") != committed[k].get("m") for k in built)}))
