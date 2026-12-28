(() => {
  'use strict';

  const assets = window.DiveAtlasDataAssets;
  const directory = assets?.external ? 'data/dive-site-details/v9' : 'data/dive-site-details/v2';
  const urlFor = value => assets?.external ? assets.url(value) : `/${value}`;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  async function loadCatalog() {
    const response = await fetch(urlFor(`${directory}/recommendations.json`), { signal:AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Recommendation catalog HTTP ${response.status}`);
    const payload = await response.json();
    let sites;

    if (payload?.schema === 'dive-site-recommendations-v1' && Array.isArray(payload.sites)) {
      sites = payload.sites;
    } else if (payload?.schema === 'dive-site-recommendation-manifest-v1'
      && Number.isSafeInteger(payload.site_count) && payload.site_count >= 0
      && Array.isArray(payload.shards)) {
      const names = new Set();
      const count = payload.shards.reduce((sum, shard) => {
        if (!shard || !/^recommendations-\d{4}\.json$/.test(shard.file)
          || names.has(shard.file) || !Number.isSafeInteger(shard.site_count) || shard.site_count < 1) {
          throw new Error('Invalid dive-site recommendation shard manifest');
        }
        names.add(shard.file);
        return sum + shard.site_count;
      }, 0);
      if (count !== payload.site_count) throw new Error('Recommendation shard counts do not match the manifest');
      // Somebody is waiting for these: on a slow link all of them take over 15 s.
      const shards = await Promise.all(payload.shards.map(async shard => {
        const shardResponse = await fetch(urlFor(`${directory}/${shard.file}`),
          { signal:AbortSignal.timeout(120000) });
        if (!shardResponse.ok) throw new Error(`Recommendation shard HTTP ${shardResponse.status}`);
        const data = await shardResponse.json();
        if (data?.schema !== 'dive-site-recommendations-v1'
          || !Array.isArray(data.sites) || data.sites.length !== shard.site_count) {
          throw new Error(`Invalid dive-site recommendation shard: ${shard.file}`);
        }
        return data.sites;
      }));
      sites = shards.flat();
      if (sites.length !== payload.site_count) throw new Error('Recommendation shard contents do not match the manifest');
    } else {
      throw new Error('Invalid dive-site recommendation catalog');
    }

    return sites.filter(site => site && uuid.test(site.site_id)
      && typeof site.name === 'string' && Number.isFinite(site.lat) && Number.isFinite(site.lon));
  }

  // One download, when search is first used (js/seo-site-search.js says when).
  // A failed one is forgotten, so that the next use asks again.
  let catalog;
  const load = () => catalog ||= (() => {
    window.DIVE_ATLAS_SEO_SEARCH_STATUS = 'loading';
    window.dispatchEvent(new CustomEvent('diveatlas:seo-search-catalog-loading'));
    // On a dive-site page the rating comes first (js/dive-site-rating-first.js).
    return (window.DiveAtlasAfterRating?.() || Promise.resolve()).then(loadCatalog).then(sites => {
      window.DIVE_ATLAS_SEO_SEARCH_STATUS = 'ready';
      window.DIVE_ATLAS_SEO_SEARCH_CATALOG = sites;
      window.dispatchEvent(new CustomEvent('diveatlas:seo-search-catalog-ready', { detail:{ sites } }));
    }).catch(error => {
      catalog = null;
      window.DIVE_ATLAS_SEO_SEARCH_STATUS = 'error';
      window.dispatchEvent(new CustomEvent('diveatlas:seo-search-catalog-error'));
      console.error('Dive-site search catalog could not be loaded.', error);
    });
  })();
  window.addEventListener('diveatlas:search-used', load);
  if (window.DIVE_ATLAS_SEARCH_USED) load();
})();
