// Loads the map's text for its starting language before js/map-app.js and the
// trip scripts run (the file also holds their copy), so the map opens in that language. It picks the language as the map does: a
// share preview's language (hl) parameter, else the saved choice. English is
// in js/map-app.js; other languages load when chosen (setLanguage there). It
// also gives the URL of each language's dive-site names (datasets/dive-site-names/).
(() => {
  const PACKS = ['zh', 'ja', 'fr', 'de', 'nl', 'it', 'ru', 'pt', 'sv', 'no', 'es', 'ko', 'id'];
  // Content versions, filled in by tools/prepare_pages.py for the Pages build.
  const VERSIONS = {};
  const NAME_VERSIONS = {};
  const versioned = (file, version) => `${file}${version ? `?v=${version}` : ''}`;
  const packUrl = lang => versioned(`js/i18n/map-app/${lang}.js`, VERSIONS[lang]);
  const namesUrl = lang => versioned(`datasets/dive-site-names/${lang}.js`, NAME_VERSIONS[lang]);
  window.DiveAtlasMapLanguage = { packUrl, namesUrl };
  let choice = null;
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('ogPreview') === '1') choice = params.has('language') ? params.get('language') : params.get('hl');
    choice ||= localStorage.getItem('global-coral-map-lang');
  } catch (_) {}
  const lang = String(choice || '').trim().toLowerCase().split(/[-_]/)[0];
  // A parser-inserted script runs before the map app below it.
  if (PACKS.includes(lang)) document.write(`<script src="${packUrl(lang)}"><\/script>`);
})();
