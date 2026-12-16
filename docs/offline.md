# Offline support and installing the site

DiveAtlas can be added to a phone's home screen, and pages people have opened keep working without a connection (on a boat, on an island).

## Pieces

- `manifest.json`, linked from the map page: name, colours and icons (`assets/app-icon-192.png`, `assets/app-icon-512.png`, and `assets/app-icon-maskable-512.png` with the mark inside the launcher safe zone, rendered from `assets/favicon-brand.svg`).
- `sw.js`, registered by `js/offline-support.js`. `js/site-header.js` and `js/seo-page-controls.js` load that helper after the page's `load` event, so every page type gets it and startup does no extra work. Its scope is the whole site.
- `js/offline-support.js` also covers a first visit: that page and its files load before `sw.js` is in control, so once the worker is ready the helper sends it the page address and the page's resource URLs (`performance` resource entries; the two loaders raise the timing buffer to 1500), and the worker saves the ones its rules would save. A single visit to the map is enough for it to open offline.
- While the device is offline, the helper shows a dismissible notice (in the map's 15 languages) that saved trips, the dive log and opened pages work, and that sign-in, live conditions, photo uploads and suggestions need a connection. `/api/` links (sign-in) show the notice instead of the browser's error page. `html.is-offline` is set meanwhile.
- `offline.html`, shown for a page that was never saved. It lists what this device holds: saved trips, the dive log, and links to saved pages.

## What is saved, and when it is used

| Request | Strategy | Cache (limit) |
| --- | --- | --- |
| Pages (navigations) | Network first; the saved copy if offline or slower than 6 s | `diveatlas-pages-v1` (80) |
| Site files (scripts, styles, data, images on diveatlas.site) | Network first; the saved copy if offline | `diveatlas-files-v1` (500) |
| Release data on `assets.diveatlas.site/releases/` (not map tiles) | Saved copy first: these URLs never change | `diveatlas-data-v1` (300) |
| Site photos on `assets.diveatlas.site/site-photos/` | Saved copy first (content-addressed) | `diveatlas-photos-v1` (40) |
| unpkg, jsDelivr, Google Fonts files | Saved copy first (versioned); font CSS network first | `diveatlas-files-v1` |
| `/api/*`, POST requests, map tiles, `share.diveatlas.site`, other hosts | Not handled: straight to the network | none |

Online, pages and site files always come from the network, so a deploy shows up straight away. Responses a page cannot read (no CORS) count as several MB each against the browser's storage quota, which is why the photo cache is small. A full quota only means a copy is not kept.

Offline, the map opens with its dive-site markers, search over the saved catalog, and **My trips** (trips live in `localStorage`; selecting a saved site uses its stored coordinates). The basemap stays blank, because map tiles are not saved, and environmental layers need the network. The dive log, trips (also on `offline.html`) and opened dive-site pages are the dependable offline views.

Share links (`share.diveatlas.site`) are on another host, outside the worker's scope, and the worker never answers for that host, so share previews and their cards are unaffected.

## Changing or switching it off

- To drop every saved copy, bump `VERSION` in `sw.js`; the new worker deletes the old caches when it activates.
- To switch offline support off, deploy a `sw.js` that unregisters itself (`self.registration.unregister()` in `activate`), and remove the registration from the two scripts.

## Tests

Playwright blocks service workers by default (`serviceWorkers: 'block'` in `playwright.config.js`), because requests a service worker makes bypass a test's `page.route` mocks. `tests/e2e/offline.spec.js` allows it and covers the manifest, offline reloads of a saved page, a single visit to the map and to a dive-site page opening offline (with saved trips and the offline notice), `offline.html`, and that API calls and the share host are never cached. `tests/unit/service-worker.test.js` checks which requests `sw.js` handles.
