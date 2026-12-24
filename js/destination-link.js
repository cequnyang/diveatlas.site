// Links from the map to destination landing pages (/regions/<country>/<region>/).
// The small index (regions/destination-index.json) is fetched on first use only:
// the first area search, site popup or destination label, never on first load.
(function (root) {
  'use strict';
  const INDEX_URL = '/regions/destination-index.json?v=4';
  const copy = {
    en: { back: 'Back to {title}', guide: 'Guide', open: 'Open {name} guide', destination: 'Destination', species: 'Nearby species', best: 'Best months', labelLine: '{count} sites · guide', count: '{count} dive sites', places: '{count} destinations', sites: 'Dive sites', showAll: 'Show all {count} on map' },
    zh: { back: '返回{title}', guide: '指南', open: '打开{name}指南', destination: '目的地', species: '附近物种', best: '最佳月份', labelLine: '{count} 个潜点 · 指南', count: '{count} 个潜点', places: '{count} 个目的地', sites: '潜点', showAll: '在地图上显示全部 {count} 个' },
    'zh-TW': { back: '返回{title}', guide: '指南', open: '開啟{name}指南', destination: '目的地', species: '附近物種', best: '最佳月份', labelLine: '{count} 個潛點 · 指南', count: '{count} 個潛點', places: '{count} 個目的地', sites: '潛點', showAll: '在地圖上顯示全部 {count} 個' },
    ja: { back: '{title}に戻る', guide: 'ガイド', open: '{name}のガイドを開く', destination: '目的地', species: '近くの生物種', best: 'ベストシーズン', labelLine: '{count} スポット · ガイド', count: 'ダイビングスポット {count} か所', places: '{count} か所の目的地', sites: 'ダイブスポット', showAll: '地図に全 {count} 件を表示' },
    fr: { back: 'Retour : {title}', guide: 'Guide', open: 'Ouvrir le guide {name}', destination: 'Destination', species: 'Espèces à proximité', best: 'Meilleurs mois', labelLine: '{count} sites · guide', count: '{count} sites de plongée', places: '{count} destinations', sites: 'Sites de plongée', showAll: 'Voir les {count} sur la carte' },
    de: { back: 'Zurück: {title}', guide: 'Guide', open: '{name}-Guide öffnen', destination: 'Reiseziel', species: 'Arten in der Nähe', best: 'Beste Monate', labelLine: '{count} Spots · Guide', count: '{count} Tauchplätze', places: '{count} Reiseziele', sites: 'Tauchplätze', showAll: 'Alle {count} auf der Karte' },
    es: { back: 'Volver: {title}', guide: 'Guía', open: 'Abrir la guía de {name}', destination: 'Destino', species: 'Especies cercanas', best: 'Mejores meses', labelLine: '{count} sitios · guía', count: '{count} puntos de buceo', places: '{count} destinos', sites: 'Sitios de buceo', showAll: 'Ver los {count} en el mapa' },
    it: { back: 'Torna: {title}', guide: 'Guida', open: 'Apri la guida di {name}', destination: 'Destinazione', species: 'Specie vicine', best: 'Mesi migliori', labelLine: '{count} siti · guida', count: '{count} siti di immersione', places: '{count} destinazioni', sites: 'Siti di immersione', showAll: 'Mostra tutti i {count} sulla mappa' },
    pt: { back: 'Voltar: {title}', guide: 'Guia', open: 'Abrir o guia de {name}', destination: 'Destino', species: 'Espécies próximas', best: 'Melhores meses', labelLine: '{count} pontos · guia', count: '{count} pontos de mergulho', places: '{count} destinos', sites: 'Pontos de mergulho', showAll: 'Ver todos os {count} no mapa' },
    ru: { back: 'Назад: {title}', guide: 'Гид', open: 'Открыть гид: {name}', destination: 'Направление', species: 'Виды рядом', best: 'Лучшие месяцы', labelLine: 'Сайты: {count} · гид', count: 'Дайв-сайты: {count}', places: 'Направлений: {count}', sites: 'Дайв-сайты', showAll: 'Показать все на карте: {count}' },
    ko: { back: '{title}(으)로 돌아가기', guide: '가이드', open: '{name} 가이드 열기', destination: '목적지', species: '근처 생물종', best: '최적 시기', labelLine: '포인트 {count}곳 · 가이드', count: '다이빙 포인트 {count}곳', places: '목적지 {count}곳', sites: '다이빙 포인트', showAll: '지도에서 {count}곳 모두 보기' },
    nl: { back: 'Terug: {title}', guide: 'Gids', open: 'Gids van {name} openen', destination: 'Bestemming', species: 'Soorten in de buurt', best: 'Beste maanden', labelLine: '{count} duikplekken · gids', count: '{count} duikplekken', places: '{count} bestemmingen', sites: 'Duiklocaties', showAll: 'Alle {count} op de kaart' },
    sv: { back: 'Tillbaka: {title}', guide: 'Guide', open: 'Öppna guiden för {name}', destination: 'Resmål', species: 'Arter i närheten', best: 'Bästa månader', labelLine: '{count} dykplatser · guide', count: '{count} dykplatser', places: '{count} resmål', sites: 'Dykplatser', showAll: 'Visa alla {count} på kartan' },
    no: { back: 'Tilbake: {title}', guide: 'Guide', open: 'Åpne guiden for {name}', destination: 'Reisemål', species: 'Arter i nærheten', best: 'Beste måneder', labelLine: '{count} dykkesteder · guide', count: '{count} dykkesteder', places: '{count} reisemål', sites: 'Dykkesteder', showAll: 'Vis alle {count} på kartet' },
    id: { back: 'Kembali: {title}', guide: 'Panduan', open: 'Buka panduan {name}', destination: 'Destinasi', species: 'Spesies terdekat', best: 'Bulan terbaik', labelLine: '{count} titik selam · panduan', count: '{count} titik selam', places: '{count} destinasi', sites: 'Lokasi selam', showAll: 'Lihat semua {count} di peta' }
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
  // The destination in a site popup's location line: its name, linking to the guide.
  function locationLink(entry, { lang }) {
    const t = text(lang);
    return `<a class="dive-popup-location__destination" href="${escapeHtml(entry.href)}" data-ui-action="destination_from_popup" aria-label="${escapeHtml(t.open.replace('{name}', entry.n))}">`
      + `<span>${escapeHtml(entry.n)}</span></a>`;
  }
  // Best months in the destination popup, as a line like its location: `short` is the visible wording.
  function bestLine(entry, { lang, short }) {
    if (!entry.m) return '';
    return `<div class="dive-popup-location dive-popup-best" data-share="${escapeHtml(`${text(lang).best}: ${monthRanges(entry.m, lang)}`)}">${escapeHtml(short)}</div>`;
  }
  const api = { load, find, keyOf, normalize, text, monthRanges, locationLink, bestLine, escapeHtml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinations = api;
})(typeof window === 'object' ? window : globalThis);
