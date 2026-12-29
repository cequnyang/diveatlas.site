// The headers every request to the data host (R2, behind the CDN) from the build or CI must carry.
//
// From a GitHub runner the host answers a request that has no User-Agent of its own with HTTP 403
// (Node's fetch and curl send none of the kind; the same request with a User-Agent is answered 200),
// so scripts here say who they are, and as the site, the way tools/verify_r2_data_release.py does.
'use strict';

const R2_REQUEST_HEADERS = Object.freeze({
  'User-Agent': 'DiveAtlas-release-check/1',
  Origin: 'https://diveatlas.site'
});

module.exports = { R2_REQUEST_HEADERS };
