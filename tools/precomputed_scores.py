"""Scores computed at build time from the outlook data that is about to be deployed.

A dive-site page shows its score straight from the page, or from one small shard, instead of
downloading the outlook grid. The scores committed in datasets/ are the last hand-run result; when
the build knows where the deployed data is (DATA_ASSET_BASE_URL) it samples that data again
(tools/precompute_site_scores.js) and uses the result for the static pages' ratings, for the shards
of datasets/site-months/ and for the page versions that name them. A download, checksum or
sampling problem stops the build: it never falls back to the committed scores.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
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


# Where the outlook release lies under the data host's root, and under a data directory.
OUTLOOK = "data/dive-experience-outlook/v3/"
# The data host sits behind a bot challenge. From a runner it let this client through (Python's urllib,
# with these headers, as tools/verify_r2_data_release.py sends them) while the first request of every
# Node process was answered with a "Just a moment..." challenge page (HTTP 403), so the files are
# downloaded here and Node reads them from a directory. Measured on a runner, see the pull request.
REQUEST_HEADERS = {"Origin": "https://diveatlas.site", "User-Agent": "DiveAtlas-release-check/1"}


def _get(url: str, attempts: int = 3) -> bytes:
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=REQUEST_HEADERS), timeout=60) as response:
                body = response.read()
                expected = response.headers.get("content-length")
                if expected is not None and len(body) != int(expected):
                    raise urllib.error.URLError(f"incomplete body: {len(body)} of {expected} bytes")
                return body
        except urllib.error.HTTPError as error:
            # A refusal (403, 404) will not change by asking again.
            raise SystemExit(f"{url} returned HTTP {error.code}.") from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            if attempt == attempts - 1:
                raise SystemExit(f"{url} could not be downloaded: {error}") from error
            time.sleep(2 * (attempt + 1))
    raise AssertionError("unreachable")


def download_outlook(data_asset_base_url: str, target: Path) -> dict:
    """The files a score needs from the outlook release, each checked against the manifest's sha256.

    Written under target/dive-experience-outlook/v3/ (the layout tools/precompute_site_scores.js and
    tools/check_precomputed_score_parity.js read with --data-dir). Any failure stops the build.
    """
    base = data_asset_base_url.rstrip("/") + "/" + OUTLOOK
    directory = target / "dive-experience-outlook" / "v3"
    shutil.rmtree(target, ignore_errors=True)
    directory.mkdir(parents=True)
    manifest_bytes = _get(base + "manifest.json")
    manifest = json.loads(manifest_bytes)
    (directory / "manifest.json").write_bytes(manifest_bytes)
    names = [manifest["oceanMask"]["file"], manifest["encoding"]["staticSupport"]["file"], *(month["asset"] for month in manifest["months"])]
    checksums = {name: (manifest.get("files", {}).get(name) or {}).get("sha256") for name in names}
    missing = [name for name, digest in checksums.items() if not digest]
    if missing:
        raise SystemExit(f"The manifest has no checksum for {', '.join(missing)}.")

    def fetch(name: str) -> None:
        body = _get(base + name)
        actual = hashlib.sha256(body).hexdigest()
        if actual != checksums[name]:
            raise SystemExit(f"{name} does not match the manifest checksum ({actual} != {checksums[name]}).")
        (directory / name).write_bytes(body)

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(fetch, names))
    return {"files": len(names) + 1, "dataVersion": manifest.get("dataVersion")}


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
    def compute(cls, work: Path, data_asset_base_url: str, root: Path = ROOT, data_dir: Path | None = None) -> "PrecomputedScores":
        """Sample every site from the deployed data, or stop the build.

        The data is downloaded to data_dir (default: next to the work folder, and kept, so that the CI check
        that compares pages with the grid reads the same files).
        """
        data_dir = data_dir or work.parent / "outlook-data"
        downloaded = download_outlook(data_asset_base_url, data_dir)
        shutil.rmtree(work, ignore_errors=True)
        result = subprocess.run(
            ["node", str(root / "tools" / "precompute_site_scores.js"), f"--out={work}", f"--data-dir={data_dir}"],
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
