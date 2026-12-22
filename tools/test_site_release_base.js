'use strict';

// Which missing local files the test server may take from the live R2 release,
// and how it finds that release. Kept apart from serve_test_site.js so tests can
// load it without starting a server.

// Per-site detail records and their recommendation shards: ignored build output
// that a fresh worktree does not have. These are the only paths that fall back
// to the live release when the checkout has no release base of its own.
const DETAIL_RECORD_PATH = /^data\/dive-site-details\/(?:v1\/[0-9a-f-]{36}\.json|v2\/recommendations(?:-\d{4})?\.json)$/i;

const DEPLOYED_SITE_CONFIG_URL = 'https://diveatlas.site/js/data-assets-config.js';

// Same line tools/r2_source_data.py reads from the deployed site config.
function releaseBaseFromConfig(configText) {
  const configured = String(configText).match(/^window\.DIVEATLAS_DATA_ASSET_BASE_URL = "([^"\r\n]+)";$/m)?.[1];
  if (!configured) return null;
  const base = new URL(configured);
  return base.protocol === 'https:' && !base.username && !base.password && !base.search && !base.hash
    && base.pathname.endsWith('/') ? base : null;
}

module.exports = { DETAIL_RECORD_PATH, DEPLOYED_SITE_CONFIG_URL, releaseBaseFromConfig };
