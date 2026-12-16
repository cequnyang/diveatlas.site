#!/usr/bin/env python3
"""Stage browser data releases and checksum-verified manifest-only extensions."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

if __package__:
    from .prepare_pages import ROOT, R2_STARTUP_DATA_ASSETS, local_external_data_files
    from .r2_source_data import resolve_r2_source_file
else:
    from prepare_pages import ROOT, R2_STARTUP_DATA_ASSETS, local_external_data_files
    from r2_source_data import resolve_r2_source_file


RELEASES = ROOT / "data/.build/r2/releases"
RELEASE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
MANIFEST_NAME = "release-manifest.json"
# Current versioned R2 keys; tools/check_r2_release_matches_source.py compares against the same file.
RELEASE_PATHS = json.loads((ROOT / "tools/r2_release_paths.json").read_text(encoding="utf-8"))
R2_SOURCE_DATA_PATHS = (
    "data/coral_records_snapshot.js",
    "data/fish_map_units.json.gz",
)


def release_path_for_source(relative: Path) -> Path:
    """Keep runtime assets under data/, matching the app's R2 URL mapping."""
    if relative.parts and relative.parts[0] == "datasets":
        return Path("data", *relative.parts[1:])
    return relative


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy_and_hash(source: Path, target: Path) -> tuple[int, str]:
    """Hash the exact bytes written while copying, avoiding repeated large reads."""
    digest = hashlib.sha256()
    byte_count = 0
    with source.open("rb") as input_stream, target.open("wb") as output_stream:
        for chunk in iter(lambda: input_stream.read(1024 * 1024), b""):
            output_stream.write(chunk)
            digest.update(chunk)
            byte_count += len(chunk)
    shutil.copystat(source, target)
    return byte_count, digest.hexdigest()


def selected_files(
    candidates: list[Path] | None = None,
    *,
    manifests_only: bool = False,
    temperature_metadata_only: bool = False,
    dive_site_catalog_only: bool = False,
    dive_site_search_assets_only: bool = False,
    dive_site_summary_only: bool = False,
    environmental_query_only: bool = False,
    dive_site_details_only: bool = False,
    dive_site_recommendations_only: bool = False,
) -> list[Path]:
    if dive_site_details_only:
        return sorted(path.relative_to(ROOT) for path in (ROOT / "data/dive-site-details/v1").glob("*.json"))
    if dive_site_recommendations_only:
        recommendation_files = (ROOT / "data/dive-site-details/v2").glob("*.json")
        return sorted(path.relative_to(ROOT) for path in recommendation_files
                      if path.name == "recommendations.json"
                      or re.fullmatch(r"recommendations-\d{4}\.json", path.name))
    if dive_site_catalog_only:
        catalog = Path("datasets/dive-sites.js")
        return [catalog] if (ROOT / catalog).is_file() else []
    if dive_site_search_assets_only:
        sidecars = (
            Path("datasets/dive-site-search-locations.json.gz"),
            Path("datasets/dive-site-summaries.json.gz"),
        )
        return [path for path in sidecars if (ROOT / path).is_file()]
    if dive_site_summary_only:
        summary = Path("datasets/dive-site-summaries.json.gz")
        return [summary] if (ROOT / summary).is_file() else []
    if environmental_query_only:
        roots = (Path("data/temperature/query/v2"), Path("data/water_clarity/query/v2"))
        return sorted(path.relative_to(ROOT) for root in roots
                      for path in (ROOT / root).rglob("*") if path.is_file())
    if temperature_metadata_only:
        metadata = Path("datasets/temperature/metadata.json")
        return [metadata] if (ROOT / metadata).is_file() else []
    if manifests_only:
        return [path for path in R2_STARTUP_DATA_ASSETS if (ROOT / path).is_file()]
    # These two snapshots are sourced from the current R2 release, never from
    # local development copies or their former checked-in paths. Other data
    # remains sourced locally.
    selected = {
        relative for relative in (local_external_data_files() if candidates is None else candidates)
        if relative.as_posix() not in {
            "datasets/coral_records_snapshot.js",
            "datasets/fish_map_units.json.gz",
            *R2_SOURCE_DATA_PATHS,
        }
    }
    # Preserve the repository copies for development, but put release copies
    # alongside data payloads in R2.
    selected.update(path for path in R2_STARTUP_DATA_ASSETS if (ROOT / path).is_file())
    return sorted(selected)


def stage(
    release_id: str,
    destination_root: Path = RELEASES,
    source_data_asset_base_url: str | None = None,
    *,
    manifests_only: bool = False,
    temperature_metadata_only: bool = False,
    dive_site_catalog_only: bool = False,
    dive_site_search_assets_only: bool = False,
    dive_site_summary_only: bool = False,
    environmental_query_only: bool = False,
    dive_site_details_only: bool = False,
    dive_site_recommendations_only: bool = False,
    dive_site_search_catalogs_from: Path | None = None,
    dive_site_details_from: Path | None = None,
    dive_site_slim_catalog: bool = False,
    dive_site_catalog_areas: bool = False,
    dive_site_catalog_overview: bool = False,
) -> dict:
    if not RELEASE_ID_RE.fullmatch(release_id):
        raise ValueError("Release ID must be 1-64 letters, digits, dots, underscores, or hyphens and start with a letter or digit.")
    destination = (destination_root / release_id).resolve()
    if destination.exists():
        raise FileExistsError(f"Refusing to overwrite immutable data release: {destination}")
    if sum((manifests_only, temperature_metadata_only, dive_site_catalog_only,
            dive_site_search_assets_only, dive_site_summary_only, environmental_query_only,
            dive_site_details_only, dive_site_recommendations_only, dive_site_search_catalogs_from is not None,
            dive_site_details_from is not None, dive_site_slim_catalog, dive_site_catalog_areas, dive_site_catalog_overview)) > 1:
        raise ValueError("Choose only one R2 extension mode.")
    files = selected_files(
        manifests_only=manifests_only,
        temperature_metadata_only=temperature_metadata_only,
        dive_site_catalog_only=dive_site_catalog_only,
        dive_site_search_assets_only=dive_site_search_assets_only,
        dive_site_summary_only=dive_site_summary_only,
        environmental_query_only=environmental_query_only,
        dive_site_details_only=dive_site_details_only,
        dive_site_recommendations_only=dive_site_recommendations_only,
    ) if dive_site_search_catalogs_from is None and dive_site_details_from is None and not (
        dive_site_slim_catalog or dive_site_catalog_areas or dive_site_catalog_overview) else []
    if not files and dive_site_search_catalogs_from is None and dive_site_details_from is None and not (
            dive_site_slim_catalog or dive_site_catalog_areas or dive_site_catalog_overview):
        raise ValueError("No external production data files were found to stage.")

    destination.mkdir(parents=True)
    entries = []
    try:
        if dive_site_slim_catalog or dive_site_catalog_areas or dive_site_catalog_overview:
            # The slim map catalog and its per-area evidence pieces, under new keys;
            # or only the catalog's area files or overview, for a release that has the rest.
            if __package__:
                from .dive_site_slim_catalog import AREAS_DIR, write as write_slim_catalog
            else:
                from dive_site_slim_catalog import AREAS_DIR, write as write_slim_catalog
            build = destination.parent / f".{release_id}-slim-build"
            if build.exists():
                shutil.rmtree(build)
            written = write_slim_catalog(build)
            if dive_site_catalog_areas:
                written = [relative for relative in written if AREAS_DIR in relative.parents]
            if dive_site_catalog_overview:
                written = [relative for relative in written if relative == AREAS_DIR / "overview.json"]
            sources = [(relative, build / relative) for relative in written]
        elif dive_site_search_catalogs_from is not None:
            recommendations = dive_site_search_catalogs_from / "recommendations.json"
            catalog = json.loads(recommendations.read_text(encoding="utf-8"))
            shards = [shard["file"] for shard in catalog["shards"]]
            if (catalog["schema"] != "dive-site-recommendation-manifest-v1" or not shards
                    or len(shards) != len(set(shards))
                    or any(not re.fullmatch(r"recommendations-\d{4}\.json", shard) for shard in shards)):
                raise ValueError("Expected a sharded recommendation export with unique, valid filenames.")
            # Keep the active release prefix and give both refreshed catalogs new object keys.
            recommendation_prefix = Path(RELEASE_PATHS["searchRecommendations"]["release"])
            sources = [(Path("data/dive-sites-v7.js"), ROOT / "datasets/dive-sites.js")]
            sources.extend((recommendation_prefix / filename, dive_site_search_catalogs_from / filename)
                           for filename in [recommendations.name, *shards])
        elif dive_site_details_from is not None:
            # Per-site records and recommendation shards from an export_dive_site_details.py
            # output, under the versioned keys in r2_release_paths.json. The selection
            # matches tools/check_r2_release_matches_source.py.
            details = dive_site_details_from / "data/dive-site-details"
            records = sorted((details / Path(RELEASE_PATHS["detailRecords"]["local"]).name).glob("*.json"))
            shards = sorted((details / Path(RELEASE_PATHS["detailRecommendations"]["local"]).name)
                            .glob("recommendations*.json"))
            if not records or not shards:
                raise ValueError(f"No detail records or recommendation shards under {details}.")
            record_prefix = Path(RELEASE_PATHS["detailRecords"]["release"])
            shard_prefixes = {Path(RELEASE_PATHS[key]["release"])
                              for key in ("detailRecommendations", "searchRecommendations")}
            sources = [(record_prefix / record.name, record) for record in records]
            for prefix in sorted(shard_prefixes):
                sources.extend((prefix / shard.name, shard) for shard in shards)
            if len({release for release, _ in sources}) != len(sources):
                raise ValueError("Detail records and recommendation shards would share an R2 key.")
        elif dive_site_catalog_only:
            # R2 objects are immutable. Publish replacements under a new key
            # rather than overwriting the existing catalog in the active release.
            sources = [(Path("data/dive-sites-v3.js"), ROOT / "datasets/dive-sites.js")]
        elif dive_site_search_assets_only:
            # Keep sidecars versioned for long-lived cache headers in R2.
            sources = [
                (Path(RELEASE_PATHS["datasets"][source.name]), ROOT / source)
                for source in files
            ]
        elif dive_site_summary_only:
            # Keep R2's existing summary object immutable; publish revised popup
            # copy under a new key so cached clients and rollback remain safe.
            sources = [(Path(RELEASE_PATHS["datasets"]["dive-site-summaries.json.gz"]),
                        ROOT / "datasets/dive-site-summaries.json.gz")]
        else:
            sources = [(release_path_for_source(relative), ROOT / relative) for relative in files]
        if not any((manifests_only, temperature_metadata_only, dive_site_catalog_only,
                    dive_site_search_assets_only, dive_site_summary_only, environmental_query_only,
                    dive_site_details_only, dive_site_recommendations_only, dive_site_search_catalogs_from is not None,
                    dive_site_details_from is not None, dive_site_slim_catalog, dive_site_catalog_areas, dive_site_catalog_overview)):
            sources.extend(
                (Path(relative), resolve_r2_source_file(relative, source_data_asset_base_url))
                for relative in R2_SOURCE_DATA_PATHS
            )
        for release_relative, source in sources:
            target = destination / release_relative
            target.parent.mkdir(parents=True, exist_ok=True)
            byte_count, file_digest = copy_and_hash(source, target)
            entries.append({"path": release_relative.as_posix(), "bytes": byte_count, "sha256": file_digest})

        inventory = hashlib.sha256()
        for item in entries:
            inventory.update(f"{item['path']}\0{item['bytes']}\0{item['sha256']}\n".encode("utf-8"))
        manifest = {
            "format": "diveatlas-browser-data-release",
            "schemaVersion": 1,
            "release": release_id,
            "createdAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "fileCount": len(entries),
            "totalBytes": sum(item["bytes"] for item in entries),
            "inventorySha256": inventory.hexdigest(),
            "files": entries,
        }
        (destination / MANIFEST_NAME).write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return {"releaseDirectory": str(destination), "fileCount": len(entries), "totalBytes": manifest["totalBytes"], "inventorySha256": manifest["inventorySha256"]}
    except Exception:
        shutil.rmtree(destination, ignore_errors=True)
        raise


def verify_release(release_root: Path) -> dict:
    manifest_path = release_root / MANIFEST_NAME
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("format") != "diveatlas-browser-data-release" or manifest.get("schemaVersion") != 1:
        raise ValueError("Unsupported R2 data release manifest.")
    entries = manifest.get("files")
    if not isinstance(entries, list) or not entries:
        raise ValueError("R2 data release has no files.")
    inventory = hashlib.sha256()
    expected = set()
    for item in entries:
        relative = item.get("path", "")
        path = Path(relative)
        if not relative.startswith("data/") or path.is_absolute() or ".." in path.parts or "\\" in relative or relative in expected:
            raise ValueError(f"Unsafe or duplicate R2 release path: {relative}")
        expected.add(relative)
        target = release_root / path
        if not target.is_file() or target.stat().st_size != item.get("bytes") or sha256_file(target) != item.get("sha256"):
            raise ValueError(f"Staged R2 object is missing or failed its SHA-256 check: {relative}")
        inventory.update(f"{relative}\0{item['bytes']}\0{item['sha256']}\n".encode("utf-8"))
    actual = {path.relative_to(release_root).as_posix() for path in release_root.rglob("*") if path.is_file() and path.name != MANIFEST_NAME}
    if actual != expected or len(entries) != manifest.get("fileCount") or sum(item["bytes"] for item in entries) != manifest.get("totalBytes") or inventory.hexdigest() != manifest.get("inventorySha256"):
        raise ValueError("R2 data release inventory is incomplete or inconsistent.")
    package = release_root / "data/dive-experience-outlook/v3"
    if package.is_dir():
        try:
            from verify_pages_build import verify_dive_experience_assets
        except ImportError:
            import sys
            sys.path.insert(0, str(ROOT / "tools"))
            from verify_pages_build import verify_dive_experience_assets
        verify_dive_experience_assets(release_root)
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", required=True, help="release ID, for example 2026-10-05-v2")
    parser.add_argument("--releases-directory", type=Path, default=RELEASES)
    parser.add_argument(
        "--source-data-asset-base-url",
        default=None,
        help="existing immutable R2 release to copy the coral and fish snapshots from; defaults to SOURCE_DATA_ASSET_BASE_URL or DATA_ASSET_BASE_URL",
    )
    parser.add_argument(
        "--startup-data-only",
        "--manifests-only",
        dest="manifests_only",
        action="store_true",
        help="stage only the selected startup data assets for safe append to an existing release",
    )
    parser.add_argument(
        "--temperature-metadata-only",
        action="store_true",
        help="stage only the Temperature metadata for a safe additive update to an existing release",
    )
    parser.add_argument(
        "--dive-site-catalog-only",
        action="store_true",
        help="stage only the dive-site catalog for a safe additive update to an existing release",
    )
    parser.add_argument(
        "--dive-site-search-assets-only",
        action="store_true",
        help="stage only the compressed search and popup sidecars for a safe additive update to an existing release",
    )
    parser.add_argument(
        "--dive-site-summary-only",
        action="store_true",
        help="stage only the revised popup summary sidecar under a new versioned path for additive publication",
    )
    parser.add_argument(
        "--environmental-query-only",
        action="store_true",
        help="stage only the versioned v2 temperature and water-clarity query assets for additive review",
    )
    parser.add_argument(
        "--dive-site-details-only", action="store_true",
        help="stage only shared-page per-site JSON for additive publication",
    )
    parser.add_argument(
        "--dive-site-recommendations-only", action="store_true",
        help="stage only the versioned shared-page recommendation manifest and shards",
    )
    parser.add_argument(
        "--dive-site-search-catalogs-from", type=Path, metavar="RECOMMENDATION_DIRECTORY",
        help="stage the current map catalog and a recommendation export under new R2 keys",
    )
    parser.add_argument(
        "--dive-site-details-from", type=Path, metavar="EXPORT_DIRECTORY",
        help="stage per-site records and recommendation shards from an export_dive_site_details.py "
             "output under the versioned keys in tools/r2_release_paths.json",
    )
    parser.add_argument(
        "--dive-site-slim-catalog-only", action="store_true",
        help="stage only the slim map catalog (data/dive-sites-v8.js) and its per-area evidence pieces",
    )
    parser.add_argument(
        "--dive-site-catalog-areas-only", action="store_true",
        help="stage only the map catalog's area files (data/dive-site-catalog/v1/)",
    )
    parser.add_argument(
        "--dive-site-catalog-overview-only", action="store_true",
        help="stage only the map catalog's zoom 2-6 overview (data/dive-site-catalog/v1/overview.json)",
    )
    args = parser.parse_args()
    print(json.dumps(stage(args.release, args.releases_directory, args.source_data_asset_base_url,
                           manifests_only=args.manifests_only,
                           temperature_metadata_only=args.temperature_metadata_only,
                           dive_site_catalog_only=args.dive_site_catalog_only,
                           dive_site_search_assets_only=args.dive_site_search_assets_only,
                           dive_site_summary_only=args.dive_site_summary_only,
                           environmental_query_only=args.environmental_query_only,
                           dive_site_details_only=args.dive_site_details_only,
                           dive_site_recommendations_only=args.dive_site_recommendations_only,
                           dive_site_search_catalogs_from=args.dive_site_search_catalogs_from,
                           dive_site_details_from=args.dive_site_details_from,
                           dive_site_slim_catalog=args.dive_site_slim_catalog_only,
                           dive_site_catalog_areas=args.dive_site_catalog_areas_only,
                           dive_site_catalog_overview=args.dive_site_catalog_overview_only), indent=2))


if __name__ == "__main__":
    main()
