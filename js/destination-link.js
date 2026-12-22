// Links from the map to destination landing pages (/regions/<country>/<region>/).
// The small index (regions/destination-index.json) is fetched on first use only:
// the first area search, site popup or destination label, never on first load.
(function (root) {
  'use strict';
  const INDEX_URL = '/regions/destination-index.json?v=4';
  const copy = {
    en: { guide: 'Guide', open: 'Open {name} guide', destination: 'Destination', species: 'Nearby species', best: 'Best months', labelLine: '{count} sites · guide', count: '{count} dive sites', openGuide: 'Open guide', places: '{count} destinations' },
    zh: { guide: '指南', open: '打开{name}指南', destination: '目的地', species: '附近物种', best: '最佳月份', labelLine: '{count} 个潜点 · 指南', count: '{count} 个潜点', openGuide: '打开指南', places: '{count} 个目的地' },
    'zh-TW': { guide: '指南', open: '開啟{name}指南', destination: '目的地', species: '附近物種', best: '最佳月份', labelLine: '{count} 個潛點 · 指南', count: '{count} 個潛點', openGuide: '開啟指南', places: '{count} 個目的地' },
    ja: { guide: 'ガイド', open: '{name}のガイドを開く', destination: '目的地', species: '近くの生物種', best: 'ベストシーズン', labelLine: '{count} スポット · ガイド', count: 'ダイビングスポット {count} か所', openGuide: 'ガイドを開く', places: '{count} か所の目的地' },
    fr: { guide: 'Guide', open: 'Ouvrir le guide {name}', destination: 'Destination', species: 'Espèces à proximité', best: 'Meilleurs mois', labelLine: '{count} sites · guide', count: '{count} sites de plongée', openGuide: 'Ouvrir le guide', places: '{count} destinations' },
    de: { guide: 'Guide', open: '{name}-Guide öffnen', destination: 'Reiseziel', species: 'Arten in der Nähe', best: 'Beste Monate', labelLine: '{count} Spots · Guide', count: '{count} Tauchplätze', openGuide: 'Guide öffnen', places: '{count} Reiseziele' },
    es: { guide: 'Guía', open: 'Abrir la guía de {name}', destination: 'Destino', species: 'Especies cercanas', best: 'Mejores meses', labelLine: '{count} sitios · guía', count: '{count} puntos de buceo', openGuide: 'Abrir la guía', places: '{count} destinos' },
    it: { guide: 'Guida', open: 'Apri la guida di {name}', destination: 'Destinazione', species: 'Specie vicine', best: 'Mesi migliori', labelLine: '{count} siti · guida', count: '{count} siti di immersione', openGuide: 'Apri la guida', places: '{count} destinazioni' },
    pt: { guide: 'Guia', open: 'Abrir o guia de {name}', destination: 'Destino', species: 'Espécies próximas', best: 'Melhores meses', labelLine: '{count} pontos · guia', count: '{count} pontos de mergulho', openGuide: 'Abrir o guia', places: '{count} destinos' },
    ru: { guide: 'Гид', open: 'Открыть гид: {name}', destination: 'Направление', species: 'Виды рядом', best: 'Лучшие месяцы', labelLine: 'Сайты: {count} · гид', count: 'Дайв-сайты: {count}', openGuide: 'Открыть гид', places: 'Направлений: {count}' },
    ko: { guide: '가이드', open: '{name} 가이드 열기', destination: '목적지', species: '근처 생물종', best: '최적 시기', labelLine: '포인트 {count}곳 · 가이드', count: '다이빙 포인트 {count}곳', openGuide: '가이드 열기', places: '목적지 {count}곳' },
    nl: { guide: 'Gids', open: 'Gids van {name} openen', destination: 'Bestemming', species: 'Soorten in de buurt', best: 'Beste maanden', labelLine: '{count} duikplekken · gids', count: '{count} duikplekken', openGuide: 'Gids openen', places: '{count} bestemmingen' },
    sv: { guide: 'Guide', open: 'Öppna guiden för {name}', destination: 'Resmål', species: 'Arter i närheten', best: 'Bästa månader', labelLine: '{count} dykplatser · guide', count: '{count} dykplatser', openGuide: 'Öppna guiden', places: '{count} resmål' },
    no: { guide: 'Guide', open: 'Åpne guiden for {name}', destination: 'Reisemål', species: 'Arter i nærheten', best: 'Beste måneder', labelLine: '{count} dykkesteder · guide', count: '{count} dykkesteder', openGuide: 'Åpne guiden', places: '{count} reisemål' },
    id: { guide: 'Panduan', open: 'Buka panduan {name}', destination: 'Destinasi', species: 'Spesies terdekat', best: 'Bulan terbaik', labelLine: '{count} titik selam · panduan', count: '{count} titik selam', openGuide: 'Buka panduan', places: '{count} destinasi' }
  };
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const keyOf = (country, region) => `${normalize(country)}|${normalize(region)}`;
  const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const text = lang => copy[lang] || copy[String(lang || '').split('-')[0]] || copy.en;
  let destinations = null;
  // Keys of destinations folded into another (same place, another country spelling) -> that destination's key.
  let aliases = {};
  let loading = null;

  // Resolves to the index (or null if it cannot be fetched); fetched once.
  function load() {
    loading ||= (root.fetch ? root.fetch(INDEX_URL).then(response => response.ok ? response.json() : null) : Promise.resolve(null))
      .then(data => { destinations = data?.destinations || null; aliases = data?.aliases || {}; return destinations; })
      .catch(() => { loading = null; return null; });
    return loading;
  }
  // Synchronous; null until load() has finished or when the place has no destination page.
  function find(country, region) {
    const key = keyOf(country, region);
    const entry = destinations?.[key] || destinations?.[aliases[key]];
    return entry ? { ...entry, href: `/regions/${entry.p}/` } : null;
  }
  const speciesName = slug => { const words = String(slug).replace(/-/g, ' '); return words.charAt(0).toUpperCase() + words.slice(1); };
  // Wrapped month ranges from a bitmask (bit 0 = January): Dec–Feb, Apr–Jun.
  function monthRanges(mask, lang) {
    const names = month => new Intl.DateTimeFormat(lang || 'en', { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, month, 1));
    const on = month => Boolean(mask & (1 << ((month + 12) % 12)));
    const parts = [];
    for (let month = 0; month < 12; month += 1) {
      if (!on(month) || on(month - 1)) continue;
      let end = month;
      while (on(end + 1) && (end + 1) % 12 !== month) end += 1;
      parts.push(end === month ? names(month) : `${names(month)}–${names(end % 12)}`);
    }
    return parts.join(', ');
  }
  // The destination row of a site popup: the rating row's linked anatomy, "Destination  <name> >".
  function popupRow(entry, { lang }) {
    const t = text(lang);
    const name = escapeHtml(entry.n);
    return `<a class="dive-popup-rating" href="${escapeHtml(entry.href)}" data-ui-action="destination_from_popup" aria-label="${escapeHtml(t.open.replace('{name}', entry.n))}">`
      + `<span class="dive-popup-property__label">${escapeHtml(t.destination)}</span><span class="dive-popup-rating__value">${name}</span></a>`;
  }
  // Best months and nearby species as property rows (same markup as "Depth recorded", "Environment").
  // Each row appears only when its data exists; species are plain links, two at most, then "+N".
  function propertyRows(entry, { lang, maxSpecies = 2, speciesAction = 'species_from_popup' }) {
    const t = text(lang);
    const row = (label, value) => `<div class="dive-popup-property"><span class="dive-popup-property__label">${escapeHtml(label)}</span><span class="dive-popup-property__value">${value}</span></div>`;
    const all = entry.sp || [];
    const species = all.slice(0, maxSpecies);
    const more = all.length - species.length;
    const links = species.map(slug => `<a href="/species/${escapeHtml(slug)}/" data-ui-action="${speciesAction}">${escapeHtml(speciesName(slug))}</a>`).join(' · ');
    return (entry.m ? row(t.best, escapeHtml(monthRanges(entry.m, lang))) : '')
      + (species.length ? row(t.species, `${links}${more > 0 ? ` <span class="dive-popup-property__label">+${more}</span>` : ''}`) : '');
  }
  const api = { load, find, keyOf, normalize, text, monthRanges, popupRow, propertyRows, speciesName, escapeHtml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinations = api;
})(typeof window === 'object' ? window : globalThis);
