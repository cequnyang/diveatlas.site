# Dive-site photos

All photos live under `assets/dive-sites/<siteId>/`, using the stable DiveAtlas UID. Keep original source archives outside this directory. Changing storage paths does not change photo identity, rights or approval status.

- `hero.webp`: verified user-provided photo, registered in `datasets/dive-site-photos.js`.
- `hero.jpg`: one reviewed image shared by desktop/mobile heroes, map popups, directory cards and related cards. The browser crops it to the existing frame using centered `object-fit: cover`; the enlarged preview shows the full stored composition.
- `photo-<source-hash-prefix>.jpg`: additional, individually evidenced preview options. Each is listed in its UUID's `additional_photos` array with its own creator/source/licence, relationship and review metadata. These files do not replace `hero.jpg` or become card images. The existing preview thumbnail rail and mobile swipes switch between the hero and extras, updating linked attribution for each selection.

`assignments.json` at this directory root is the active reviewed-photo manifest and retains current credits and review metadata. `images.css` is shared presentation. Only UID photo folders belong here; historical batch records stay outside the published assets. Preserve creator, source, exact licence, crop notices and review caveats when changing an assignment.

The owner accepts low-resolution, soft, hazy, colour-cast or tightly framed real photographs when their site/context identity and reuse evidence support the assignment. Record those visual limitations as notes, not rejection gates. Preserve existing heroes when adding options. Geographic/identity conflicts, missing reuse evidence and explicit historical-use restrictions remain separate review issues. Some collections require an exact acknowledgement; `attribution_detail` keeps that text accessible per image under “Collection credit” in the enlarged preview.

Published assignments must not contain private `source_review_manifest` or `original_archive` paths. The importer retains local provenance in `assignments.json` beside the private decision file, and publishes source-page links, creator/licence evidence and available original hashes. Run `npm run check:dataset-paths` before publishing; assets cannot reference the local research tree.

Run `python maintenance/build_reviewed_site_photo_catalog.py` to validate active assignments and rebuild the browser photo data without generating image derivatives. The browser never imports these JSON files whole: `tools/reviewed_photo_browser_data.py` derives an ignored `assets/reviewed-photos/` folder with a compact startup `index.json` (one row per hero: UUID, slug, image, short credit and links) and `details/<first two UUID digits>.json` shards holding attribution detail, supporting photos and `additional-preview-options.json` entries, fetched when a preview opens. `npm run build` and the browser-test server rebuild it when these sources change; nothing generated is tracked. Apply additional explicitly selected images with `maintenance/apply_additional_reviewed_photos.py`; it writes directly to UID directories. Historical private batch scripts target the old pre-UID layout and must be ported before reuse; the one-time migration to UID directories has been applied and its script removed.

Exact duplicate display files share one canonical asset, including across explicitly assigned site records. The storage UUID is not a geographic match: each assignment retains its own site UUID, source, creator, licence and evidence. Preview options may point to `hero.jpg` when they use identical bytes. Never overwrite a shared canonical file to change one site's photo; assign that site a new asset URL instead. Run `python maintenance/deduplicate_site_photos.py` for an exact-SHA256 dry run, or add `--apply` to update references and remove redundant copies. Different photos, resolutions and compositions are not merged based on visual similarity. Private audit backups remain under ignored `data/`.

Verified R2 display copies are mapped in `datasets/dive-site-photo-r2.json` to immutable `https://assets.diveatlas.site/site-photos/v1/<stored-file-sha256>.<ext>` URLs. Assignments keep canonical asset identifiers and all identity/credit evidence. The shared Python/browser resolver changes transport only; explicit rights-evidence holds remain local. Uploaded bytes are **not Git source**: the generated `.gitignore` in this directory keeps optional canonical-path local backups ignored. Builders and a clean checkout resolve missing uploaded files through the verified URL/size/SHA256 manifest. Never force-add those backups. The catalogue builder refreshes ignore rules, browser URL mappings, static/shared detail photos and the photo directory. The browser resolver `js/dive-site-photo-asset-urls.js` is derived from the manifest by `tools/photo_asset_urls.py` and ignored in Git; `npm run build` and the browser-test server regenerate it. For a local-URL rollback, restore missing backups from your local archive or R2, set the mapping's `enabled` to false and rebuild; the packager then includes the available ignored backups. No remote deletions are needed. Public image hosting authorization is separate from website deployment authorization.

On 2026-11-13, the owner explicitly authorized R2 hosting for the remaining 65 Git-tracked JPEGs despite their existing incomplete source/attribution evidence holds. Their assignment-level `rights_status` warnings remain unresolved and unchanged; a verified transport mapping proves byte delivery, not permission approval. The temporary override did not relax the upload tool for future batches.

Reviewed assignments use a single `hero` URL. Existing heroes preserve the former desktop composition byte-for-byte; separate mobile crops and thumbnails were removed by a one-time migration. Future imports resize the full EXIF-oriented source composition to fit within 1600×1600 without pre-cropping. Cards and map popups use that same hero URL and crop it within their frames; no separate thumbnail file is generated. This reduces stored derivatives but makes small previews download the full image. Browser cropping changes presentation, not downloaded file size. Preserve the recorded source crop evidence for older heroes; browser cropping cannot restore content outside those stored images.

For regional context, allocate eligible photographs across sites together with
`maintenance/distinct_photo_allocation.py`. Independent nearest-photo choices
can give an entire cluster the same hero. Key candidates by original-photo
identity (source revision hash where available), not derivative URL, crop or
storage UUID. Reserve confirmed site heroes and their originals. The allocator
maximizes the number of distinct matches before minimizing distance/cost, so a
site with several candidates does not take another site's only photograph.
Unmatched sites remain an explicit collection backlog; the allocator never
silently shares one original or changes page layout to conceal a shortage.
For an already populated region with too few originals, `spread_existing`
reduces nearby duplicate pairs among eligible existing photos. It keeps
confirmed heroes fixed and leaves shortages visible in the allocation report.
This is an improvement to finite existing coverage, not a claim that every site
now has its own photograph. New independently sourced photos remain preferable.
Apply verified replacements through the assignment/catalog builders so map
popups, detail pages and cards continue to use the same assigned photo and
linked attribution. Verify the allocator offline with
`python maintenance/test_distinct_photo_allocation.py -v`.
When a canonical `photo-*.jpg` or `preview-option-*.jpg` becomes a hero, retain
its UUID/source join in `additional-preview-options.json`. The assignment owns
the hero role; the preview registry must not create a second gallery copy of
the same original. Keep an unknown original SHA-256 explicitly null and retain
the source revision SHA-1 when available, rather than using a derivative's
hash as if it described the original.

A photo is requested only when its dive-site popup opens.

When a site has no verified user-provided photo, the popup uses an illustrative fallback from the public R2 feature-image catalog. It prefers a matching reviewed feature, then a matching legacy type; a stable site UUID selects among images of that type so the choice is consistent across visits. Sites without a matching type use a reef image as the general fallback. A verified user-provided photo always takes precedence. Fallback alt text and visible credits identify the image as illustrative and retain its source and license attribution.

After adding or changing feature images in R2, rebuild the browser catalog from the public image manifest:

```powershell
python scripts/build_dive_site_fallback_photo_catalog.py
```

Register each photo in `datasets/dive-site-photos.js`. The object key and its `siteId` must exactly match the DiveAtlas UUID in field `[12]` of the corresponding row in `datasets/dive-sites.js`. Include a meaningful `alt`, `credit`, `source`, `license`, and `locationConfidence: "exact"`; `capturedAt` is optional.

The original flattened source data provides source names such as `osm`, `padi`, and `ssi`, but no stable per-site source identifier. Each current record therefore has a DiveAtlas-owned UUID stored directly in the local dataset. These UUIDs are assigned once: preserve them when changing coordinates, names, translations, or other fields, and never regenerate them during a build. For newly imported records, assign a UUID once when adding the record and retain it in the dataset on future updates. Do not match photo metadata by names, coordinates, translations, or array order.

Records with the same normalized name (Unicode NFKC, case-insensitive and whitespace-normalized) within 3 km are possible identity candidates only. Preserve their separate rows and source evidence. Use `tools/dive_site_record_reviews.json` for explicit candidate, distinct or confirmed decisions; only an evidence-backed confirmed group selects a canonical ID. Historical retired UUIDs in optional field `[13]` preserve metadata lookup but do not independently establish identity, because earlier imports used heuristic merging. See `docs/shared-dive-site-details.md` for the review and compatibility contract.
