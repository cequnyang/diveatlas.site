# Saved dive sites on the map

Save dive sites into a named trip and return to the same map context later. The list opens over the existing map as a desktop side panel or mobile bottom sheet; closing it does not change the map position or layer selection.

## Try it locally

Open the local map, select a dive site and choose **Save to trip**. Create a trip or toggle an existing trip to add/remove the current site. Creating a trip adds it selected to the list, and the chooser stays open until explicitly dismissed. Both trip lists show the newest created trips first. Trip names must be unique, ignoring case and repeated spaces. Tab in an empty name field accepts the generated location/month example; an unchanged generated name also sets the trip month. The confirmation offers **View saved sites**. **My trips** in the header reopens the list; on phones this uses a bookmark icon with the same accessible name. Select a saved site to locate it, close the list with **×** on desktop, drag the handle down on mobile, or press Escape to keep browsing. The trip menu reuses search-result rows and its mobile bottom handle; swipe that handle up to close only the selector. Deleting a trip asks for confirmation inline beside its delete control.

Travel month and Continue planning are intentionally hidden, with their controls, handlers and saved data retained. Travel month belongs to the trip's plan. It does not assert current conditions or automatically change the map's historical environmental month. The saved context separately restores the selected environmental view/month and map overlays using the existing share-state codec. The codec stores integer zoom and quantized coordinates, so restored positions have its existing precision limits.

Trips are saved in `localStorage` under `diveatlas-saved-trips-v1`. Without an account they stay in this browser and origin; another port or browser has a separate list, and clearing browser data removes them. When storage is unavailable, the interface says changes last only for the open page. No account is required.

## Account sync

Signed-in users' trips also sync to the auth Worker (`POST /api/trips/sync`, D1 table `user_trips`). The first sync in a browser uploads every local trip, so trips made before signing in join the account. After that, `persist()` compares each trip with its last known content and queues only changed trips (`dirty`) and deleted ones (`tombstones`); a debounced sync sends them, and returning to the tab pulls edits from other devices. Each trip carries `updatedAt` and the newer version wins per trip; deletions stay on the server as tombstones so an older device cannot bring a trip back. A browser last synced with a different account (`owner`) takes the new account's trips instead of uploading the previous account's. Sync failures keep the queue for the next attempt.

## Share links

**Share trip** in the trip panel creates a read-only link `/?trip=<id>` (`POST /api/shared-trips`, D1 table `shared_trips`). Signed-out visitors can create snapshot links only and are told that signing in allows live links; the server returns a delete token kept in this browser so the creator can revoke the link. Signed-in users choose a snapshot (default) or a live link that reads their current synced trip, and can list and revoke their links from any device. Snapshot links contain only each site's id, name, coordinates and location, at most 100 sites. Anonymous creation is limited to 20 links per IP per day (the IP is stored only as a salted daily hash), and anonymous links unopened for a year are removed.

Opening a share link shows the trip read-only in the trip panel, with sites that can be located on the map and **Save a copy to my trips**, which adds a renamed copy if the name is taken. Missing, revoked and deleted trips show an explanation. New links have the form `https://share.diveatlas.site/trip/<id>/` (the auth Worker's `TRIP_SHARE_ORIGIN`). The share-preview Worker sends people straight to `/?trip=<id>` and gives social crawlers the trip name, its first sites and a preview card. `js/trip-card.js` draws the 1200×630 card in the creator's browser right after the link is created: the trip area on the site's Positron basemap (offscreen MapLibre, plain sea background if the basemap cannot load), numbered pins, and the trip name, month, site count and first five sites in the creator's language. It uploads the JPEG to `POST /trip-preview-upload/<id>`; if drawing or uploading fails, `GET /trip-preview-upload/<id>?render=1` makes the Worker draw the same card from the same script in Browser Run. A card can be stored once, only within 15 minutes of the link's creation, and is removed when a crawler finds the link revoked or the trip deleted. Live links keep the card drawn at creation; their title and description follow the current trip. Links created before this change keep the `/?trip=<id>` form and the site's generic preview.

## Implementation and boundaries

`js/saved-trips.js` owns versioned local storage, trip selection, duplicate prevention, saving feedback and panel/dialog interaction. `assets/saved-trips.css` inherits the site's font, palette and existing header/share button classes. The map passes a small adapter from `index.html` for stable site identity, real search navigation and map-state capture/restoration. Existing map layout, search, environmental controls, authentication and other pages remain owned by their existing components. This iteration adds saving to map site cards; standalone detail pages are outside this change.

Site IDs and stored coordinates allow offline fallback location when the current catalog cannot load. Saved names are snapshots of the catalog at save time. Returning to old historical layers does not make their source data current. Free browsing with the list closed does not overwrite its resume context. Context updates while the list is open and when saving or opening a saved site.

## Verification

Run `npx playwright test saved-trips`. The focused desktop and mobile tests cover first save, named trips, reload persistence, travel month, empty lists, removal, resume position, unchanged map position on close, and unavailable browser storage. The filter runs `saved-trips.spec.js` on the desktop and mobile projects and `saved-trips-mobile.spec.js` on the mobile ones, using the standard test server.

AI assistance contributed to this implementation and its checks. The trip API lives in the auth Worker under `workers/`, which is deployed separately from this site. `tests/e2e/trip-sharing.spec.js` covers sync, sharing and the shared view against a mocked API.

The local preview used for this change is `node tools/serve_test_site.js --port=9876`. The generated-name month comes from the active monthly layer; with no monthly layer it falls back to the current local month. Saved-site rows include available depth formatted using the current unit setting.


Trip surfaces share explicit open notifications with the map's existing overlays. On mobile, opening My trips suspends welcome without changing its suppression preference, dismisses search (including pending results/navigation), closes menus, and collapses Layers without persisting that layout choice. On desktop, opening My trips leaves existing windows open. Add to trip prepares the surrounding overlays while preserving its source site. A newly opened map detail, search, welcome, menu, or modal dismisses My trips without taking focus from the new task. The trip selector and inline delete confirmation stay attached to their parent. Opening a dive-site detail dismisses My trips; opening My trips dismisses an existing detail only on mobile. Add to trip is a child modal of the source site: it preserves that sheet beneath the backdrop and returns focus without reopening or resetting it. Late map-detail responses cannot replace the source sheet or interrupt the modal form.

The save chooser has one footer action: Save for existing trip selections, or Create & save while the new-trip form is open (including the first trip). Create & save creates and selects the new trip, saves the site, and dismisses the chooser. Invalid or duplicate names keep the form open. The shared footer submits the name form through its native form association, preserving required-field validation and keyboard submission.

Mobile My trips reuses the map sheets’ bottom-up entrance, with the same 280ms easing. Each sheet settles at its own layout position; reduced motion skips the entrance, and closing cancels any pending reveal frame.

Selection feedback appears in the save dialog’s live status area while that modal is open. After dismissal, the ordinary map toast can offer View saved sites; no body-level feedback is left behind its backdrop.


Trip interface copy is in `js/saved-trips-i18n.js`, covering all 14 map languages and Traditional Chinese. It follows the document language, including live updates of open panels, selector confirmations, form drafts, validation, feedback, drag hints and accessibility labels. Saved trip names remain user data. Generated name templates and month names follow the active language; accepting the generated name still initializes the travel month. Counts use Intl plural and number formatting, including Russian few/many forms.
