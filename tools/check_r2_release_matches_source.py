#!/usr/bin/env python3
"""Fail fast when the published R2 release does not hold this commit's data.

The browser suite reads catalogs and per-site records from R2. If a commit
changes those sources without publishing new versioned objects, the suite
fails much later as scattered UI timeouts. This check compares the SHA-256 of
every file the commit expects with the release manifest and names the stale
or missing objects.

    python tools/check_r2_release_matches_source.py \
        --asset-base-url https://assets.diveatlas.site/releases/2026-10-05-v2/
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATHS = json.loads((ROOT / "tools/r2_release_paths.json").read_text(encoding="utf-8"))
MANIFEST_NAME = "release-manifest.json"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_manifest(base_url: str) -> dict:
    request = urllib.request.Request(base_url + MANIFEST_NAME, headers={
        "Origin": "https://diveatlas.site", "User-Agent": "DiveAtlas-release-check/1"})
    last_error = None
    for _attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.load(response)
        except Exception as error:  # noqa: BLE001 - retried, then reported
            last_error = error
    raise SystemExit(f"Could not read the R2 release manifest: {last_error}")


def restore_source_inputs(base_url: str) -> None:
    """Download export inputs kept out of Git, pinned by size and SHA-256."""
    for local, entry in PATHS.get("sourceInputs", {}).items():
        target = ROOT / local
        if target.is_file() and sha256_file(target) == entry["sha256"]:
            continue
        request = urllib.request.Request(base_url + entry["release"], headers={
            "Origin": "https://diveatlas.site", "User-Agent": "DiveAtlas-release-check/1"})
        body = None
        for _attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=120) as response:
                    body = response.read()
                break
            except Exception as error:  # noqa: BLE001 - retried, then reported
                last_error = error
        if body is None:
            raise SystemExit(f"Could not download source input {local}: {last_error}")
        if len(body) != entry["bytes"] or hashlib.sha256(body).hexdigest() != entry["sha256"]:
            raise SystemExit(f"Source input {local} from R2 does not match its pinned SHA-256.")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)


def expected_files(export_root: Path) -> dict[str, Path]:
    """Map each R2 release path to the local file that must match it."""
    expected = {release: ROOT / "datasets" / source for source, release in PATHS["datasets"].items()}
    details = export_root / "data/dive-site-details"
    records = details / Path(PATHS["detailRecords"]["local"]).name
    recommendations = details / Path(PATHS["detailRecommendations"]["local"]).name
    for record in sorted(records.glob("*.json")):
        expected[f"{PATHS['detailRecords']['release']}/{record.name}"] = record
    for shard in sorted(recommendations.glob("recommendations*.json")):
        expected[f"{PATHS['detailRecommendations']['release']}/{shard.name}"] = shard
        expected[f"{PATHS['searchRecommendations']['release']}/{shard.name}"] = shard
    # The slim map catalog and its evidence pieces are derived from
    # datasets/dive-sites.js; rebuild them so R2 cannot lag the source.
    sys.path.insert(0, str(ROOT / "tools"))
    import dive_site_slim_catalog  # noqa: PLC0415
    slim_root = export_root / "slim-map-catalog"
    for relative in dive_site_slim_catalog.write(slim_root):
        expected[relative.as_posix()] = slim_root / relative
    return expected


def compare(manifest: dict, expected: dict[str, Path]) -> tuple[list[str], list[str]]:
    published = {item["path"]: item["sha256"] for item in manifest["files"]}
    missing, stale = [], []
    for release_path, source in expected.items():
        if release_path not in published:
            missing.append(release_path)
        elif published[release_path] != sha256_file(source):
            stale.append(release_path)
    return missing, stale


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--asset-base-url", required=True)
    parser.add_argument("--export-dir", type=Path, help="Reuse an existing export_dive_site_details.py output")
    args = parser.parse_args()
    base = args.asset_base_url if args.asset_base_url.endswith("/") else args.asset_base_url + "/"

    manifest = fetch_manifest(base)
    with tempfile.TemporaryDirectory() as temporary:
        export_root = args.export_dir
        if export_root is None:
            restore_source_inputs(base)
            sys.path.insert(0, str(ROOT / "tools"))
            import export_dive_site_details  # noqa: PLC0415 - heavy import only when exporting
            export_root = Path(temporary)
            export_dive_site_details.export(export_root)
        expected = expected_files(export_root)
        if len(expected) <= len(PATHS["datasets"]):
            raise SystemExit("The detail export produced no records; cannot verify R2 data.")
        missing, stale = compare(manifest, expected)

    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(f"inventory={manifest['inventorySha256']}\n")

    print(json.dumps({"checked": len(expected), "missing": len(missing), "stale": len(stale),
                      "inventorySha256": manifest["inventorySha256"]}))
    if not missing and not stale:
        return 0
    for label, paths in (("Missing from R2", missing), ("Different on R2", stale)):
        if paths:
            print(f"\n{label} ({len(paths)}):", file=sys.stderr)
            for path in paths[:20]:
                print(f"  {path}", file=sys.stderr)
            if len(paths) > 20:
                print(f"  ... and {len(paths) - 20} more", file=sys.stderr)
    print("\nThis commit changed data that R2 does not serve yet. Publish the refreshed files under "
          "new versions (see tools/R2_SOURCE_DATA.md), update tools/r2_release_paths.json and the "
          "browser references, then push again. R2 objects are immutable: never overwrite a version.",
          file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
