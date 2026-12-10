# Offline support and installing the site

DiveAtlas can be added to a phone's home screen, and pages people have opened keep working without a connection (on a boat, on an island).

## Pieces

- `manifest.json`, linked from the map page: name, colours and icons (`assets/app-icon-192.png`, `assets/app-icon-512.png`, and `assets/app-icon-maskable-512.png` with the mark inside the launcher safe zone, rendered from `assets/favicon-brand.svg`).
- `sw.js`, registered by `js/site-header.js` and `js/seo-page-controls.js`, so every page type registers it. Its scope is the whole site.
- `offline.html`, shown for a page that was never saved. It lists what this device holds: saved trips, the dive log, and links to saved pages.

## What is saved, and when it is used

| Request | Strategy | Cache (limit) |
| --- | --- | --- |
| Pages (navigations) | Network first; the saved copy if offline or slower than 6 s | `diveatlas-pages-v1` (60) |
| Site files (scripts, styles, data, images on diveatlas.site) | Network first; the saved copy if offline | `diveatlas-files-v1` (300) |
| Release data on `assets.diveatlas.site/releases/` (not map tiles) | Saved copy first: these URLs never change | `diveatlas-data-v1` (300) |
| Site photos on `assets.diveatlas.site/site-photos/` | Saved copy first (content-addressed) | `diveatlas-photos-v1` (40) |
| unpkg, jsDelivr, Google Fonts files | Saved copy first (versioned); font CSS network first | `diveatlas-files-v1` |
| `/api/*`, POST requests, map tiles, other hosts | Not handled: straight to the network | none |

Online, pages and site files always come from the network, so a deploy shows up straight away. Responses a page cannot read (no CORS) count as several MB each against the browser's storage quota, which is why the photo cache is small. A full quota only means a copy is not kept.

The map page itself needs its basemap tiles and much of its data from the network, so offline it shows what it has saved; the dive log, trips (on `offline.html`) and opened dive-site pages are the dependable offline views.

## Changing or switching it off

- To drop every saved copy, bump `VERSION` in `sw.js`; the new worker deletes the old caches when it activates.
- To switch offline support off, deploy a `sw.js` that unregisters itself (`self.registration.unregister()` in `activate`), and remove the registration from the two scripts.

## Tests

Playwright blocks service workers by default (`serviceWorkers: 'block'` in `playwright.config.js`), because requests a service worker makes bypass a test's `page.route` mocks. `tests/e2e/offline.spec.js` allows it and covers the manifest, offline reloads of a saved page, `offline.html`, and that API calls are never cached.
