// Works out a trip month's typical conditions for the first five saved sites,
// for the trip reminder email, with the map's conditions service, which loads
// its scripts only when first used.
(() => {
  'use strict';
  const root = window;
  const LANGS = ['en', 'zh', 'zh-TW', 'ja', 'ko', 'fr', 'de', 'nl', 'it', 'ru', 'pt', 'es', 'sv', 'no', 'id'];
  const MAX_SITES = 5;
  // The map's own conditions service (index.html), loaded on first use.
  const service = () => root.DiveAtlasMapConditionsService
    ? root.DiveAtlasMapConditionsService()
    : Promise.reject(new Error('The map conditions service is not available.'));

  const language = () => {
    const lang = document.documentElement.lang || 'en';
    return LANGS.includes(lang) ? lang : LANGS.includes(lang.split('-')[0]) ? lang.split('-')[0] : 'en';
  };
  const units = () => {
    try {
      return localStorage.getItem('diveatlas-temperature-unit') === 'F' || localStorage.getItem('diveatlas-length-unit') === 'ft' ? 'imperial' : 'metric';
    } catch (_) { return 'metric'; }
  };
  const rounded = (value, digits, min, max) => Number.isFinite(value) && value >= min && value <= max ? Number(value.toFixed(digits)) : null;

  // What the stored summary was worked out from; a change means it is stale.
  const key = trip => JSON.stringify([trip.month, trip.sites.slice(0, MAX_SITES).map(site => site.id)]);

  async function summarize(trip) {
    const conditions = await service();
    const sites = await Promise.all(trip.sites.slice(0, MAX_SITES).map(async site => {
      let metrics = {};
      try { metrics = (await conditions.query({lat: site.lat, lng: site.lng}, trip.month)).metrics || {}; } catch (_) {}
      return {
        name: String(site.name).slice(0, 300),
        temperature: rounded(metrics.temperature?.value, 1, -5, 45),
        visibility: rounded(metrics.clarity?.value, 1, 0, 100),
        current: rounded(metrics.current?.value, 2, 0, 10)
      };
    }));
    return {lang: language(), units: units(), sites, key: key(trip)};
  }

  root.DiveAtlasTripReminder = {key, summarize};
})();
