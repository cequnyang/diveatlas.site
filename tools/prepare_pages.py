#!/usr/bin/env python3
"""Validate local index references and assemble the static GitHub Pages artifact."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

if __package__:
    from .seo_build_extras import StaticSiteIndex, install_analytics, install_social_meta, write_sitemaps
    from .detail_page_extras import MonthlyRatings, NearbyFallback, SiteSpecies, order_facts, refresh_facts_and_intro
    from .page_languages import PageLanguages
    from .card_photos import CardPhotos
    from .destination_species import DestinationSpecies
    from .site_header_assets import install_shared_header_assets
    from .photo_asset_urls import migrated_photo_paths, rollback_photo_files, write_browser_url_map, browser_url_map_files
    from .precomputed_scores import PrecomputedScores, inputs_version
    from .destination_scores import write as write_destination_scores
    from .script_versions import ScriptVersions
else:
    from seo_build_extras import StaticSiteIndex, install_analytics, install_social_meta, write_sitemaps
    from detail_page_extras import MonthlyRatings, NearbyFallback, SiteSpecies, order_facts, refresh_facts_and_intro
    from page_languages import PageLanguages
    from card_photos import CardPhotos
    from destination_species import DestinationSpecies
    from site_header_assets import install_shared_header_assets
    from photo_asset_urls import migrated_photo_paths, rollback_photo_files, write_browser_url_map, browser_url_map_files
    from precomputed_scores import PrecomputedScores, inputs_version
    from destination_scores import write as write_destination_scores
    from script_versions import ScriptVersions


ROOT = Path(__file__).resolve().parents[1]
EXCLUDED_PARTS = {
    ".git",
    ".github",
    "docs",
    "node_modules",
    # Cloudflare Workers deploy separately, so their source and configs stay out of Pages.
    "workers",
    "tests",
    "tools",
    # Offline generators and test helpers are repository inputs, not browser assets.
    "scripts",
    "__pycache__",
    "artifacts",
    "reports",
    "analysis",
}
EXCLUDED_FILES = {
    ".gitignore",
    "AGENTS.md",
    "CONTRIBUTING.md",
    "DESIGN.md",
    "README.md",
    "package.json",
    "package-lock.json",
    "playwright.config.js",
    # Build input for sitemap <lastmod>; the artifact gets the derived sitemaps.
    "sitemap-lastmod.json",
    # Build input for the static pages' monthly ratings (tools/detail_page_extras.py).
    "dive-site-monthly-ratings.json.gz",
    # Which photo each destination thumbnail was made from (tools/destination_popups.py).
    "destination-thumbs.json",
    # Build input for the area pages' data (tools/area_data.py).
    "area-photos-published.json",
    "coral-heat-stress-view.js",
    "coral-heat-history-view.js",
    "coral-heat-stress-style.js",
    "reef-condition-seaview-local.js",
    "reef-condition-local-research.js",
    "reef-condition-phase4-6-local.js",
    "reef-survey-evidence-view.js",
    "reef-condition-benthic-evidence.js",
    "reef-survey-evidence-coverage.geojson.gz",
    "reef-survey-evidence-coverage-metadata.json",
}
EXCLUDED_PATH_PREFIXES = {
    # Private staged guide claims are never part of the default publication build.
    Path("data/content-enrichment-local"),
    # Editable translation dictionaries are build inputs; publish only the
    # compact locale sidecars consumed by the summary loader.
    Path("maintenance/summary-translations"),
    Path("maintenance/build_dive_site_summary_translations.py"),
    Path("data/.build"),
    Path("data/coral-heat-stress"),
    Path("data/reef-condition/seaview"),
    # Retired from Reef Condition; ignore stale local bundles during Pages assembly.
    Path("data/reef-condition/historical-benthic"),
    # The app reads the active 0.25-degree WOA profile from metadata; this
    # 1-degree profile is retained for development comparisons only.
    Path("data/temperature/development-1deg"),
}
MHW_PRODUCTION_ROOT = Path("data/reef-condition/ocean-heat-history")
TIDE_DATA_ROOT = Path("data/tides")
TIDE_DEPLOYMENT_CONFIG = Path("js/tides/deployment-config.js")
R2_STARTUP_MANIFESTS = (
    Path("datasets/bathymetry_manifest.js"),
    Path("datasets/coral_occurrence_manifest.js"),
    Path("datasets/reef_raster_manifest.js"),
    Path("datasets/reef_vector_manifest.js"),
    Path("datasets/terrain_manifest.js"),
)
# The map catalog in 10-degree areas and its evidence pieces
# (tools/dive_site_slim_catalog.py): built here for local builds, on R2 in production.
MAP_CATALOG_PATHS = (Path("data/dive-site-catalog/v1"), Path("data/dive-site-evidence/v1"))
LOCAL_PREVIEW_ASSET_PATHS = (
    *MAP_CATALOG_PATHS,
    Path("data/dive-site-details"),
    Path("datasets/dive-sites.js"),
    Path("datasets/dive-site-search-locations.json.gz"),
    Path("datasets/dive-site-summaries.json.gz"),
    Path("data/bathymetry_tiles"),
)
R2_STARTUP_DATA_FILES = (
    Path("datasets/temperature/metadata.json"),
)
R2_STARTUP_DATA_ASSETS = R2_STARTUP_MANIFESTS + R2_STARTUP_DATA_FILES
EXTERNAL_DATA_ROOTS = {
    *MAP_CATALOG_PATHS,
    Path("data/dive-site-details"),
    Path("data/bathymetry_tiles"),
    # Local builds bundle these ignored working copies; production builds omit
    # them because DATA_ASSET_BASE_URL routes requests to the R2 release.
    Path("data/coral_records_snapshot.js"),
    Path("data/coral_occurrence_chunks"),
    Path("data/currents"),
    Path("data/depth_contour_tiles"),
    Path("data/depth_samples"),
    Path("data/dive-experience-outlook/v3"),
    Path("datasets/dive-sites.js"),
    # Production fetches these compressed dive-site sidecars from the configured
    # R2 release; local builds retain their datasets/ copies for previews.
    Path("datasets/dive-site-search-locations.json.gz"),
    Path("datasets/dive-site-summaries.json.gz"),
    Path("data/fish_map_units.json.gz"),
    Path("data/reef_tiles"),
    Path("data/reef_vector_chunks"),
    Path("data/temperature/production-0.25deg"),
    # This small metadata file is hosted with its temperature tiles in R2;
    # local builds still include the ignored working copy from datasets/.
    *R2_STARTUP_DATA_FILES,
    Path("data/temperature/query"),
    Path("data/terrain_tiles"),
    Path("data/tides"),
    Path("data/water_clarity"),
    Path("data/waves"),
    Path("data/reef-condition/thermal-stress-history"),
    Path("data/reef-condition/ocean-heat-history"),
    # Keep local development self-contained; production publishes these
    # startup manifests beside their corresponding R2 data assets.
    *R2_STARTUP_MANIFESTS,
}


def is_curated_ocean_heat_asset(relative: Path) -> bool:
    """Limit Pages to the one metadata, tile, and query layout the app reads."""
    if relative == MHW_PRODUCTION_ROOT / "metadata.json":
        return True
    try:
        parts = relative.relative_to(MHW_PRODUCTION_ROOT).parts
    except ValueError:
        return False
    if len(parts) == 4 and parts[0] == "tiles" and parts[3].endswith(".png"):
        try:
            zoom, column, row = int(parts[1]), int(parts[2]), int(Path(parts[3]).stem)
        except ValueError:
            return False
        return 0 <= zoom <= 5 and 0 <= column < 2**zoom and 0 <= row < 2**zoom and Path(parts[3]).suffix == ".png"
    if len(parts) == 2 and parts[0] == "query" and parts[1].endswith(".bin.gz"):
        stem = parts[1][:-7]
        try:
            column, row = (int(value) for value in stem.split("_"))
        except (ValueError, TypeError):
            return False
        return column >= 0 and row >= 0
    return False


def is_excluded_path(relative: Path) -> bool:
    if '/' + relative.as_posix() in migrated_photo_paths(ROOT):
        return True
    return any(relative == prefix or prefix in relative.parents for prefix in EXCLUDED_PATH_PREFIXES)


def is_tide_data_path(relative: Path) -> bool:
    return relative == TIDE_DATA_ROOT or TIDE_DATA_ROOT in relative.parents


def normalize_tide_asset_base_url(value: str | None) -> str | None:
    """Validate the deployment-owned, cross-origin root for the versioned Tide release."""
    if value is None or not value.strip():
        return None
    value = value.strip()
    parsed = urlsplit(value)
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        raise ValueError("TIDE_ASSET_BASE_URL must be an absolute HTTPS URL; HTTP is allowed only on loopback for local prototypes.")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("TIDE_ASSET_BASE_URL cannot include credentials, a query, or a fragment.")
    loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    if parsed.scheme != "https" and not loopback:
        raise ValueError("Cross-origin Tide assets must use HTTPS (HTTP is allowed only on loopback for local development).")
    path = parsed.path or "/"
    if not path.endswith("/"):
        path += "/"
    return urlunsplit((parsed.scheme, parsed.netloc, path, "", ""))


def normalize_data_asset_base_url(value: str | None) -> str | None:
    """Validate the production root for versioned browser-loaded data."""
    if value is None or not value.strip():
        return None
    value = value.strip()
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError("DATA_ASSET_BASE_URL must be an absolute HTTPS URL.")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("DATA_ASSET_BASE_URL cannot include credentials, a query, or a fragment.")
    path = parsed.path or "/"
    if not path.endswith("/"):
        path += "/"
    return urlunsplit((parsed.scheme, parsed.netloc, path, "", ""))


def is_external_data_path(relative: Path) -> bool:
    return any(relative == root or root in relative.parents for root in EXTERNAL_DATA_ROOTS)


def local_external_data_files() -> list[Path]:
    """Enumerate local runtime payloads independently of Git tracking or ignore rules."""
    files: set[Path] = set()
    for root in EXTERNAL_DATA_ROOTS:
        source = ROOT / root
        if source.is_file():
            candidates = [source]
        elif source.is_dir():
            candidates = source.rglob("*")
        else:
            continue
        for candidate in candidates:
            if not candidate.is_file() or any(part.startswith(".") for part in candidate.relative_to(ROOT).parts):
                continue
            relative = candidate.relative_to(ROOT)
            if root == MHW_PRODUCTION_ROOT or MHW_PRODUCTION_ROOT in root.parents:
                if not is_curated_ocean_heat_asset(relative):
                    continue
            files.add(relative)
    return sorted(files)


class LocalReferenceParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.references: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        for name in ("href", "src"):
            value = values.get(name)
            if value:
                self.references.append(value)


def tracked_and_untracked_site_files(*, externalize_tides: bool = False, externalize_data: bool = False) -> list[Path]:
    result = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        cwd=ROOT,
        check=True,
        stdout=subprocess.PIPE,
    )
    paths = []
    for raw in result.stdout.split(b"\0"):
        if not raw:
            continue
        relative = Path(raw.decode("utf-8"))
        if externalize_data and (is_external_data_path(relative) or is_tide_data_path(relative)):
            continue
        if externalize_tides and is_tide_data_path(relative):
            continue
        if relative == TIDE_DEPLOYMENT_CONFIG:
            continue
        if relative == Path("js/data-assets-config.js"):
            continue
        if any(part in EXCLUDED_PARTS for part in relative.parts):
            continue
        if (relative == MHW_PRODUCTION_ROOT or MHW_PRODUCTION_ROOT in relative.parents) and not is_curated_ocean_heat_asset(relative):
            continue
        if is_excluded_path(relative):
            continue
        if relative.name in EXCLUDED_FILES or relative.name.startswith(".codex"):
            continue
        source = ROOT / relative
        if source.is_file():
            paths.append(relative)
    if not externalize_data:
        paths.extend(path for path in local_external_data_files() if path not in paths)
    paths.extend(Path(path) for path in rollback_photo_files(ROOT) if Path(path) not in paths)
    return paths


def validate_index(output: Path) -> None:
    index = output / "index.html"
    if not index.is_file():
        raise SystemExit("Static artifact is missing index.html")
    parser = LocalReferenceParser()
    parser.feed(index.read_text(encoding="utf-8"))
    missing = []
    for reference in parser.references:
        parsed = urlsplit(reference)
        if parsed.scheme or parsed.netloc or reference.startswith(("#", "data:")):
            continue
        local_path = (output / parsed.path.lstrip("/")).resolve()
        if output.resolve() not in local_path.parents and local_path != output.resolve():
            missing.append(reference)
        elif not local_path.exists():
            missing.append(reference)
    if missing:
        raise SystemExit("Static artifact has missing local references: " + ", ".join(missing[:20]))


def normalize_app_version(value: str | None) -> str:
    if value is None:
        # Local builds follow the latest deployed tag; package.json is the initial version baseline.
        tags = subprocess.run(
            ["git", "tag", "--list", "v[0-9]*", "--sort=-version:refname"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout.splitlines()
        if tags:
            value = tags[0].removeprefix("v")
        else:
            package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
            value = str(package.get("version", ""))
    version = value.strip().removeprefix("v")
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("APP_VERSION must be a semantic version in major.minor.patch form.")
    return version


def render_app_version(index_path: Path, version: str, *, required: bool = True) -> None:
    """Write the release version into the menu label in the deployable copy."""
    index = index_path.read_text(encoding="utf-8")
    pattern = re.compile(
        r'(<div class="top-menu-version" data-version=")[^"]+'
        r'(" aria-label="DiveAtlas version )[^"]+(">)v[^<]*(</div>)'
    )
    rendered, replacements = pattern.subn(
        rf'\g<1>{version}\g<2>{version}\g<3>v{version}\g<4>',
        index,
    )
    if replacements != 1 and (required or replacements):
        raise SystemExit(f"Expected exactly one top-menu version label in {index_path}")
    if replacements:
        index_path.write_text(rendered, encoding="utf-8")


# Scripts index.html loads without a hand-kept ?v=: the build names their
# content, so a new page never runs with an old copy from a cache.
CONTENT_VERSIONED_SCRIPTS = (Path("js/map-language.js"), Path("js/map-app.js"), Path("js/site-months.js"), Path("js/destination-popups.js"))
# The map's text per language, loaded by js/map-language.js and setLanguage().
MAP_LANGUAGE_PACKS = Path("js/i18n/map-app")
MAP_NAME_PACKS = Path("datasets/dive-site-names")
MAP_LANGUAGE_LOADER = Path("js/map-language.js")


def render_language_pack_versions(output: Path) -> None:
    """Write each map language file's content version into the loader's copy."""
    loader = output / MAP_LANGUAGE_LOADER
    text = loader.read_text(encoding="utf-8")
    for table, directory in (("VERSIONS", MAP_LANGUAGE_PACKS), ("NAME_VERSIONS", MAP_NAME_PACKS)):
        versions = {path.stem: hashlib.sha256(path.read_bytes()).hexdigest()[:16]
                    for path in sorted((output / directory).glob("*.js"))}
        empty = f"const {table} = {{}};"
        if not versions or text.count(empty) != 1:
            raise SystemExit(f"Expected {directory.as_posix()} files and one empty {table} table in js/map-language.js")
        text = text.replace(empty, f"const {table} = {json.dumps(versions)};")
    loader.write_text(text, encoding="utf-8")


def render_script_versions(index_path: Path, output: Path) -> None:
    """Append ?v=<content hash> to each content-versioned script in the copy."""
    index = index_path.read_text(encoding="utf-8")
    for script in CONTENT_VERSIONED_SCRIPTS:
        version = hashlib.sha256((output / script).read_bytes()).hexdigest()[:16]
        tag = f'<script src="{script.as_posix()}"></script>'
        if index.count(tag) != 1:
            raise SystemExit(f"Expected exactly one unversioned script tag for {script.as_posix()}")
        index = index.replace(tag, f'<script src="{script.as_posix()}?v={version}"></script>')
    index_path.write_text(index, encoding="utf-8")


def render_catalog_early_base(index_path: Path, data_asset_base_url: str | None) -> None:
    """Point the early map-catalog loader in index.html at the R2 release."""
    if data_asset_base_url is None:
        return
    index = index_path.read_text(encoding="utf-8")
    empty = "      const BASE = '';"
    if index.count(empty) != 1:
        raise SystemExit("Expected one empty BASE in index.html's early catalog loader")
    index_path.write_text(index.replace(empty, f"      const BASE = {json.dumps(data_asset_base_url)};"), encoding="utf-8")


def render_r2_startup_manifests(index_path: Path, data_asset_base_url: str | None) -> None:
    """Point only selected production startup manifests at the matching R2 release."""
    if data_asset_base_url is None:
        return
    index = index_path.read_text(encoding="utf-8")
    for source in R2_STARTUP_MANIFESTS:
        pattern = re.compile(
            rf'(<script\b[^>]*\bsrc=["\']){re.escape(source.as_posix())}'
            rf'(?P<suffix>\?[^"\']*)?(["\'])'
        )
        replacement = rf'\g<1>{data_asset_base_url}data/{source.name}\g<suffix>\3'
        index, replacements = pattern.subn(replacement, index)
        if replacements != 1:
            raise SystemExit(f"Expected exactly one startup script reference for {source.as_posix()}")
    index_path.write_text(index, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default="_site", help="artifact folder (default: _site)")
    parser.add_argument(
        "--tide-asset-base-url",
        default=os.environ.get("TIDE_ASSET_BASE_URL"),
        help="deployment-owned HTTPS root for externally hosted Tide data; omit to bundle local Tide assets",
    )
    parser.add_argument(
        "--data-asset-base-url",
        default=os.environ.get("DATA_ASSET_BASE_URL"),
        help="deployment-owned HTTPS root for all versioned browser data; omit to bundle app-relative data",
    )
    parser.add_argument(
        "--app-version",
        default=os.environ.get("APP_VERSION"),
        help="version displayed in the top menu (defaults to package.json)",
    )
    parser.add_argument(
        "--skip-external-data",
        action="store_true",
        help="omit the large local data payloads for a lightweight, local-only preview (not a deployable build)",
    )
    args = parser.parse_args()

    try:
        tide_asset_base_url = normalize_tide_asset_base_url(args.tide_asset_base_url)
        data_asset_base_url = normalize_data_asset_base_url(args.data_asset_base_url)
        app_version = normalize_app_version(args.app_version)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc
    if data_asset_base_url and not tide_asset_base_url:
        tide_asset_base_url = urlsplit(data_asset_base_url)._replace(
            path=f"{urlsplit(data_asset_base_url).path}data/tides/"
        ).geturl()

    output = (ROOT / args.output).resolve()
    if output.parent != ROOT or output.name != "_site":
        raise SystemExit("The build output must be the repository's _site directory")

    started_at = time.perf_counter()
    # Detail records stay in R2 in production, but a plain local preview needs
    # the same per-ID contract without cloud credentials or a Worker runtime.
    if data_asset_base_url is None:
        if __package__:
            from .export_dive_site_details import export as export_dive_site_details
        else:
            from export_dive_site_details import export as export_dive_site_details
        export_dive_site_details(ROOT)
        if __package__:
            from .dive_site_slim_catalog import write as write_map_catalog
        else:
            from dive_site_slim_catalog import write as write_map_catalog
        write_map_catalog(ROOT)
    # Cover direct photo/assignment edits too: packaging must not retain an old
    # static hero while the runtime catalog points at a newer photograph.
    if __package__:
        from .refresh_detail_photos import refresh as refresh_detail_photos
    else:
        from refresh_detail_photos import refresh as refresh_detail_photos
    refresh_detail_photos(include_shared_records=data_asset_base_url is None)
    # The browser's reviewed-photo index and detail shards are derived from the
    # tracked assignment JSON; they are ignored in Git and built here.
    if __package__:
        from .reviewed_photo_browser_data import build as build_reviewed_photo_data, generated_files as reviewed_photo_files
    else:
        from reviewed_photo_browser_data import build as build_reviewed_photo_data, generated_files as reviewed_photo_files
    build_reviewed_photo_data(ROOT)
    # The map's region lookup reads per-cell boundary files built from the two
    # tracked boundary datasets; also ignored in Git and built here.
    if __package__:
        from .boundary_tiles import build as build_boundary_tiles, generated_files as boundary_tile_files
    else:
        from boundary_tiles import build as build_boundary_tiles, generated_files as boundary_tile_files
    build_boundary_tiles(ROOT)
    # The area pages' and comparison's data, split from regions/area-index.json.
    if __package__:
        from .area_data import write as write_area_data
    else:
        from area_data import write as write_area_data
    area_data_started = time.perf_counter()
    area_data_files = write_area_data(ROOT)
    area_data_seconds = time.perf_counter() - area_data_started
    # Likewise the browser's photo URL resolver, from datasets/dive-site-photo-r2.json.
    write_browser_url_map(ROOT)
    photo_url_files = browser_url_map_files(ROOT)
    # The map's per-language dive-site names, split from the whole name file.
    name_pack_files = [Path(line) for line in subprocess.run(
        ["node", str(ROOT / "tools" / "dive_site_name_packs.js")], cwd=ROOT, check=True,
        stdout=subprocess.PIPE, text=True).stdout.split()]
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    selection_started = time.perf_counter()
    paths = tracked_and_untracked_site_files(
        externalize_tides=args.skip_external_data or tide_asset_base_url is not None or data_asset_base_url is not None,
        externalize_data=args.skip_external_data or data_asset_base_url is not None,
    )
    selected = set(paths)
    paths.extend(path for path in (*reviewed_photo_files(ROOT), *boundary_tile_files(ROOT), *photo_url_files, *name_pack_files,
                                   *area_data_files)
                 if path not in selected)
    if args.skip_external_data:
        # Keep the map's core catalog and small bathymetry release in this preview;
        # leave large terrain and other environmental payloads out.
        included_paths = set(paths)
        for asset_path in (*R2_STARTUP_MANIFESTS, *LOCAL_PREVIEW_ASSET_PATHS):
            source = ROOT / asset_path
            if source.is_file():
                candidates = [source]
            elif source.is_dir():
                candidates = source.rglob("*")
            else:
                continue
            for candidate in candidates:
                relative = candidate.relative_to(ROOT)
                if candidate.is_file() and relative not in included_paths:
                    paths.append(relative)
                    included_paths.add(relative)
        # Wrangler's local asset server rejects individual files larger than 25 MiB.
        paths = [path for path in paths if (ROOT / path).stat().st_size <= 25 * 1024 * 1024]
    selection_seconds = time.perf_counter() - selection_started
    copy_started = time.perf_counter()
    total_bytes = 0
    static_site_index = StaticSiteIndex()
    # With the deployed data's address known, the scores every page shows are sampled from that data now;
    # any failure stops the build. Without it (a local preview) the committed scores are used.
    fresh_scores = None
    if data_asset_base_url is not None and not args.skip_external_data:
        scores_started = time.perf_counter()
        fresh_scores = PrecomputedScores.compute(ROOT / ".cache" / "precomputed-scores", data_asset_base_url)
        print(f"Scores recomputed from {data_asset_base_url}: {fresh_scores.summary} "
              f"in {time.perf_counter() - scores_started:.1f}s")
    # The destination values derived from those scores, packaged instead of the committed ones.
    fresh_files = write_destination_scores(
        fresh_scores.scores_file, ROOT / ".cache" / "destination-scores") if fresh_scores else {}
    unpackaged = sorted(path.as_posix() for path in set(fresh_files) - set(paths))
    if unpackaged:
        raise SystemExit("Recomputed destination files are not part of the site: " + ", ".join(unpackaged))
    # What the scores were computed by, and the shards' hash: the rating scripts carry both, and every
    # reference to them is versioned by the text that is deployed (tools/script_versions.py).
    scoring_inputs = fresh_scores.inputs_version if fresh_scores else inputs_version(ROOT)
    script_versions = ScriptVersions(ROOT, shard_version=fresh_scores.summary["shardVersion"] if fresh_scores else None,
                                     inputs_version=scoring_inputs)
    monthly_ratings = MonthlyRatings(ROOT, fresh_scores.scores_file if fresh_scores else None, inputs_version=scoring_inputs if fresh_scores else None)
    nearby_fallback = NearbyFallback(ROOT)
    site_species = SiteSpecies(ROOT)
    page_languages = PageLanguages(ROOT)
    card_photos = CardPhotos(ROOT)
    destination_species = DestinationSpecies(ROOT)
    for relative in paths:
        destination = output / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(fresh_files.get(relative, ROOT / relative), destination)
        if relative.suffix == ".html":
            markup = install_shared_header_assets(destination.read_text(encoding="utf-8"), app_version)
            markup = install_analytics(install_social_meta(markup))
            markup = script_versions.rewrite(markup)
            # Cards written before a site had its own photo get it here too.
            markup = card_photos.install(markup)
            if relative.parts[0] == "dive-sites":
                markup = site_species.install(relative, nearby_fallback.install(monthly_ratings.install(order_facts(refresh_facts_and_intro(markup)))))
                markup = page_languages.install(relative, markup)
            elif relative.parts[0] == "regions":
                # Destination pages list the species recorded there from the current sightings data.
                markup = destination_species.install(markup)
            static_site_index.add_page(relative, markup)
            destination.write_text(markup, encoding="utf-8")
        total_bytes += destination.stat().st_size
    if fresh_scores:
        fresh_scores.install(output)
    script_versions.install(output)
    # The share-preview Worker reads these shards to land detail shares on indexed pages.
    share_index_count = static_site_index.write(output)
    # The site-i18n Worker reads these to serve /<lang>/dive-sites/<slug>/ (tools/page_languages.py).
    translation_summary = page_languages.write(output)
    if (ROOT / "sitemap.xml").is_file():
        sitemap_summary = write_sitemaps(ROOT, output)
        print(f"Sitemaps: {sitemap_summary}; share index: {share_index_count:,} dive-site pages")
    print(f"Destination pages: marine life on {destination_species.installed:,}")
    print(f"Dive-site pages: monthly ratings on {monthly_ratings.installed:,}, "
          f"nearby fallback on {nearby_fallback.installed:,}, marine life on {site_species.installed:,}, "
          "language versions " + ", ".join(f"{language} {count:,}" for language, count in translation_summary["versions"].items()))

    render_app_version(output / "index.html", app_version)
    # Before versioning the loader: its content includes these versions.
    render_language_pack_versions(output)
    render_script_versions(output / "index.html", output)
    # Static detail/permalink menus and the JS-created browse header must show
    # the same release as the map, rather than their source-template baseline.
    for relative in paths:
        if (relative.suffix == ".html" and relative != Path("index.html")) or relative == Path("js/seo-browse-header.js"):
            render_app_version(output / relative, app_version, required=False)
    render_r2_startup_manifests(output / "index.html", data_asset_base_url)
    render_catalog_early_base(output / "index.html", data_asset_base_url)
    copy_seconds = time.perf_counter() - copy_started

    deployment_config = output / TIDE_DEPLOYMENT_CONFIG
    deployment_config.parent.mkdir(parents=True, exist_ok=True)
    deployment_config.write_text(
        "// Generated by tools/prepare_pages.py; set only through deployment configuration.\n"
        f"export const TIDE_ASSET_BASE_URL = {json.dumps(tide_asset_base_url)};\n",
        encoding="utf-8",
    )
    total_bytes += deployment_config.stat().st_size

    data_assets_config = output / Path("js/data-assets-config.js")
    data_assets_config.write_text(
        "// Generated by tools/prepare_pages.py; set only through deployment configuration.\n"
        f"window.DIVEATLAS_DATA_ASSET_BASE_URL = {json.dumps(data_asset_base_url)};\n",
        encoding="utf-8",
    )
    total_bytes += data_assets_config.stat().st_size
    data_assets_runtime = output / Path("js/data-assets.js")
    total_bytes += data_assets_runtime.stat().st_size

    validation_started = time.perf_counter()
    validate_index(output)
    validation_seconds = time.perf_counter() - validation_started
    print(
        f"Static site artifact ready: {len(paths) + 2:,} files, {total_bytes:,} bytes "
        f"({total_bytes / 1_000_000:.1f} MB) at {output}; "
        f"area data {area_data_seconds:.1f}s, selection {selection_seconds:.1f}s, copy {copy_seconds:.1f}s, "
        f"validation {validation_seconds:.1f}s, total {time.perf_counter() - started_at:.1f}s; "
        f"Tide mode {'omitted (local preview)' if args.skip_external_data else 'external' if tide_asset_base_url else 'bundled'}; "
        f"data mode {'omitted (local preview)' if args.skip_external_data else 'external' if data_asset_base_url else 'bundled'}"
    )


if __name__ == "__main__":
    main()
