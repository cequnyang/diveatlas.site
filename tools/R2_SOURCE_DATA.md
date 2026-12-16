# R2 source snapshots

The coral-record and fish-survey snapshots are canonical in the immutable R2 data release. The site and offline data-release builder read them from R2; they are not checked into the GitHub repository.

Python tools use `tools/r2_source_data.py`; local Node analysis tools use an ignored `tools/r2_source_data.js` counterpart. Each helper reads the current release URL from `SOURCE_DATA_ASSET_BASE_URL` or `DATA_ASSET_BASE_URL`, then from the generated `_site/js/data-assets-config.js`, and finally from the public deployed site config. It checks the release manifest and verifies each downloaded file's byte count and SHA-256 before caching it under ignored `data/.build/r2/source-cache/`.

The five small startup manifests and temperature metadata also live only in R2 as their canonical copy. Their ignored working copies are needed only for local development, where the app serves data from disk. On a fresh checkout, run `npm run prepare:local-manifests`; it downloads the startup files from the configured public release and verifies their checksums before writing them under `datasets/`. If a local file differs, the command stops instead of replacing it unless `--force` is explicitly passed through to the script.

To stage a new release, set `SOURCE_DATA_ASSET_BASE_URL` to the current immutable R2 release URL (or set `DATA_ASSET_BASE_URL`) and run:

```powershell
python tools/stage_data_release.py --release <new-release-id>
```

The builder copies the coral and fish snapshots from the configured R2 release and stages the other runtime datasets from their existing local production inputs. Complete releases are normally immutable. For the designated startup assets, an explicit append mode can add previously absent objects to an existing release, verify their hashes, and update the release inventory last. It refuses to overwrite any existing data object or accept an unlisted object in the prefix.

To append the coral-occurrence, bathymetry, reef raster/vector, and terrain manifests plus Temperature metadata to an existing release:

```powershell
python tools/stage_data_release.py --release 2026-10-05-v2 --startup-data-only
./tools/upload_r2_data_release.ps1 `
  -ReleaseDirectory data/.build/r2/releases/2026-10-05-v2 `
  -AssetBaseUrl https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  -AppOrigin https://diveatlas.site `
  -AppendExisting
```

The inventory is replaced only after all six files are present and verified. Consumers fetch the small inventory with a cache-busting query because earlier releases used a year-long immutable cache header for that URL.

The dive-site catalog and its two compressed sidecars are part of live search and popup rendering. R2 release objects are immutable, so replacements use versioned keys and the app is updated to request those keys. Stage only the relevant objects and append them to the active release; do not overwrite existing objects or change the site's configured release URL. For a summary-only refresh, use `--dive-site-summary-only`; this stages the next versioned summary sidecar without resending the unchanged search index:

```powershell
python tools/stage_data_release.py --release 2026-10-05-v2 --dive-site-catalog-only `
  --releases-directory $env:TEMP/diveatlas-r2-catalog
./tools/upload_r2_data_release.ps1 `
  -ReleaseDirectory (Join-Path $env:TEMP 'diveatlas-r2-catalog/2026-10-05-v2') `
  -AssetBaseUrl https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  -AppOrigin https://diveatlas.site `
  -AppendExisting

python tools/stage_data_release.py --release 2026-10-05-v2 --dive-site-search-assets-only `
  --releases-directory $env:TEMP/diveatlas-r2-search
./tools/upload_r2_data_release.ps1 `
  -ReleaseDirectory (Join-Path $env:TEMP 'diveatlas-r2-search/2026-10-05-v2') `
  -AssetBaseUrl https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  -AppOrigin https://diveatlas.site `
  -AppendExisting
```

Append mode publishes `data/dive-sites-v3.js` plus `data/dive-site-search-locations-v4.json.gz` and `data/dive-site-summaries-v3.json.gz` in addition to the designated startup files. Later summary-only refreshes use a new summary version so existing cached clients keep their verified data. The catalog and sidecar inventories can be staged separately, then appended in sequence; each inventory is updated after its objects are uploaded and verified.

For the map and Compare search catalogs, export recommendations from the same
checkout as `datasets/dive-sites.js` and stage both catalogs together. The
current search pages use `data/dive-sites-v4.js` and
`data/dive-site-details/v3/recommendations.json` with its listed shards.

```powershell
python tools/export_dive_site_details.py --output data/.build/r2/search-catalog-export
python tools/stage_data_release.py --release 2026-10-05-v2 `
  --dive-site-search-catalogs-from data/.build/r2/search-catalog-export/data/dive-site-details/v2 `
  --releases-directory data/.build/r2/search-catalog-release
./tools/upload_r2_data_release.ps1 `
  -ReleaseDirectory data/.build/r2/search-catalog-release/2026-10-05-v2 `
  -AssetBaseUrl https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  -AppOrigin https://diveatlas.site -AppendExisting
python tools/verify_r2_data_release.py `
  --asset-base-url https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  --app-origin https://diveatlas.site --startup-assets-only --require-search-catalogs
```

Validate the public objects before deploying the new browser paths. For the
next catalog refresh, increment both sets of R2 keys together with the staging
and runtime references.

## Environmental query slices

Dive Conditions reads only the selected month and 5 m temperature slice plus the selected month's clarity slice. Temperature profile and annual-chart slices are fetched only when those popup tabs are opened. The v2 data is a byte-preserving split of the current v1 quantized chunks; nearest-cell lookup, missing sentinels, and source values do not change. The extra small objects increase the Temperature archive by about 26 MB in the current dataset, while making the common point query substantially smaller.

After building new v2 assets from the existing local production chunks, prepare an additive release extension with:

```powershell
python tools/rechunk_environmental_queries.py
python tools/stage_data_release.py --release <current-release-id> --environmental-query-only `
  --releases-directory $env:TEMP/diveatlas-environmental-query
```

Review and verify the generated release before using the existing append procedure. The uploader sends the many small v2 chunks through the AWS transfer manager and writes the release inventory last. The query readers use v2 when its metadata exists and fall back to v1 on HTTP 404, so the application code and the additive R2 assets can be released in either order without making lookups unavailable.

## Slim map catalog

`tools/dive_site_slim_catalog.py` builds the slim map catalog `data/dive-sites-v8.js`
from `datasets/dive-sites.js`: field [17] keeps only `{"status": "reviewed"}`
(with `"evidence": 1` when the site has evidence links), and the evidence strings
move to `data/dive-site-evidence/v1/<lat>_<lng>.json` (10-degree areas, listed in
`DIVE_SITE_EVIDENCE_AREAS`). `data/dive-sites-v7.js` stays as the source's exact copy.

The map loads the same rows from `data/dive-site-catalog/v1/all.json`, decoded by
`js/dive-site-catalog-areas.js`: every 10-degree area with its site UUIDs as base64
bytes and each row's catalog position (about a fifth smaller than v8). The same
folder holds an `index.json` and one file per area. While `all.json` downloads, the
map loads the area files in view (up to 12) and draws those sites first, and at
zoom 6 and wider draws the clusters in `overview.json` (about 45 KB compressed).
`--dive-site-catalog-overview-only` stages just that file.
`--dive-site-catalog-areas-only` stages just this folder, for a release that already
has v8 and the evidence files.
Local builds and the test server generate these files under `data/`.
The check below rebuilds these files, so a change to the catalog source needs new
slim versions too. Stage and upload them with:

```powershell
python tools/stage_data_release.py --release 2026-10-05-v2 --dive-site-slim-catalog-only `
  --releases-directory data/.build/r2/slim-catalog-release
./tools/upload_r2_data_release.ps1 `
  -ReleaseDirectory data/.build/r2/slim-catalog-release/2026-10-05-v2 `
  -AssetBaseUrl https://assets.diveatlas.site/releases/2026-10-05-v2/ `
  -AppOrigin https://diveatlas.site -AppendExisting
```

## Keeping R2 in step with a commit

`tools/r2_release_paths.json` names the current versioned R2 keys for the map
catalog, search sidecars, per-site detail records and recommendation shards.
CI runs `tools/check_r2_release_matches_source.py` first: it rebuilds the
detail export from this commit and fails, listing the stale or missing
objects, when R2 does not hold byte-identical copies. When a commit changes
any of those sources, stage and upload the refreshed files under new versions,
then update `r2_release_paths.json` and the browser references;
`tests/unit/test_r2_release_paths.py` fails if they disagree. Never overwrite
an existing version. Hashes are compared with CI's Linux checkout, so the
exporter writes LF line endings and `.gitattributes` keeps `datasets/dive-sites.js`
in LF on Windows too; stage uploads from such a checkout.

Edits to `datasets/dive-site-summaries.json.gz` change the summary sidecar
and, because the export embeds each site's summary, most detail records. Bump
both: the `dive-site-summaries.json.gz` dataset version and the shared
detail/recommendation `release` directory. Then stage from this commit's export.
Both modes read their keys from `r2_release_paths.json`:

```powershell
python tools/export_dive_site_details.py --output data/.build/r2/details-export
python tools/stage_data_release.py --release 2026-10-05-v2 `
  --dive-site-details-from data/.build/r2/details-export `
  --releases-directory data/.build/r2/details-release
python tools/stage_data_release.py --release 2026-10-05-v2 --dive-site-summary-only `
  --releases-directory data/.build/r2/summary-release
```

Upload each staged directory with `upload_r2_data_release.ps1 -AppendExisting`
as above. Then run `check_r2_release_matches_source.py` against the release
before you merge.

The browser suite caches each R2 object it requests in `.cache/r2-test-data`
(`DIVEATLAS_TEST_R2_CACHE_DIR`), and CI persists that directory between runs,
so tests read release data from disk instead of the network. Set the same
variable locally to make R2-backed test runs repeatable.
