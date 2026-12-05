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
| `search_no_results` | Map dive-site search shows no match (debounced 1.5 s, last query only) | `q` (lower-cased query, ≤60 chars), `kind` |
| `site_suggestion_open` | “Suggest a missing dive site” is clicked | `surface` |
| `trip_save` | A dive site is added to a trip | `kind` (`first-site` / `added-site`) |
| `share` | A share destination, copy link or native share is clicked | `platform`, `surface` |
| `map_view` | The visitor picks a map view in Layers | `view` |
| `welcome_finish` | The first-visit guide is finished or dismissed | `action` (`apply` / `close` / `escape`), `step` |

Every event also carries the page type (`map`, `site`, `region`, …) and the interface language.

`workers/auth/src/events.js` validates the event (same-origin `Origin`, ≤2 KB body, allowlisted names and properties) and writes one data point to the `diveatlas_events` Workers Analytics Engine dataset (`EVENTS` binding in `workers/auth/wrangler.jsonc`). It stores the Cloudflare country code but no IP address, user agent, cookie or account ID. Without the binding the endpoint returns 204 and discards events.

Data point layout: `index1` = event; `blob1` = event, `blob2` = page type, `blob3` = country, `blob4…blob11` = `platform, surface, view, action, step, kind, lang, q`; `double1` = 1.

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
```

Analytics Engine keeps data for three months.

## Adding an event

Add the name (and any new property) to the allowlists in both `js/analytics.js` and `workers/auth/src/events.js`, append new properties to the end of `PROP_ORDER` so existing blob positions do not move, update the table above, then deploy the auth Worker before the site.
