# DiveAtlas dive-site detail pages

For the shared browser-rendered page (`dive-site.html?id=<UUID>`) and per-site R2
data publication, see [Shared dive-site detail page](../docs/shared-dive-site-details.md).
The generator maintains individual indexed detail pages, crawlable site and destination directories, and the complete area browser. The destination photo directory is the primary `/regions/` view; the area browser remains available in a collapsed section.

The generator publishes factual, server-readable HTML detail pages for every dive-site record that passes the content gate, plus destination pages and a complete interactive area browser. Each indexed page has a canonical URL and source links; the area browser uses a compact generated index so people can browse the full map catalog without loading the map application or its large datasets. `/regions/` leads with its 461 destination photo cards, while area browsing is tucked into a disclosure and opens automatically for `/regions/?area=...` links. Static destination and dive-site lists are split into generated pages of 30 entries; interactive area lists render 30 entries per page.

## Generate the indexed catalog

From the repository root:

```powershell
python tools/generate_seo_pages.py
```

The default build writes every indexed site and destination page that passes the content gates, plus `/dive-sites/` and `/regions/` browse pages, a content-hashed `/dive-sites/recommendation-candidates-<hash>.json`, `/regions/area-index.json`, and `sitemap.xml`. To preview a smaller SEO output, pass limits such as `--site-limit 5 --region-limit 2`; those limits only affect that build. The `dive-sites/` and `regions/` trees are generator-owned and are rebuilt on every run; keep hand-authored content outside those directories. Directory pages link to generated pages using ordinary HTML anchors, and both directory URLs and all generated detail and destination pages are listed in the sitemap. The homepage menu links to the site and destination directories in its static HTML. The generator replaces the root sitemap from URLs it successfully writes.

## Inputs and record fields

- `datasets/dive-sites.js`: `window.DIVE_SITES_DATA` row arrays. Field indexes are name `[0]`, latitude `[1]`, longitude `[2]`, depth minimum `[3]`, depth maximum `[4]`, recorded depth when no range exists `[5]`, difficulty `[6]`, site types `[7]`, provider keys `[8]`, country `[9]`, region/locality `[10]`, aliases `[11]`, persistent UUID `[12]`, optional retired UUIDs `[13]`, and reviewed setting/access/features `[14]`–`[16]` when metadata `[17]` has status `reviewed`.
- `datasets/dive-site-photos.js`: UUID-keyed exact-site photo metadata. Only owned personal images with exact location confidence, alt text, and a local WebP asset are eligible; legacy UUIDs are respected.
- `datasets/dive-site-fallback-photos.js`: curated illustrative images used by the map popup when no exact-site photo exists. The generator selects the same feature group and stable image as the popup, keeps the illustrative warning, and shows the photo credit.
- `datasets/area-photos.json`: attributed photo assignments for matched entries in `/regions/area-index.json`. Assignments use a unique source image per area; missing or failed photos show the DiveAtlas logo as a fallback instead of inheriting a regional representative. Photo cards link to the image source and license.
- `datasets/destination-photo-assignments.json`: explicit destination URL to area-photo assignment for every indexed destination page. The generator resolves credits and license details from `area-photos.json`, and fails if a destination is missing, stale, or points at a different source record.
- `datasets/dive-site-summaries.json.gz`: published English site summaries and their references, keyed by persistent UUID. The generator applies the same publication defaults as the map popup.

The SEO page generator itself does not call external APIs, reverse geocoding, map JavaScript, coral snapshots, or tile loaders. Summary text and record-specific source links come from the local published summary and reviewed metadata datasets. The separate area-photo refresh workflow is described below.

## Selection and content thresholds

A site page requires a nonempty, non-corrupt name; a unique persistent UUID; valid latitude and longitude; at least country or region context; coordinates unique across the source dataset; a linked source; and at least three populated content blocks among published summary, recorded depth, difficulty, recorded site features, reviewed setting, and reviewed access. Names, coordinates, aliases, sources, and photos do not count as content blocks: they identify or support a page but do not describe the dive site. Records below this bar remain in the full interactive map catalog but are omitted from SEO detail pages, directories, and the sitemap. Missing facts are omitted from each page instead of being shown as empty fields. Selection sorts by available factual attributes, then by normalized name and recorded location for reproducibility.

Region grouping uses only exact recorded `country` and `region` values. A destination page requires at least 3 site pages that pass the site content gate; smaller groups remain available in the full area browser and do not receive an indexed destination page. When both values exist, its stable path is `/regions/<country-slug>/<region-slug>/`; the country prefix distinguishes same-named regions. If country is absent but a region value is present, the path is `/regions/<region-slug>/`. Destinations are selected by site-page count, then by country and region name.

The generator rejects missing or malformed IDs, invalid coordinates, all records in exact-coordinate duplicate groups, names containing Unicode replacement/control characters, missing location context, missing linked sources, and records below the substantive-content threshold. It never infers a country or region from coordinates. Preview limits do not weaken these quality gates.

## Area photo assignments

Detail-photo first-paint rollout is controlled by `datasets/detail-photo-rollout.json`.
The shared loader normalizes those sites' main-photo assignments from
`assets/dive-sites/assignments.json` into the photo fields consumed by both the
static generator and `export_dive_site_details.py`. The `all-main-assignments`
selection includes every assigned main photo, including surface/context photos
with their existing labels and visibility choices. Renderers contain no site-specific selection or assignment fetch.
The selection retains the existing identity/rights caveats and does not authorize
publication. Regenerate the detail JSON alongside the static pages when changing
rollout membership; deploy those data artifacts together with renderer changes.

Applying a reviewed photo batch with `maintenance/apply_additional_reviewed_photos.py --apply`
now rebuilds the reviewed catalog, refreshes assigned photos in both existing
detail-page outputs, and rebuilds the local, unpublished `photo-dive-sites.html`. Running
`python maintenance/build_reviewed_site_photo_catalog.py` does the same after
other assignment edits. Staging without `--apply` does not refresh public outputs.
The refresh preserves facts, map controls, recommendations and identity URLs;
unchanged outputs are not rewritten. It validates the entire batch before writing
detail outputs and fails visibly on missing/invalid pages or records. Run the
normal initial detail exporters first in a clean checkout. For repair without
rebuilding the browser catalog, use `python tools/refresh_detail_photos.py`.

Hero workflow coverage: applying reviewed batches and exact-byte deduplication
rebuild the reviewed catalog; legacy folder organization and shared-hero migration
now do the same. The site packaging build also refreshes both detail outputs
before copying files, covering direct assignment edits and personal-photo registry
changes. Refresh errors stop these commands rather than reporting success with
stale pages. Discovery, staging and hosting preparation do not activate heroes.
New hero-writing commands must call the catalog builder after applying metadata;
they must not depend on a later browser image replacement.

Openverse searches default to two result pages; `--openverse-pages 3` searches a third page only when page two is full. The option accepts 1–5 pages and preserves the same license, place-evidence, and duplicate-photo filters.

Run `python tools/generate_area_photo_manifest.py --geo-anchors 10 --expand-existing --broad-title-search --site-name-search --openverse-search` to expand the current 1,620-area photo manifest. The script searches Wikimedia Commons by area and dive-site names, searches near recorded dive-site coordinates, and can query multiple pages of larger Openverse photos under CC BY, CC BY-SA, CC0 or public-domain licenses. It requires location evidence from an exact area-name phrase, a named dive-site phrase, a human-applied Openverse title/tag matching a named part of the area, or a Commons geotag within 10 km of a listed dive site. Generic or homonymous place components require a second local phrase. Openverse-indexed Commons files have their Commons page hashes resolved so duplicates across catalogs are removed. `--no-geotagged` skips coordinate search, `--geo-anchors` accepts 1–10 spatially spread locations per area (default 2), `--broad-title-search` searches area names without a parent qualifier, `--site-name-search` searches listed dive sites (up to 10 per area; default 5), `--openverse-search` adds large-photo searches by area-name components, `--expand-existing` preserves current assignments and searches only areas without photos, and `--refresh` ignores the temporary candidate and geotag caches. Requests use descriptive User-Agents and cache files in the operating system temporary directory so interrupted runs can resume. The manifest stores source-linked thumbnail URLs, creators and per-file licenses without adding image binaries to the repository. Candidates must have an accepted reuse license and attribution, adequate dimensions and an aesthetic-proxy score, and no explicit AI-generation marker. Clear off-topic subjects remain excluded. Underwater and marine-life photos rank ahead of coast and water landscapes, which rank ahead of other regional landscapes and wildlife. The selector tries each area's next-best qualifying image when its top choice is already assigned elsewhere, keeping source photos unique. Unmatched areas stay photo-free rather than inheriting a generic parent image. The aesthetic score is a shortlist proxy, not visual editorial approval; automated candidates still need inspection for beauty, exact subject relevance, and AI-generation indicators. Absence of an AI marker does not prove a file was human-made.

Destination-page photos are pinned separately by URL so each indexed destination has a stable, reviewable source selection. Directory thumbnails show the image without an overlay; destination pages show the linked source title, creator, WebP conversion note, and license at the image bottom. The current set contains a small editorially reviewed pilot and a larger automated candidate set, so the no-marker check is not a blanket claim that every image is human-created or visually approved.

## Slugs and duplicate protection

Slugs are lowercase ASCII produced from Unicode NFKD normalization and punctuation folding. Names with no ASCII transliteration use a stable `site-<UUID-prefix>` fallback. Duplicate names receive recorded region/country context; any remaining collision receives the persistent UUID prefix. Collision detection considers the full eligible candidate set, not the current limit, so expanding the cap does not change existing site slugs. Duplicate coordinates are rejected rather than assigned separate pages. Generated page titles and descriptions are checked for uniqueness before output.

## Page and sitemap output

- `/dive-sites/<slug>/` contains an individual generated dive-site page that passed the content gate.
- `/dive-sites/` lists 30 generated dive-site profiles at a time, sorted by recorded country, region, and site name. Additional pages use `/dive-sites/page/<n>/` and are included in the sitemap.
- `/regions/` leads with static destination photo cards and links to each generated destination page. Its collapsed “Browse dive sites by area” section retains the interactive area browser.
- `/dive-sites/<slug>/` contains static title, description, canonical, one H1, recorded facts, optional verified photo, region link and coordinates that open the exact point in Google Maps.
- `/regions/<country>/<region>/` contains an individual generated region page.
- `/regions/<country>/<region>/` includes the generated site count, 30 site links per page, calculated coordinate bounds, map link, same-country destination links where available, and its attributed destination photo. Further site pages are generated under `/sites/page/<n>/` beneath that destination; long related-destination lists get `/related/page/<n>/` pages.
- The primary destination list on `/regions/` shows 30 destinations per generated page; later pages use `/regions/page/<n>/`. Destination cards show a concise creator and license overlay on the image; destination pages overlay the linked title/source, creator, WebP conversion note, and license at the image bottom.
- `/dive-sites/recommendation-candidates-<hash>.json` is a shared list used only when a visitor opens the rating recommendations. Pages reference it by URL instead of duplicating the full candidate list in every HTML file; its content hash avoids stale-cache mismatches when the published set changes.
- Nearby, feature, and difficulty cards use exact recorded destination groups. Rating comparisons load the shared catalog on demand, then sample up to the 512 geographically closest published sites to keep the interaction bounded.
- `/regions/?area=...` opens the area browser and lists all public dive sites matching a recorded continent, subregion, country, or local region. The page supports search and pagination, showing 30 areas or matching sites per page, and reads one small file per area from `/regions/area-data/`, which `tools/area_data.py` builds from `/regions/area-index.json` and `datasets/area-photos-published.json`; filtered views set `noindex,follow` while the root directory remains indexable and is not added to the SEO sitemap.
- `sitemap.xml` contains the homepage, paginated browse pages, and only the detail URLs successfully generated in that run. It does not add resource files or unsupported `lastmod` values.

## Best diving by month (`tools/best_diving_pages.py`)

`/best-diving/` and `/best-diving/<month>/` (e.g. `/best-diving/january/`) rank destination pages by DiveAtlas Rating for each month. The generator owns the `best-diving/` tree; `generate_seo_pages.py` rebuilds it and adds its 13 URLs to the sitemap. To refresh only these pages, for example after `npm run ratings:monthly`, run `python tools/best_diving_pages.py`; it links only to destination and site pages that already exist and replaces just the `/best-diving/` entries in `sitemap.xml`.

- A destination's score for a month is the median rating of its dive sites from `datasets/dive-site-monthly-ratings.json.gz`. It needs at least 3 rated sites in every month; ratings recorded for different coordinates are ignored, as on the site pages. A deploy build (`DATA_ASSET_BASE_URL` set) derives `best-diving/` and the best months in `regions/destination-index.json` again from the scores it recomputes for the dive-site pages (`tools/destination_scores.py`); the committed copies are what local builds package.
- A month page lists up to 20 destinations for which that month scores at least "good" (70) and within 3 points of their best month, ordered by score, then site count. Each entry shows its destination photo, score, best months and its 3 top-rated sites that month.
- Destinations that stay at least "good" and vary by less than 5 points all year are not ranked; they appear in a separate "Good in any month" list, so the twelve pages do not repeat the same places.
- The data records some places under several region spellings (for example "Aqaba" and "Jordan Aqaba"). A destination whose sites centre within 40 km of a larger one is left out.
- Styles live in `/assets/best-diving.css`. Pages are English only for now.

## Where to see marine life (`tools/species_pages.py`)

`/species/` and `/species/<slug>/` (e.g. `/species/whale-shark/`) list, for each species, the destination pages where it has been recorded on the most days. `generate_seo_pages.py` rebuilds the `species/` tree and adds its URLs to the sitemap; `python tools/species_pages.py` refreshes only these pages and their `sitemap.xml` entries.

The pages read `datasets/species-sightings.json`, which `npm run species:sightings` (`tools/build_species_sightings.py`) builds offline from a local, git-ignored cache of GBIF occurrence-search results in `data/gbif-species/` (one `<Genus_species>.jsonl.gz` per species, plus `manifest.json` with the query filters and `datasets.json` with dataset titles and licences).

`npm run species:fetch` (`tools/fetch_gbif_species.py`) fills that cache from the GBIF API for every species in `SPECIES` that it does not hold yet; `--refresh` refetches all of them and `--species "Genus species"` one. Cached species are left as they are, so adding species does not change existing pages; each page shows its own download date. It requests only the observation types the build counts, and splits species above GBIF's 100,000-record paging limit by year or month. To add species: add them to `SPECIES` in `tools/build_species_sightings.py`, then run `npm run species:fetch`, `npm run species:sightings` and `python tools/species_pages.py`. The build skips species the cache does not hold yet and names them.

- A record counts for a destination when it lies within 25 km of one of its dive sites. Records with a coordinate uncertainty above 35 km are skipped; the limit keeps iNaturalist records of protected species, whose positions are blurred to a ~0.2° cell.
- Only human or unspecified observations count. Telemetry (`MACHINE_OBSERVATION`), specimens and eDNA samples are skipped, as are datasets whose titles mark them as tracking or telemetry studies.
- Destinations are ranked by days with at least one sighting, not by records, so a survey that logs many rows a day does not dominate. A destination needs 10 sighting days; its month chart needs 30 days across at least 6 months. A species needs 3 listed destinations for a page.
- As on the best-diving pages, a destination centred within 40 km of a larger one is left out; so is one that shares 80% of its sighting days with a busier listed destination (e.g. a state and one of its islands).
- Each page credits GBIF.org and its largest contributing datasets with their licences. Pages are English only for now.
- Destination landing pages show the same data in a **Marine life recorded here** section (`tools/destination_species.py`): each published species recorded there, its sighting days, its busiest months when they stand out, and a month chart, linked to its species page. `prepare_pages.py` installs it at build time, so committed pages follow the current dataset; `python tools/destination_species.py` refreshes the committed pages in place. Its copy is localized by `js/destination-overview-i18n.js`.
- The shared header menu links to `/species/` (“Browse marine life”), and the best-diving pages link to it at the foot.
- Above the destination list, a species page shows a profile from `datasets/species-profiles.json` (keyed by scientific name): a photo, its IUCN Red List category and a short description. A species without an entry gets a page without the profile. `npm run species:profiles` (`tools/build_species_profiles.py`) updates the file for every species in `species-sightings.json`, so run it after adding species. It needs network access to Wikidata, Wikimedia Commons and Wikipedia: the status and image come from the species' Wikidata item (found by GBIF taxon ID); when that item has no image or an unusable one (a drawing, under 800 px, a refused licence), the best-ranked usable photo in the species' Commons category is used, skipping files whose titles point to specimens, captive animals, maps or drawings; and the photo is the Commons file's 960 px thumbnail, used only under CC0, public domain, CC BY or CC BY-SA with an exact version and a named author; NC, ND and unlabelled files are refused. The photo's file page, author and licence are recorded and shown in the shared folded attribution pill. A species without a written description gets the first sentences of its English Wikipedia article, credited with a CC BY-SA 4.0 link. Descriptions already in the file are kept, photos are kept unless `--refresh-photos` is given, and `"photo_file": "File:…"` pins the Commons file to use instead of Wikidata's image. The script prints what each species still lacks.

## Build-time extras (`tools/seo_build_extras.py`)

`tools/prepare_pages.py` post-processes the Pages artifact; the repository pages are not rewritten.

- Every HTML page with a `<title>` gets Open Graph and Twitter card tags (title, description, canonical `og:url`, and the 1200×630 credited `general-coral.jpg` fallback card that the share-preview Worker serves from R2). Pages that already declare `og:` tags are left alone. Site photos are not used as card images because most need visible attribution that a social card cannot carry.
- `dive-sites/share-index/<xx>.json` (256 shards keyed by the UUID's first two hex digits) maps each dive-site UUID, including identity members, to its indexed `/dive-sites/<slug>/` page. The share-preview Worker reads it to land detail shares on the static page.
- The artifact's `sitemap.xml` is a sitemap index pointing to `sitemap-pages.xml`, `sitemap-regions.xml` and `sitemap-dive-sites.xml` (split into 10,000-URL files if needed). `<lastmod>` comes from `datasets/sitemap-lastmod.json`, which records, per URL path, a hash of the page with cache-busting `?v=` values and release labels removed, plus the date that content was first recorded. A URL gets `<lastmod>` only when its current hash matches the record; otherwise the date is omitted rather than guessed.
- The page also loads `/js/analytics.js` (see `docs/analytics.md`).
- Static dive-site pages (`tools/detail_page_extras.py`) get a crawlable **DiveAtlas Rating by month** section before Sources: twelve monthly scores, labels, and the best and lowest months, styled by `/assets/site-season.css`. Scores come from `datasets/dive-site-monthly-ratings.json.gz`, which `npm run ratings:monthly` (`tools/build_site_monthly_ratings.js`) precomputes from the local outlook release with the rating card's own sampling code, because the outlook grids are served from R2 and are not available to the Pages build. A page is skipped when its site has no ratings or its coordinates no longer match the recorded ones. The separate client-side "When to dive" chart plots raw conditions and is unchanged.
- **Language versions** (`tools/page_languages.py`). Each indexed dive-site page that is its own canonical and has a summary gets `<link rel="alternate" hreflang>` links for English, `x-default`, and each *launched* language (`LAUNCHED_LANGUAGES`: `zh` as `zh-Hans`, `es`, `de`, `ja`) in which that summary is translated. The language pages, `/<lang>/dive-sites/<slug>/`, are not files in the artifact: a static copy per language would exceed GitHub Pages' 1 GB site limit. The site-i18n Worker (`workers/site-i18n/`) serves them by translating the English page at the edge, and only the versions a page declares. The Worker is on the Workers free plan, whose 100,000 requests a day are shared with the auth and share-preview Workers, and every request to a language URL counts, cached or not. So only a few languages are launched (about 16,500 pages each), and links inside a language page stay English, so crawlers find language pages only through hreflang. To launch another of the 13 page languages, add it to `LAUNCHED_LANGUAGES`, add its route in `workers/site-i18n/wrangler.jsonc`, deploy the Worker, then build. The build writes the Worker's inputs to `/i18n/v1/` with `tools/build_page_translations.js`, for launched languages only: `ui/<lang>.json` (the browser's fixed page strings) and `sites/<lang>/<xx>.json` (256 shards of `{uuid: [localized name, translated summary]}`). The monthly section carries its facts as `data-season-*` attributes, so the Worker can word its summary in each language. On a language page, `data-page-language` on `<html>` sets the browser's language; the language selector opens another declared version, or else the English page, and clicked dive-site links open the same language. A version the page does not declare, or any missing translation file, makes the Worker redirect temporarily to the English page.
- Pages whose "Nearby" recommendations are empty (the generator groups nearby sites by recorded region, so sites with no region, or alone in theirs, had none) get the three closest published canonical sites within 50 km, rendered with the generator's card markup.

After regenerating or editing public pages, record content changes before committing:

```powershell
npm run sitemap:lastmod
```

After the outlook data release or the published site list changes, refresh the monthly ratings too: `npm run ratings:monthly` (needs the outlook release under `data/dive-experience-outlook/v3/`; the dataset records the outlook `dataVersion` it was built from).

`python tools/seo_build_extras.py update-lastmod --seed-from-git` seeds pages that have no record from their last commit date (or today, if modified and uncommitted).

Detail pages use the shared `/assets/seo.css` stylesheet and do not load Leaflet, MapLibre, or map data. Their typography, surface colors, blue action color, panel width, corner radius and spacing follow the tutorial dialog in `index.html`; the header uses the same DiveAtlas SVG logo and includes a language selector, persistent light/dark toggle, and Google sign-in link. Language preference is shared with the map; available localized summaries and site names use the existing translation datasets. They present the site name and recorded location, exact-site or clearly marked illustrative photo, published site summary, coordinates, recorded depth, difficulty, reviewed setting/access/features (or the source site type when reviewed categories are absent), aliases, and available linked sources. Coordinates open Google Maps at the recorded point. Missing fields are omitted; summaries are included only when published, and no current-condition claims are generated. A small Schema.org `Place` record exposes only the name and coordinates already shown on the page.

## Review the generated catalog

Review page accuracy, source attribution, duplicate handling, generated output size, and search-engine indexing before deployment. The content gate deliberately leaves sparse records out of the SEO index even when they remain visible in the interactive catalog. Region pages require at least three qualifying site pages to avoid near-empty destination pages. Command-line limits support smaller previews without code edits.
