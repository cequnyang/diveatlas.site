# Analytics

DiveAtlas measures traffic in two cookie-free layers.

## Page views: Cloudflare Web Analytics

`diveatlas.site` is proxied by Cloudflare, so page views, referrers, countries, devices and Core Web Vitals come from Cloudflare Web Analytics with no code in the site. Enable it once in the Cloudflare dashboard: **Analytics & Logs → Web Analytics → Add a site → diveatlas.site → Automatic setup**. Cloudflare then injects its beacon at the edge. It sets no cookies and needs no consent banner.

## Product events: `/api/events`

`js/analytics.js` is injected into every page by `tools/prepare_pages.py` (with an inline queue stub, so calls made before it loads are kept). Modules call it with optional chaining, so a page without it still works:

```js
window.DiveAtlasAnalytics?.track('trip_save', { kind: 'first-site' });
```

Events are sent with `navigator.sendBeacon` only on `diveatlas.site` / `www.diveatlas.site`, and never when the browser sends Do Not Track or Global Privacy Control. Both the browser and the Worker accept only these events and properties:

| Event | Fired when | Properties |
| --- | --- | --- |
| `search_no_results` | Dive-site search shows no match (debounced 1.5 s, last query only) | `q` (lower-cased query, ≤60 chars), `kind` (`site` on the map, `page` in the header search on other pages) |
| `site_suggestion_open` | “Suggest a missing dive site” is clicked | `surface` |
| `trip_save` | A dive site is added to a trip | `kind` (`first-site` / `added-site`) |
| `share` | A share destination, copy link or native share is clicked | `platform`, `surface` |
| `map_view` | The visitor picks a map view in Layers | `view` |
| `welcome_finish` | The first-visit guide is finished or dismissed | `action` (`apply` / `close` / `escape`), `step` |
| `trip_reminder` | A trip's reminder is switched on | `kind` (`on`) |
| `site_open` | A dive-site popup or mobile sheet opens on the map (once per site per 30 s, as redraws reopen it) | `kind` (`map` / `search` / `link` / `trip`), `surface` (`popup` / `sheet`) |
| `search_select` | A map search result is chosen | `kind` (`site` / `area`) |
| `trip_open` | The trips panel is opened, or a shared trip link loads | `kind` (`own` / `shared`) |
| `visit` | Once per browser session, on any page | `kind`: days since the previous visit (`new` / `same-day` / `1-6d` / `7-29d` / `30d+`); `surface`: where the session came from (`direct`, `internal`, `search`, `social`, `ai`, `other`; from the referrer's host, which is not stored); `view`: the landing path; `step`: `app` (installed app, standalone) or `browser` |
| `share_visit` | A page is opened from a DiveAtlas share link (once per link per browser session) | `kind`: `site` (`shareSiteId`/`shareTarget` in the URL), `map` (map view with `z` and `layers`), `trip` (`?trip=`), `log` (`/dive-log/#log=`) |
| `content_save` | Something kept for later | `kind`: `dive-log` (`surface` = `first`/`more`), `gpx` (`surface` = `own`/`shared`), `trip-copy` (a shared trip saved as one's own), `app-install` (`appinstalled`) |
| `client_error` | A script error, unhandled promise rejection, or failed script/stylesheet load (at most 3 per page; browser extensions ignored) | `kind` (`js` / `promise` / `resource`), `view` (file name, `external`, `inline`), `action` (error type such as `typeerror`, or `script`/`link`). Never the message or stack |
| `visit_depth` | A map page is hidden | `kind`: dive sites opened on it (`0`, `1`, `2-3`, `4-9`, `10+`) |
| `offline_use` | Back online after pages were opened offline | `kind` (`app` / `browser`); `value`: pages opened offline (counted in `localStorage` as `diveatlas-offline-pages`) |
| `ui_action` | A key action, seen through the control's own trusted event | `kind`: `layer` (`view` = layer, `action` = `on`/`off`, `surface` = `layers`/`welcome`), `month` (`view` = layer, `action` = month; debounced), `filter` (`view` = `country`/`difficulty`/`feature`; debounced), `popup-tab` (`view` = `temperature`, `action` = tab), `species_from_site_page` (a species link in a dive-site page's "Marine life recorded nearby"; `view` = species slug), `scroll` (dive-site pages, `action` = `50`/`90`, once each), `destination_from_search` / `destination_from_welcome` / `destination_from_popup` (a click on a map link to a destination guide), `species_from_popup` (a click on a nearby-species chip in a site popup) |
| `perf` | Once per page, when it is hidden | `kind`: `lcp`, `inp` (slowest interaction), `cls`, `markers` (map: time until dive markers first show); `view`: `mobile`/`desktop`; `action`: bucket. The measurement (ms, CLS × 1000) is sent as `value` and stored as `double2` |

`visit` keeps the date of the last visit (`diveatlas-last-visit`, `YYYY-MM-DD`) in `localStorage` and a once-per-session flag in `sessionStorage`. Neither holds an identifier, and neither is written where events are not sent (other hosts, Do Not Track, Global Privacy Control).

Every event also carries the page type (`map`, `site`, `region`, …) and the interface language.

`workers/auth/src/events.js` validates the event (same-origin `Origin`, ≤2 KB body, allowlisted names and properties) and writes one data point to the `diveatlas_events` Workers Analytics Engine dataset (`EVENTS` binding in `workers/auth/wrangler.jsonc`). It stores the Cloudflare country code but no IP address, user agent, cookie or account ID. Without the binding the endpoint returns 204 and discards events.

Data point layout: `index1` = event; `blob1` = event, `blob2` = page type, `blob3` = country, `blob4…blob11` = `platform, surface, view, action, step, kind, lang, q`; `double1` = 1; `double2` = the `perf` measurement (0 for other events).

### Querying

Use the [Analytics Engine SQL API](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/) with an API token that has *Account Analytics: Read*:

```sql
-- Shares by platform, last 30 days
SELECT blob4 AS platform, SUM(_sample_interval) AS shares
FROM diveatlas_events
WHERE index1 = 'share' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY platform ORDER BY shares DESC;

-- Most-searched missing dive sites
SELECT blob11 AS query, SUM(_sample_interval) AS searches
FROM diveatlas_events
WHERE index1 = 'search_no_results' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY query ORDER BY searches DESC LIMIT 50;

-- First-visit guide completion
SELECT blob7 AS action, blob8 AS step, SUM(_sample_interval) AS visits
FROM diveatlas_events WHERE index1 = 'welcome_finish'
GROUP BY action, step;

-- Core metric: dive sites saved or shared per week
SELECT toStartOfWeek(timestamp) AS week, index1 AS event, SUM(_sample_interval) AS count
FROM diveatlas_events
WHERE index1 IN ('trip_save', 'share') AND timestamp > NOW() - INTERVAL '90' DAY
GROUP BY week, event ORDER BY week;

-- Returning visits: share of sessions whose previous visit was within a week
SELECT blob9 AS since_last_visit, SUM(_sample_interval) AS sessions
FROM diveatlas_events WHERE index1 = 'visit' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY since_last_visit;

-- Share → visit: visits from share links per share click
SELECT index1 AS event, SUM(_sample_interval) AS n
FROM diveatlas_events WHERE index1 IN ('share', 'share_visit') AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY event;

-- Mobile LCP p75
SELECT blob9 AS kind, quantileWeighted(0.75, double2, _sample_interval) AS p75
FROM diveatlas_events WHERE index1 = 'perf' AND blob6 = 'mobile' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY kind;

-- How dive sites get opened
SELECT blob9 AS source, blob5 AS surface, SUM(_sample_interval) AS opens
FROM diveatlas_events WHERE index1 = 'site_open' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY source, surface ORDER BY opens DESC;
```

The admin page `/stats/` shows these headline numbers: visits, returning visits (any gap) and visits back within a week, shares and share → visit rate, trip saves, site opens and the share of searches with no result.

`share_preview` data points are written by the share-preview Worker (`workers/share-preview/worker.js`, `EVENTS` binding) when a link-preview bot gets a share card page: `blob4` = bot family (`whatsapp`, `facebook`, `x`, `telegram`, …), `blob5` = share kind (`site`, `map`, `trip`, `compare`). The count is written after the response is built and never changes it.

Analytics Engine keeps data for three months.

## Adding an event

Add the name (and any new property) to the allowlists in both `js/analytics.js` and `workers/auth/src/events.js`, append new properties to the end of `PROP_ORDER` so existing blob positions do not move, update the table above, then deploy the auth Worker before the site.
