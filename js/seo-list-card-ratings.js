import('/js/dive-site-reviewed-thumbnails.js').catch(error => console.warn('Reviewed previews unavailable:', error));
(() => {
  'use strict';

  const cards = [...document.querySelectorAll('.site-directory-recommendations .site-recommendations__card[data-rating-lat][data-rating-lng]')];
  if (!cards.length) return;

  for (const image of document.querySelectorAll('.site-directory-recommendations .site-recommendations__image[src]')) {
    image.addEventListener('error', () => {
      const placeholder = document.createElement('span');
      placeholder.className = 'site-recommendations__image site-recommendations__image--placeholder';
      placeholder.setAttribute('aria-hidden', 'true');
      image.replaceWith(placeholder);
    }, { once:true });
  }

  async function loadRatingStore() {
    await import('./dive-experience-outlook-map.js?v=7');
    const outlook = window.DiveAtlasDiveExperienceMap;
    if (!outlook) throw new Error('Dive Experience Outlook module did not initialize.');
    const assets = window.DiveAtlasDataAssets;
    const manifestUrl = assets?.external && typeof assets.url === 'function'
      ? assets.url('data/dive-experience-outlook/v3/manifest.json')
      : new URL('/data/dive-experience-outlook/v3/manifest.json', location.origin).href;
    return outlook.createDataStore({
      baseUrl:new URL('./', manifestUrl).href,
      landMaskUrl:new URL('/datasets/dive-experience-land-mask-v1.bin.gz', location.origin).href,
    });
  }

  async function renderRatings(store) {
    const month = new Date().getMonth() + 1;
    try {
      if (!store) throw new Error('Rating store unavailable.');
      for (let start = 0; start < cards.length; start += 8) {
        const batch = cards.slice(start, start + 8);
        await Promise.all(batch.map(async card => {
          const rating = card.querySelector('.site-recommendations__rating');
          const lat = Number(card.dataset.ratingLat);
          const lng = Number(card.dataset.ratingLng);
          if (!rating || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
          try {
            const result = await store.sample({ lat, lng }, month);
            rating.textContent = result?.score == null ? 'Rating unavailable' : `${Math.round(result.score)}/100`;
          } catch (_) {
            rating.textContent = 'Rating unavailable';
          }
        }));
        if (start + batch.length < cards.length) await new Promise(resolve => window.setTimeout(resolve, 0));
      }
    } catch (_) {
      for (const card of cards) {
        const rating = card.querySelector('.site-recommendations__rating');
        if (rating) rating.textContent = 'Rating unavailable';
      }
    }
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  // Destination landing pages: the shortlist sites' DiveAtlas Rating for
  // every month, so visitors can see when the area rates best.
  async function renderDestinationMonths(store) {
    const main = document.querySelector('.destination-overview');
    const panel = main?.querySelector('#destination-seasons .destination-season-panel');
    if (!panel) return;
    const points = cards.map(card => ({lat:Number(card.dataset.ratingLat), lng:Number(card.dataset.ratingLng)}))
      .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lng));
    if (!points.length) return;
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/assets/destination-rating-months.css?v=1';
    document.head.append(stylesheet);
    await loadScript('/js/destination-rating-months.js?v=1');
    const months = window.DiveAtlasDestinationRatingMonths;
    const scoresBySite = await Promise.all(points.map(point => Promise.all(
      Array.from({length:12}, (_, index) => Promise.resolve()
        .then(() => store.sample(point, index + 1))
        .then(result => Number.isFinite(result?.score) ? result.score : null, () => null)),
    )));
    const medians = months.monthlyMedians(scoresBySite);
    const fallback = {
      ratingTitle:'DiveAtlas Rating by month', ratingBest:'Best months: {months}', ratingFlat:'Rated about the same all year',
      ratingNow:'this month',
      ratingNote:'Median DiveAtlas Rating of the {count} sites below for each month: a model estimate, not live conditions. Confirm with a local guide.',
    };
    const draw = () => {
      const i18n = window.DiveAtlasDestinationI18n;
      const t = key => {
        const value = i18n?.t(key);
        return value && value !== key ? value : fallback[key];
      };
      const lang = document.documentElement.lang;
      months.render({
        panel, medians, siteCount:points.length, t,
        locale:i18n?.languages?.includes(lang) ? lang : 'en',
        currentMonth:new Date().getMonth(),
      });
    };
    draw();
    window.addEventListener('diveatlas:destination-language-ready', draw);
  }

  async function start() {
    let store = null;
    try {
      store = await loadRatingStore();
    } catch (_) {
      // renderRatings reports the failure on every card.
    }
    await renderRatings(store);
    if (store) await renderDestinationMonths(store).catch(error => console.warn('Destination monthly ratings unavailable:', error));
  }

  void start();
})();
