// Dive-site pages show their content, then the rating, then the rest. This runs
// before the other page scripts on both page types: it holds back what can wait
// and loads the dive-site name list when it is needed.
(() => {
  'use strict';
  if (window.DiveAtlasAfterRating) return;
  const main = document.querySelector('main.detail-page');
  const card = document.querySelector('.site-photo-gallery-rating');
  // The live page renders its card later; a generated page has it already.
  const live = !card && main?.getAttribute('aria-busy') === 'true';
  // Only a rating that stops making progress should reach this limit.
  const limitMs = 20000;

  // Resolves once the score is shown or has failed, or as soon as the visitor
  // opens search or scrolls near the recommendations.
  let afterRating;
  window.DiveAtlasAfterRating = () => afterRating ||= new Promise(resolve => {
    if ((!card && !live) || window.DiveAtlasRatingSettled) { resolve(); return; }
    const listeners = new AbortController();
    const options = { signal:listeners.signal, passive:true };
    let timer, rendered;
    const go = () => { clearTimeout(timer); rendered?.disconnect(); listeners.abort(); resolve(); };
    // Counted from the page's content, and again from each sign that the score
    // is still arriving, so that a slow link is not split between the two.
    const arm = () => { clearTimeout(timer); timer = setTimeout(go, limitMs); };
    if (live && main.getAttribute('aria-busy') === 'true') {
      rendered = new MutationObserver(() => {
        if (main.getAttribute('aria-busy') !== 'true') { rendered.disconnect(); arm(); }
      });
      rendered.observe(main, { attributes:true, attributeFilter:['aria-busy'] });
    } else arm();
    window.addEventListener('diveatlas:rating-progress', arm, options);
    const onSearch = event => { if (event.target?.closest?.('#seoSiteSearchSlot')) go(); };
    window.addEventListener('diveatlas:rating-settled', go, options);
    window.addEventListener('diveatlas:detail-error', go, options);
    document.addEventListener('focusin', onSearch, options);
    document.addEventListener('pointerdown', onSearch, options);
    window.addEventListener('scroll', () => {
      const cards = document.querySelector('.site-recommendations');
      const near = cards ? cards.getBoundingClientRect().top <= window.innerHeight + 600
        : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 600;
      if (near) go();
    }, options);
    if (document.activeElement?.closest?.('#seoSiteSearchSlot')) go();
  });

  // One download, however many scripts ask for the names. The catalogue is
  // a megabyte, and English pages show the recorded names without it.
  let names;
  window.DiveAtlasLoadNames = () => names ||= new Promise((resolve, reject) => {
    if (window.DIVE_SITE_NAME_TRANSLATIONS) { resolve(); return; }
    const script = document.createElement('script');
    script.src = '/datasets/dive-site-name-translations.js?v=4';
    script.onload = () => {
      resolve();
      // Views drawn without the names draw again in the current language.
      const language = document.documentElement.lang;
      if (language && language !== 'en') {
        window.dispatchEvent(new CustomEvent('diveatlas:site-names-ready'));
        window.dispatchEvent(new CustomEvent('diveatlas:language-change', { detail:{ language } }));
      }
    };
    script.onerror = () => { names = null; script.remove(); reject(new Error('Dive-site names could not be loaded.')); };
    document.head.append(script);
  });
  const loadNames = () => window.DiveAtlasLoadNames()
    .catch(error => console.warn(error.message));

  if (!card && !live) return;
  let language = document.documentElement.dataset.pageLanguage || '';
  if (!language) {
    try { language = localStorage.getItem('global-coral-map-lang') || 'en'; } catch (_) { language = 'en'; }
  }
  // The live page's script order waits for these names; see dive-site-detail.js.
  window.DiveAtlasPageNames = language === 'en' ? null : loadNames();
  if (language === 'en') void window.DiveAtlasAfterRating().then(loadNames);
  // A language chosen before the names arrive needs them now.
  window.addEventListener('diveatlas:language-change', event => {
    if (event.detail?.language && event.detail.language !== 'en') void loadNames();
  });

  // Recommendation photos held back by the page (tools/site_header_assets.py).
  // Its own timer is only for a page where this script never runs: the gate,
  // which waits while the score is still arriving, decides from here on.
  window.clearTimeout(window.DiveAtlasImageFallback);
  void window.DiveAtlasAfterRating().then(() => window.DiveAtlasReleaseImages?.());
})();
