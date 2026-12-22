// Links from the map to destination landing pages (/regions/<country>/<region>/).
// The small index (regions/destination-index.json) is fetched on first use only:
// the first area search, site popup or destination label, never on first load.
(function (root) {
  'use strict';
  const INDEX_URL = '/regions/destination-index.json?v=4';
  const copy = {
    en: { guide: 'Guide →', open: 'Open {name} guide →', line: '{place} · guide →', nearby: 'Marine life recorded nearby', best: 'Best months', labelLine: '{count} sites · guide', count: '{count} dive sites', openGuide: 'Open guide', places: '{count} destinations' },
    zh: { guide: '指南 →', open: '打开{name}指南 →', line: '{place} · 指南 →', nearby: '附近记录到的海洋生物', best: '最佳月份', labelLine: '{count} 个潜点 · 指南', count: '{count} 个潜点', openGuide: '打开指南', places: '{count} 个目的地' },
    'zh-TW': { guide: '指南 →', open: '開啟{name}指南 →', line: '{place} · 指南 →', nearby: '附近記錄到的海洋生物', best: '最佳月份', labelLine: '{count} 個潛點 · 指南', count: '{count} 個潛點', openGuide: '開啟指南', places: '{count} 個目的地' },
    ja: { guide: 'ガイド →', open: '{name}のガイドを開く →', line: '{place} · ガイド →', nearby: '近くで記録された海洋生物', best: 'ベストシーズン', labelLine: '{count} スポット · ガイド', count: 'ダイビングスポット {count} か所', openGuide: 'ガイドを開く', places: '{count} か所の目的地' },
    fr: { guide: 'Guide →', open: 'Ouvrir le guide {name} →', line: '{place} · guide →', nearby: 'Vie marine observée à proximité', best: 'Meilleurs mois', labelLine: '{count} sites · guide', count: '{count} sites de plongée', openGuide: 'Ouvrir le guide', places: '{count} destinations' },
    de: { guide: 'Guide →', open: '{name}-Guide öffnen →', line: '{place} · Guide →', nearby: 'In der Nähe beobachtete Meeresbewohner', best: 'Beste Monate', labelLine: '{count} Spots · Guide', count: '{count} Tauchplätze', openGuide: 'Guide öffnen', places: '{count} Reiseziele' },
    es: { guide: 'Guía →', open: 'Abrir la guía de {name} →', line: '{place} · guía →', nearby: 'Vida marina registrada cerca', best: 'Mejores meses', labelLine: '{count} sitios · guía', count: '{count} puntos de buceo', openGuide: 'Abrir la guía', places: '{count} destinos' },
    it: { guide: 'Guida →', open: 'Apri la guida di {name} →', line: '{place} · guida →', nearby: 'Vita marina segnalata nelle vicinanze', best: 'Mesi migliori', labelLine: '{count} siti · guida', count: '{count} siti di immersione', openGuide: 'Apri la guida', places: '{count} destinazioni' },
    pt: { guide: 'Guia →', open: 'Abrir o guia de {name} →', line: '{place} · guia →', nearby: 'Vida marinha registrada por perto', best: 'Melhores meses', labelLine: '{count} pontos · guia', count: '{count} pontos de mergulho', openGuide: 'Abrir o guia', places: '{count} destinos' },
    ru: { guide: 'Гид →', open: 'Открыть гид: {name} →', line: '{place} · гид →', nearby: 'Морская жизнь, замеченная рядом', best: 'Лучшие месяцы', labelLine: 'Сайты: {count} · гид', count: 'Дайв-сайты: {count}', openGuide: 'Открыть гид', places: 'Направлений: {count}' },
    ko: { guide: '가이드 →', open: '{name} 가이드 열기 →', line: '{place} · 가이드 →', nearby: '근처에서 기록된 해양 생물', best: '최적 시기', labelLine: '포인트 {count}곳 · 가이드', count: '다이빙 포인트 {count}곳', openGuide: '가이드 열기', places: '목적지 {count}곳' },
    nl: { guide: 'Gids →', open: 'Gids van {name} openen →', line: '{place} · gids →', nearby: 'In de buurt waargenomen zeeleven', best: 'Beste maanden', labelLine: '{count} duikplekken · gids', count: '{count} duikplekken', openGuide: 'Gids openen', places: '{count} bestemmingen' },
    sv: { guide: 'Guide →', open: 'Öppna guiden för {name} →', line: '{place} · guide →', nearby: 'Marint liv som observerats i närheten', best: 'Bästa månader', labelLine: '{count} dykplatser · guide', count: '{count} dykplatser', openGuide: 'Öppna guiden', places: '{count} resmål' },
    no: { guide: 'Guide →', open: 'Åpne guiden for {name} →', line: '{place} · guide →', nearby: 'Marint liv registrert i nærheten', best: 'Beste måneder', labelLine: '{count} dykkesteder · guide', count: '{count} dykkesteder', openGuide: 'Åpne guiden', places: '{count} reisemål' },
    id: { guide: 'Panduan →', open: 'Buka panduan {name} →', line: '{place} · panduan →', nearby: 'Biota laut tercatat di sekitar', best: 'Bulan terbaik', labelLine: '{count} titik selam · panduan', count: '{count} titik selam', openGuide: 'Buka panduan', places: '{count} destinasi' }
  };
  const pin = '<svg class="dive-destination-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0z"/></svg>';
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
  // The "📍 Region, Country · guide →" line plus optional species chips for a site popup or sheet.
  function popupMarkup(entry, { country, lang, maxChips = 2 }) {
    const t = text(lang);
    const place = [entry.n, country].filter(Boolean).join(', ');
    const href = escapeHtml(entry.href);
    const line = `<a class="dive-popup-destination__link" href="${href}" data-ui-action="destination_from_popup">${pin}<span>${escapeHtml(t.line.replace('{place}', place))}</span></a>`;
    const species = (entry.sp || []).slice(0, maxChips);
    const more = (entry.sp || []).length - species.length;
    const months = entry.m ? `<span class="dive-popup-destination__months">${escapeHtml(t.best)}: ${escapeHtml(monthRanges(entry.m, lang))}</span>` : '';
    if (!species.length && !months) return line;
    const chips = species.map(slug => `<a class="dive-popup-destination__chip" href="/species/${escapeHtml(slug)}/" data-ui-action="species_from_popup">${escapeHtml(speciesName(slug))}</a>`).join('');
    const rest = more > 0 ? `<span class="dive-popup-destination__more">+${more}</span>` : '';
    return `${line}<div class="dive-popup-destination__life">${species.length ? `<span class="dive-popup-destination__label">${escapeHtml(t.nearby)}</span><span class="dive-popup-destination__chips">${chips}${rest}</span>` : ''}${months}</div>`;
  }
  const api = { load, find, keyOf, normalize, text, monthRanges, popupMarkup, speciesName, pin, escapeHtml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinations = api;
})(typeof window === 'object' ? window : globalThis);
