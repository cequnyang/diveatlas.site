// Embeddable dive-site conditions card: /embed/site/?id=<site id>&month=&lang=&theme=&units=
// It reads only static files (the site record and condition tiles), so showing it
// on another website never calls a DiveAtlas Worker. No analytics run here.
(() => {
  'use strict';
  const copy = window.DiveAtlasEmbedCopy;
  const card = document.getElementById('embedCard');
  if (!copy || !card) return;

  const params = new URLSearchParams(location.search);
  const id = (params.get('id') || '').toLowerCase();
  const lang = copy.language(params.get('lang') || navigator.language || 'en');
  const imperial = params.get('units') === 'imperial';
  const theme = ['light', 'dark'].includes(params.get('theme'))
    ? params.get('theme')
    : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const requestedMonth = Number(params.get('month'));
  let month = Number.isInteger(requestedMonth) && requestedMonth >= 1 && requestedMonth <= 12
    ? requestedMonth : new Date().getMonth() + 1;

  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = theme;
  const t = key => copy.text(lang, key);
  const byId = name => document.getElementById(name);
  card.querySelectorAll('[data-embed-text]').forEach(node => { node.textContent = t(node.dataset.embedText); });

  // Same credit as the dive-site page: author, source, licence and creator links,
  // shown in the shared attribution pill over the photo.
  const httpsUrl = value => {
    try { const url = new URL(String(value || '')); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
  };
  const renderPhotoCredit = photo => {
    const host = byId('embedPhotoCredit');
    const attribution = window.DiveAtlasAttribution;
    const credit = photo.source === 'illustrative-fallback'
      ? `Illustrative image · ${photo.credit || ''}` : photo.credit || '';
    if (!host || !attribution || !credit) return;
    const content = document.createDocumentFragment();
    const text = value => content.append(document.createTextNode(value));
    const link = (href, label) => {
      const url = httpsUrl(href);
      if (!url || !label) return;
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = label;
      text(' · ');
      content.append(anchor);
    };
    text(credit);
    if (photo.source_page) {
      link(photo.source_page, 'Source');
      link(photo.licence_url, photo.licence);
      text(' · Cropped/resized');
      (Array.isArray(photo.creator_links) ? photo.creator_links : []).forEach(item => link(item?.url, item?.label));
    }
    host.replaceChildren(attribution.create({content, open: false}));
    attribution.relabel(host);
    host.hidden = false;
  };

  const root = window;
  // Same data path rule as the site's own pages: R2 in production, data/ locally.
  const fetchData = (path, options) => root.fetch(
    root.DiveAtlasDataAssets?.external && path.startsWith('data/')
      ? root.DiveAtlasDataAssets.url(path)
      : new URL(path, location.origin + '/').href,
    options
  );

  const status = (key) => {
    const node = byId('embedStatus');
    node.hidden = !key;
    if (key) node.textContent = t(key);
  };

  const monthSelect = byId('embedMonth');
  const monthName = new Intl.DateTimeFormat(lang, {month: 'long', timeZone: 'UTC'});
  for (let value = 1; value <= 12; value += 1) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = monthName.format(new Date(Date.UTC(2024, value - 1, 15)));
    monthSelect.append(option);
  }
  monthSelect.value = String(month);
  monthSelect.setAttribute('aria-label', t('month'));

  const number = (value, digits) => new Intl.NumberFormat(lang, {maximumFractionDigits: digits, minimumFractionDigits: digits}).format(value);
  const format = {
    temperature: value => imperial ? `${number(value * 9 / 5 + 32, 0)} °F` : `${number(value, 0)} °C`,
    clarity: value => imperial ? `${number(value * 3.28084, 0)} ft` : `${number(value, 0)} m`,
    current: value => imperial ? `${number(value * 1.94384, 1)} kn` : `${number(value, 1)} m/s`,
    waves: value => imperial ? `${number(value * 3.28084, 1)} ft` : `${number(value, 1)} m`
  };

  const siteSlug = name => String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dive-site';
  // Title-case names that the source records keep in capitals.
  const displayName = name => /[a-z]/.test(name) ? name : name.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase());

  let service = null, site = null, request = 0;

  async function showConditions() {
    const current = ++request;
    status('loading');
    byId('embedMetrics').hidden = true;
    byId('embedRating').hidden = true;
    try {
      const result = await service.query({lat: site.lat, lng: site.lon}, month);
      if (current !== request) return;
      for (const [key, metric] of Object.entries(result.metrics)) {
        const cell = card.querySelector(`[data-metric="${key}"]`);
        if (!cell) continue;
        cell.textContent = metric.value == null ? t('none') : format[key](metric.value);
        cell.dataset.state = metric.value == null ? 'missing' : 'available';
      }
      byId('embedMetrics').hidden = false;
      const score = result.suitability?.score;
      byId('embedRating').hidden = !Number.isFinite(score);
      if (Number.isFinite(score)) byId('embedScore').textContent = `${Math.round(score)}/100`;
      status(null);
    } catch (_) {
      if (current === request) status('failed');
    } finally {
      if (current === request) {
        card.setAttribute('aria-busy', 'false');
        card.dataset.ready = 'true';
      }
    }
  }

  async function start() {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
      status('missing');
      card.dataset.ready = 'true';
      return;
    }
    try {
      const response = await fetchData(`data/dive-site-details/v1/${id}.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      site = await response.json();
    } catch (_) {
      status('missing');
      card.dataset.ready = 'true';
      return;
    }
    const name = displayName(String(site.name || ''));
    byId('embedName').textContent = name;
    byId('embedPlace').textContent = [site.region, site.country].filter(Boolean).join(', ');
    document.title = `${name} | DiveAtlas`;
    const link = byId('embedLink');
    link.href = `https://diveatlas.site/dive-site.html?id=${encodeURIComponent(`${siteSlug(site.name)}-${site.site_id}`)}`;
    link.setAttribute('aria-label', `${t('open')}: ${name}`);
    const photo = site.photo;
    if (photo?.src && /^https:\/\//.test(photo.src)) {
      const image = byId('embedPhoto');
      image.src = photo.src;
      image.alt = photo.alt || '';
      image.hidden = false;
      if (photo.source === 'illustrative-fallback') {
        byId('embedPhotoNote').textContent = t('illustrative');
        byId('embedPhotoNote').hidden = false;
      }
      renderPhotoCredit(photo);
    }
    service = root.DiveAtlasConditionsService.createDiveConditionsService({
      temperature: root.DiveAtlasTemperatureQuery.createTemperatureQuery({fetchImpl: fetchData}),
      clarity: root.DiveAtlasWaterClarityQuery.createWaterClarityQuery({fetchImpl: fetchData}),
      current: root.DiveAtlasRegionalCurrents.createCurrentView({fetchImpl: fetchData}),
      waves: root.DiveAtlasWavesView.createWavesView({fetchImpl: fetchData}),
      model: root.DiveAtlasConditionsModel
    });
    await showConditions();
  }

  monthSelect.addEventListener('change', () => {
    month = Number(monthSelect.value);
    if (service) void showConditions();
  });
  void start();
})();
