import('/js/dive-site-reviewed-thumbnails.js').catch(error => console.warn('Reviewed previews unavailable:', error));
(() => {
  'use strict';

  const PAGE_SIZE = 30;
  // Sites in one later-page file; tools/area_data.py has the same two numbers.
  const CHUNK_SIZE = 300;
  // Cards in the first screen load at once. tools/region_thumbs.py, which writes
  // the landing page's cards, has the same two numbers.
  const EAGER_CARDS = 14;
  const THUMB_SIZE = [216, 162];
  const AREA_PHOTO_R2_PREFIX = '/preview/';
  const LOCAL_AREA_PHOTO_R2_BASE_URL = 'https://assets.diveatlas.site/preview/';
  const title = document.getElementById('regionPageTitle');
  const breadcrumbs = document.getElementById('regionPageBreadcrumbs');
  const status = document.getElementById('regionPageStatus');
  const areaHero = document.getElementById('regionAreaPhoto');
  const areaHeroImage = document.getElementById('regionAreaPhotoImage');
  const areaHeroAttribution = document.getElementById('regionAreaPhotoAttribution');
  const areaHeroDescription = document.getElementById('regionAreaDescription');
  const areaHeroMapLink = document.getElementById('regionAreaMapLink');
  const areaBrowser = document.getElementById('regionAreaBrowser');
  const destinationDirectory = document.getElementById('destinationDirectory');
  const isRegionIndexPage = document.body.classList.contains('region-index-page');
  const areaSection = document.getElementById('regionAreaSection');
  const areaList = document.getElementById('regionAreaList');
  let areaPagination = null;
  const siteSection = document.getElementById('regionSiteSection');
  const siteHeading = document.getElementById('regionSiteHeading');
  const siteCount = document.getElementById('regionSiteCount');
  const siteList = document.getElementById('regionSiteList');
  let pagination = null;
  // Each data file is asked for once; a failed one can be asked for again.
  const dataFiles = new Map();
  const recommendationSitesById = new Map();
  let currentArea = null;
  let shownSites = null;
  let siteGeneration = 0;
  let pageGeneration = 0;
  let areaRatingStorePromise = null;
  let ratingRenderGeneration = 0;

  function setRecommendationSites(sites) {
    recommendationSitesById.clear();
    for (const site of sites) {
      if (site && typeof site.site_id === 'string') recommendationSitesById.set(site.site_id, site);
    }
    if (shownSites) drawSites(shownSites.page, shownSites.sites);
  }

  window.addEventListener('diveatlas:seo-search-catalog-ready', event => {
    if (Array.isArray(event.detail?.sites)) setRecommendationSites(event.detail.sites);
  });
  if (Array.isArray(window.DIVE_ATLAS_SEO_SEARCH_CATALOG)) {
    setRecommendationSites(window.DIVE_ATLAS_SEO_SEARCH_CATALOG);
  }

  if (new URLSearchParams(location.search).has('area')) {
    document.documentElement.classList.add('region-area-detail-page');
    if (areaBrowser) areaBrowser.open = true;
    if (destinationDirectory) destinationDirectory.hidden = true;
  } else if (isRegionIndexPage && areaBrowser) {
    areaBrowser.open = true;
  }

  function safeHttpsUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  function browseUrl(key) {
    return `/regions/?area=${encodeURIComponent(key)}`;
  }

  function safeRecommendationPhoto(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, location.origin);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  function createRegionSiteCard(site) {
    const recommendation = recommendationSitesById.get(site.site_id) || {};
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'site-recommendations__card';
    link.dataset.recommendationCard = '';
    link.dataset.ratingLat = String(site.lat);
    link.dataset.ratingLng = String(site.lon);
    link.href = `/dive-site.html?id=${encodeURIComponent(site.site_id)}`;

    const photoUrl = safeRecommendationPhoto(recommendation.photo);
    if (photoUrl) {
      const image = document.createElement('img');
      image.className = 'site-recommendations__image';
      image.src = photoUrl;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      if (recommendation.photo_credit) image.title = recommendation.photo_credit;
      image.addEventListener('error', () => image.classList.add('site-recommendations__image--placeholder'), { once: true });
      link.append(image);
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'site-recommendations__image site-recommendations__image--placeholder';
      placeholder.setAttribute('aria-hidden', 'true');
      link.append(placeholder);
    }

    const body = document.createElement('span');
    body.className = 'site-recommendations__card-body';
    const name = document.createElement('span');
    name.className = 'site-recommendations__name';
    name.textContent = site.name;
    name.title = site.name;

    const meta = document.createElement('span');
    meta.className = 'site-recommendations__meta';
    const locationLabel = document.createElement('span');
    locationLabel.className = 'site-recommendations__location';
    locationLabel.textContent = recommendation.region || recommendation.country || site.region || site.country || '';
    const rating = document.createElement('span');
    rating.className = 'site-recommendations__rating';
    rating.setAttribute('aria-label', 'DiveAtlas rating');
    rating.textContent = 'Rating loading';
    meta.append(locationLabel, rating);

    const features = document.createElement('span');
    features.className = 'site-recommendations__features';
    features.setAttribute('aria-label', 'Recorded features');
    const featureValues = Array.isArray(recommendation.features)
      ? recommendation.features.filter(feature => typeof feature === 'string' && feature).slice(0, 2)
      : [];
    for (const feature of featureValues) {
      const badge = document.createElement('span');
      badge.className = 'site-recommendations__feature';
      badge.textContent = String(feature).replaceAll('_', ' ');
      features.append(badge);
    }
    if (!features.childElementCount) {
      const unavailable = document.createElement('span');
      unavailable.className = 'site-recommendations__feature site-recommendations__feature--empty';
      unavailable.textContent = 'Features unavailable';
      features.append(unavailable);
    }

    body.append(name, meta, features);
    link.append(body);
    item.append(link);
    return item;
  }

  function loadAreaRatingStore() {
    if (!areaRatingStorePromise) {
      areaRatingStorePromise = (async () => {
        await import('./dive-experience-outlook-map.js?v=7');
        const outlook = window.DiveAtlasDiveExperienceMap;
        if (!outlook) throw new Error('Dive Experience Outlook module did not initialize.');
        const assets = window.DiveAtlasDataAssets;
        const manifestUrl = assets?.external && typeof assets.url === 'function'
          ? assets.url('data/dive-experience-outlook/v3/manifest.json')
          : new URL('/data/dive-experience-outlook/v3/manifest.json', location.origin).href;
        return outlook.createDataStore({
          baseUrl: new URL('./', manifestUrl).href,
          landMaskUrl: new URL('/datasets/dive-experience-land-mask-v1.bin.gz', location.origin).href,
        });
      })();
      areaRatingStorePromise.catch(() => { areaRatingStorePromise = null; });
    }
    return areaRatingStorePromise;
  }

  function refreshRegionSiteRatings(cards) {
    const generation = ++ratingRenderGeneration;
    if (!cards.length) return;
    loadAreaRatingStore().then(async store => {
      // Use the same current-month environmental sample as detail-page recommendation cards.
      const month = new Date().getMonth() + 1;
      for (const [index, card] of cards.entries()) {
        if (generation !== ratingRenderGeneration) return;
        const rating = card.querySelector('.site-recommendations__rating');
        const lat = Number(card.dataset.ratingLat);
        const lng = Number(card.dataset.ratingLng);
        if (!rating || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        try {
          const result = await store.sample({ lat, lng }, month);
          rating.textContent = result?.score == null ? 'Rating unavailable' : `${Math.round(result.score)}/100`;
        } catch (_) {
          rating.textContent = 'Rating unavailable';
        }
        if ((index + 1) % 8 === 0) await new Promise(resolve => window.setTimeout(resolve, 0));
      }
    }).catch(() => {
      if (generation !== ratingRenderGeneration) return;
      for (const card of cards) {
        const rating = card.querySelector('.site-recommendations__rating');
        if (rating) rating.textContent = 'Rating unavailable';
      }
    });
  }

  function diveSiteCount(count) {
    return `${count.toLocaleString()} dive site${count === 1 ? '' : 's'}`;
  }

  function indexedSiteCount(count) {
    return `${count.toLocaleString()} indexed dive site${count === 1 ? '' : 's'}`;
  }

  function appendPhotoAttributionPart(container, className, value, href = '') {
    if (!value) return;
    if (container.childNodes.length > 0) {
      const separator = document.createElement('span');
      separator.className = 'destination-photo__separator';
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = ' · ';
      container.append(separator);
    }
    const part = document.createElement(href ? 'a' : 'span');
    part.className = className;
    part.textContent = value;
    if (href) {
      part.href = href;
      part.target = '_blank';
      part.rel = className === 'destination-photo__terms'
        ? 'license noopener noreferrer'
        : 'noopener noreferrer';
    }
    container.append(part);
  }

  function renderPhotoAttribution(photo) {
    // Credits go in the shared attribution pill (js/attribution.js) when the
    // page has it, like every other photo and map credit on the site.
    const credits = window.DiveAtlasAttribution?.inner(areaHeroAttribution) || areaHeroAttribution;
    credits.replaceChildren();
    if (!photo) {
      areaHeroAttribution.hidden = true;
      return;
    }
    const sourcePage = safeHttpsUrl(photo?.sourcePage);
    appendPhotoAttributionPart(
      credits,
      'destination-photo__title',
      typeof photo?.photoTitle === 'string' ? photo.photoTitle : 'Photo source',
      sourcePage,
    );
    appendPhotoAttributionPart(
      credits,
      'destination-photo__credit',
      typeof photo?.credit === 'string' ? photo.credit : '',
    );
    appendPhotoAttributionPart(credits, 'destination-photo__change', 'WebP conversion');
    appendPhotoAttributionPart(
      credits,
      'destination-photo__terms',
      typeof photo?.license === 'string' ? photo.license : '',
      safeHttpsUrl(photo?.licenseUrl),
    );
    areaHeroAttribution.hidden = credits.childNodes.length === 0;
  }

  function coordinateRange(bounds) {
    if (!bounds) return '';
    const [minLatitude, maxLatitude, minLongitude, maxLongitude] = bounds;
    return `${minLatitude.toFixed(5)} to ${maxLatitude.toFixed(5)} latitude; `
      + `${minLongitude.toFixed(5)} to ${maxLongitude.toFixed(5)} longitude`;
  }

  function areaPhotoR2BaseUrl() {
    const assets = window.DiveAtlasDataAssets;
    if (!assets?.external || typeof assets.baseUrl !== 'string') {
      // A plain local server has no injected production data base, but area previews are still published in R2.
      return new URL(LOCAL_AREA_PHOTO_R2_BASE_URL);
    }

    // Area photos are published under the same R2 origin as data releases, in their own preview prefix.
    const base = new URL(assets.baseUrl);
    if (base.protocol !== 'https:') throw new Error('Area photo assets must use HTTPS.');
    return new URL(AREA_PHOTO_R2_PREFIX, base);
  }

  function areaPhotoUrl(r2Key) {
    if (typeof r2Key !== 'string' || !/^objects\/[a-f0-9]{64}\.webp$/.test(r2Key)) return '';
    const r2BaseUrl = areaPhotoR2BaseUrl();
    const url = new URL(r2Key, r2BaseUrl);
    return url.origin === r2BaseUrl.origin ? url.href : '';
  }

  function useAreaLogoFallback(image, frame, areaLabel) {
    image.onerror = null;
    frame.classList.add('region-area-card__frame--fallback');
    image.classList.add('region-area-card__image--fallback');
    image.alt = `DiveAtlas logo; no representative photo is available for ${areaLabel}`;
    image.src = '/assets/diveatlas-logo.svg?v=3';
    if (frame instanceof HTMLAnchorElement) {
      frame.setAttribute('aria-label', `Open ${areaLabel} area. No representative photo is available; showing the DiveAtlas logo.`);
    }
  }

  function renderAreaPhoto(area) {
    if (!area || !areaHero) {
      if (areaHero) areaHero.hidden = true;
      return;
    }
    const photo = area.photo;
    const src = photo ? areaPhotoUrl(photo.photo) : '';
    const frame = areaHero.querySelector('.region-area-card__frame');
    const bounds = coordinateRange(area.bounds);
    areaHeroDescription.textContent = `This page lists ${diveSiteCount(area.count)} with recorded country and region fields matching this destination.`
      + (bounds ? ` The coordinate range is ${bounds}.` : '');
    if (area.mean) {
      const [latitude, longitude] = area.mean;
      areaHeroMapLink.href = `/?lat=${latitude.toFixed(5)}&lng=${longitude.toFixed(5)}&z=7&layers=dive`;
      areaHeroMapLink.hidden = false;
    } else {
      areaHeroMapLink.hidden = true;
    }
    renderPhotoAttribution(src ? photo : null);
    areaHeroImage.removeAttribute('title');
    if (src) {
      frame.classList.remove('region-area-card__frame--fallback');
      areaHeroImage.classList.remove('region-area-card__image--fallback');
      areaHeroImage.alt = photo.alt;
      areaHeroImage.onerror = () => {
        useAreaLogoFallback(areaHeroImage, frame, area.label);
        areaHeroAttribution.hidden = true;
      };
      areaHeroImage.src = src;
    } else {
      useAreaLogoFallback(areaHeroImage, frame, area.label);
    }
    areaHero.hidden = false;
  }

  function currentPage() {
    const value = Number.parseInt(new URLSearchParams(location.search).get('page') || '1', 10);
    return Number.isInteger(value) && value > 0 ? value : 1;
  }

  function currentAreaPage() {
    const value = Number.parseInt(new URLSearchParams(location.search).get('areaPage') || '1', 10);
    return Number.isInteger(value) && value > 0 ? value : 1;
  }

  function setAreaPage(page, items, topLevel) {
    const url = new URL(location.href);
    if (page <= 1) url.searchParams.delete('areaPage');
    else url.searchParams.set('areaPage', String(page));
    history.pushState(null, '', url);
    renderAreas(items, topLevel);
  }

  // A later page is drawn once its sites are here; until then the list stays.
  function setPage(page, button) {
    button.disabled = true;
    // A failure puts the buttons back (showSites).
    showSites(page, () => {
      const url = new URL(location.href);
      if (page <= 1) url.searchParams.delete('page');
      else url.searchParams.set('page', String(page));
      history.pushState(null, '', url);
    });
  }

  function showBreadcrumbs(area) {
    const chain = [...area.ancestors, area];

    breadcrumbs.replaceChildren();
    breadcrumbs.hidden = false;
    const regions = document.createElement('a');
    regions.href = '/regions/';
    regions.textContent = 'Regions';
    breadcrumbs.append(regions);
    for (const [index, item] of chain.entries()) {
      const separator = document.createElement('span');
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = '/';
      breadcrumbs.append(separator);
      const link = document.createElement('a');
      link.href = browseUrl(item.key);
      link.textContent = item.label;
      if (index === chain.length - 1) link.setAttribute('aria-current', 'page');
      breadcrumbs.append(link);
    }
  }

  function renderAreas(items, topLevel) {
    areaList.replaceChildren();
    const entries = items.map(area => ({ ...area, src: area.thumb ? `/assets/region-thumbs/${area.thumb}` : areaPhotoUrl(area.photo) }));
    const ordered = entries.sort((a, b) => Number(Boolean(b.src)) - Number(Boolean(a.src)) || a.label.localeCompare(b.label));
    // The top-level areas are few enough for one page; a child list is paged.
    const pageSize = topLevel ? Math.max(1, ordered.length) : PAGE_SIZE;
    const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
    const page = Math.min(currentAreaPage(), pageCount);
    const startIndex = (page - 1) * pageSize;
    const visible = ordered.slice(startIndex, startIndex + pageSize);
    for (const [position, area] of visible.entries()) {
      const item = document.createElement('li');
      item.className = 'region-area-card';
      const article = document.createElement('article');
      const figure = document.createElement('figure');
      const frame = document.createElement('a');
      frame.className = 'region-area-card__frame';
      frame.href = browseUrl(area.key);
      const image = document.createElement('img');
      image.className = 'region-area-card__image';
      image.loading = topLevel && position < EAGER_CARDS ? 'eager' : 'lazy';
      image.decoding = 'async';
      if (topLevel) [image.width, image.height] = THUMB_SIZE;
      if (area.src) {
        image.alt = area.alt;
        frame.setAttribute('aria-label', `Open ${area.label} area. Photo: ${image.alt}`);
        image.src = area.src;
        image.addEventListener('error', () => useAreaLogoFallback(image, frame, area.label), { once: true });
      } else {
        useAreaLogoFallback(image, frame, area.label);
      }
      frame.append(image);

      const caption = document.createElement('figcaption');
      caption.className = 'region-area-card__caption';
      const name = document.createElement('h3');
      name.className = 'region-area-card__name';
      const areaLink = document.createElement('a');
      areaLink.href = browseUrl(area.key);
      areaLink.textContent = area.label;
      name.append(areaLink);

      const placeLine = document.createElement('div');
      placeLine.className = 'region-area-card__place-line';
      const context = document.createElement('span');
      context.className = 'region-area-card__count';
      context.textContent = indexedSiteCount(area.count);
      placeLine.append(name, context);

      caption.append(placeLine);
      figure.append(frame, caption);
      article.append(figure);
      item.append(article);
      areaList.append(item);
    }
    areaSection.hidden = ordered.length === 0;
    areaPagination?.remove();
    areaPagination = null;
    if (pageCount > 1) {
      areaPagination = document.createElement('nav');
      areaPagination.className = 'region-list-pagination';
      areaPagination.setAttribute('aria-label', 'Area pages');
      areaList.after(areaPagination);
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.textContent = 'Previous';
      previous.disabled = page <= 1;
      previous.addEventListener('click', () => setAreaPage(page - 1, ordered, topLevel));
      const pageLabel = document.createElement('span');
      const endIndex = startIndex + visible.length;
      pageLabel.textContent = `Page ${page.toLocaleString()} of ${pageCount.toLocaleString()} · showing ${(startIndex + 1).toLocaleString()}–${endIndex.toLocaleString()} of ${ordered.length.toLocaleString()} areas`;
      const next = document.createElement('button');
      next.type = 'button';
      next.textContent = 'Next';
      next.disabled = page >= pageCount;
      next.addEventListener('click', () => setAreaPage(page + 1, ordered, topLevel));
      areaPagination.append(previous, pageLabel, next);
    }
  }

  function sitePageCount() {
    return Math.max(1, Math.ceil(currentArea.count / PAGE_SIZE));
  }

  function siteFrom([site_id, name, lat, lon, region, country]) {
    return { site_id, name, lat, lon, region, country };
  }

  // The area file holds the first page; later pages come 300 sites to a file.
  async function sitesOnPage(area, page) {
    if (page === 1) return area.sites.map(siteFrom);
    const start = (page - 1) * PAGE_SIZE;
    const chunk = Math.floor(start / CHUNK_SIZE);
    const file = await dataFile(`sites/${areaFileName(area.key)}.${chunk}.json`);
    if (file?.key !== area.key || !Array.isArray(file.sites)) throw new Error('The published area data has an unsupported format');
    const offset = start - chunk * CHUNK_SIZE;
    return file.sites.slice(offset, offset + PAGE_SIZE).map(siteFrom);
  }

  function showSites(page, beforeDrawing, onFailure) {
    const area = currentArea;
    const generation = ++siteGeneration;
    status.hidden = true;
    return sitesOnPage(area, page).then(sites => {
      if (generation !== siteGeneration) return;
      beforeDrawing?.();
      drawSites(page, sites);
    }).catch(error => {
      if (generation !== siteGeneration) return;
      showLoadError(error);
      // Also the button of a request this one replaced, which never reports back.
      restoreSiteButtons(shownSites?.page ?? page);
      onFailure?.();
    });
  }

  function restoreSiteButtons(page) {
    const [previous, next] = pagination?.querySelectorAll('button') || [];
    if (!previous) return;
    previous.disabled = page <= 1;
    next.disabled = page >= sitePageCount();
  }

  function drawSites(page, visible) {
    shownSites = { page, sites: visible };
    const total = currentArea.count;
    const pageCount = sitePageCount();
    const startIndex = (page - 1) * PAGE_SIZE;

    siteList.replaceChildren();
    for (const site of visible) siteList.append(createRegionSiteCard(site));
    refreshRegionSiteRatings([...siteList.querySelectorAll('.site-recommendations__card')]);
    siteCount.textContent = total
      ? `Showing ${(startIndex + 1).toLocaleString()}–${(startIndex + visible.length).toLocaleString()} of ${total.toLocaleString()} dive sites in this area`
      : 'No dive sites are currently indexed in this area.';
    drawSitePagination(page, pageCount, startIndex + visible.length);
  }

  function drawSitePagination(page, pageCount, endIndex) {
    const startIndex = (page - 1) * PAGE_SIZE;
    pagination?.remove();
    pagination = null;
    if (pageCount > 1) {
      pagination = document.createElement('nav');
      pagination.className = 'region-list-pagination';
      pagination.setAttribute('aria-label', 'Dive-site pages');
      siteList.after(pagination);
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.textContent = 'Previous';
      previous.disabled = page <= 1;
      previous.addEventListener('click', () => setPage(page - 1, previous));
      const pageLabel = document.createElement('span');
      pageLabel.textContent = `Page ${page.toLocaleString()} of ${pageCount.toLocaleString()} · showing ${(startIndex + 1).toLocaleString()}–${endIndex.toLocaleString()} of ${currentArea.count.toLocaleString()} dive sites`;
      const next = document.createElement('button');
      next.type = 'button';
      next.textContent = 'Next';
      next.disabled = page >= pageCount;
      next.addEventListener('click', () => setPage(page + 1, next));
      pagination.append(previous, pageLabel, next);
    }
  }

  function renderPage(areaKey, area, topLevelAreas) {
    currentArea = area;
    status.hidden = true;
    breadcrumbs.hidden = true;
    renderAreaPhoto(null);
    siteSection.hidden = true;
    areaSection.hidden = false;

    if (!areaKey) {
      title.textContent = 'Dive Site Regions';
      document.title = 'Dive Site Regions | DiveAtlas';
      renderAreas(topLevelAreas, true);
      return;
    }
    if (!area) {
      document.title = 'Dive Site Areas | DiveAtlas';
      status.textContent = 'This area link is no longer available in the published dive-site data. Browse all current areas instead.';
      status.hidden = false;
      renderAreas(topLevelAreas, true);
      return;
    }

    title.textContent = `Dive Sites in ${area.label}`;
    document.title = `${title.textContent} | DiveAtlas`;
    showBreadcrumbs(area);
    renderAreaPhoto(area);
    renderAreas(area.children, false);
    siteHeading.textContent = `Dive sites (${area.count.toLocaleString()})`;
    const page = Math.min(currentPage(), sitePageCount());
    showSites(page, () => { siteSection.hidden = false; }, () => {
      // Keep the page buttons, so another page can still be asked for.
      siteSection.hidden = false;
      if (!shownSites) drawSitePagination(page, sitePageCount(), Math.min(page * PAGE_SIZE, area.count));
    });
    // Sites already on screen stay there while another page loads.
    if (shownSites) siteSection.hidden = false;
  }

  // The name of an area's data files: the 64-bit FNV-1a hash of its key, as
  // file_name in tools/area_data.py and in js/destination-comparison-data.js.
  function areaFileName(key) {
    let value = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(key)) value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
    return value.toString(16).padStart(16, '0');
  }

  // Resolves with null for a file that does not exist, which is asked for again
  // next time: a deploy can leave one missing for a moment.
  function dataFile(path) {
    if (!dataFiles.has(path)) {
      const pending = fetch(`/regions/area-data/${path}`, { cache: 'no-cache', signal: AbortSignal.timeout(20000) })
        .then(response => {
          if (response.status === 404) return null;
          if (!response.ok) throw new Error(`Area data request failed (${response.status})`);
          return response.json();
        });
      dataFiles.set(path, pending);
      pending.then(file => { if (file === null) dataFiles.delete(path); }, () => dataFiles.delete(path));
    }
    return dataFiles.get(path);
  }

  function showLoadError(error) {
    status.textContent = 'Dive-site area data could not be loaded. Please try again later or open the DiveAtlas map.';
    const mapLink = document.createElement('a');
    mapLink.href = '/';
    mapLink.textContent = 'Open the map';
    status.append(' ', mapLink);
    status.hidden = false;
    console.error('Could not load the DiveAtlas region data:', error);
  }

  // Loads what the address asks for, then draws it.
  async function showPage() {
    const areaKey = new URLSearchParams(location.search).get('area');
    if (!areaKey && !isRegionIndexPage) return;
    const generation = ++pageGeneration;
    try {
      let area = areaKey ? await dataFile(`area/${areaFileName(areaKey)}.json`) : null;
      if (area && area.schema !== 'diveatlas-region-area-v1') throw new Error('The published area data has an unsupported format');
      if (area?.key !== areaKey) area = null;
      let topLevelAreas = [];
      if (!area) {
        const root = await dataFile('root.json');
        if (root?.schema !== 'diveatlas-region-root-v1') throw new Error('The published area data has an unsupported format');
        topLevelAreas = root.children;
      }
      if (generation === pageGeneration) renderPage(areaKey, area, topLevelAreas);
    } catch (error) {
      if (generation === pageGeneration) showLoadError(error);
    }
  }

  // The landing page arrives with all its cards, so it loads no area data.
  function keepStaticCards() {
    for (const frame of areaList.querySelectorAll('.region-area-card__frame:not(.region-area-card__frame--fallback)')) {
      const image = frame.querySelector('img');
      const label = frame.closest('figure').querySelector('.region-area-card__name').textContent;
      if (image.complete && !image.naturalWidth) useAreaLogoFallback(image, frame, label);
      else image.addEventListener('error', () => useAreaLogoFallback(image, frame, label), { once: true });
    }
  }

  if (isRegionIndexPage && !new URLSearchParams(location.search).has('area') && areaList.querySelector('.region-area-card')) {
    keepStaticCards();
  } else {
    window.addEventListener('popstate', showPage);
    showPage();
  }
})();
