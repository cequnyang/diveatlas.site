"""Scores computed at build time from the outlook data that is about to be deployed.

A dive-site page shows its score straight from the page, or from one small shard, instead of
downloading the outlook grid. The scores committed in datasets/ are the last hand-run result; when
the build knows where the deployed data is (DATA_ASSET_BASE_URL) it samples that data again
(tools/precompute_site_scores.js) and uses the result for the static pages' ratings, for the shards
of datasets/site-months/ and for the page versions that name them. A download, checksum or
sampling problem stops the build: it never falls back to the committed scores.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SHARDS = Path("datasets/site-months")
# The shards' content hash is written into the loader that names them.
LOADER = Path("js/site-months.js")
LOADER_LINE = re.compile(r"const DATA_VERSION = '\?v=[0-9a-f]{16}';")


def inputs_version(root: Path = ROOT) -> str:
    """What the committed scoring code and land mask hash to (tools/scoring_inputs_version.js)."""
    result = subprocess.run(["node", str(root / "tools" / "scoring_inputs_version.js")], cwd=root,
                            capture_output=True, text=True, encoding="utf-8")
    if result.returncode != 0:
        raise SystemExit(f"The scoring inputs version could not be computed:\n{result.stderr}")
    return result.stdout.strip()


class PrecomputedScores:
    def __init__(self, work: Path, summary: dict) -> None:
        self.work = work
        self.summary = summary

    @property
    def inputs_version(self) -> str:
        return self.summary["inputsVersion"]

    @property
    def scores_file(self) -> Path:
        return self.work / "scores.json"

    @classmethod
    def compute(cls, work: Path, data_asset_base_url: str, root: Path = ROOT) -> "PrecomputedScores":
        """Sample every site from the deployed data, or stop the build."""
        shutil.rmtree(work, ignore_errors=True)
        result = subprocess.run(
            ["node", str(root / "tools" / "precompute_site_scores.js"), f"--out={work}", f"--data-url={data_asset_base_url}"],
            cwd=root, capture_output=True, text=True, encoding="utf-8")
        if result.returncode != 0:
            raise SystemExit("Scores could not be computed from the deployed outlook data; "
                             f"the build will not use older scores.\n{result.stderr or result.stdout}")
        summary = json.loads(result.stdout.strip().splitlines()[-1])
        if not summary.get("published") or not summary.get("rated"):
            raise SystemExit(f"The recomputed scores cover no sites: {summary}")
        return cls(work, summary)

    def install(self, output: Path) -> None:
        """Replace the shards, and the version each page script names them by, in the build output."""
        source = self.work / "site-months"
        shards = sorted(source.glob("*.json"))
        if len(shards) != 256:
            raise SystemExit(f"Expected 256 recomputed score shards, found {len(shards)}")
        target = output / SHARDS
        shutil.rmtree(target, ignore_errors=True)
        target.mkdir(parents=True)
        for shard in shards:
            shutil.copy2(shard, target / shard.name)
        version = self.summary["shardVersion"]
        if not re.fullmatch(r"[0-9a-f]{16}", version):
            raise SystemExit(f"Unexpected score shard version: {version}")
        loader = output / LOADER
        text = loader.read_text(encoding="utf-8")
        if len(LOADER_LINE.findall(text)) != 1:
            raise SystemExit(f"Expected one shard version line in {LOADER.as_posix()}")
        loader.write_text(LOADER_LINE.sub(lambda _: f"const DATA_VERSION = '?v={version}';", text), encoding="utf-8")
