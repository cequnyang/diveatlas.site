// The map popup's text: the name with its chevron, the facts sentence, the rating
// wording, and the one-sentence description some sites have
// (datasets/site-descriptions/, built by tools/build_site_descriptions.py).
// A description file is requested only when a popup opens.
(function (root) {
  'use strict';
  const DATA_ROOT = '/datasets/site-descriptions/';
  const DATA_VERSION = '?v=1';
  const LANGUAGES = new Set(['en', 'de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pt', 'ru', 'sv', 'zh']);
  // {level} is the rating's word ("Great"), {month} the month, {months} the best months.
  const copy = {
    en: { rating: '{level} in {month}', best: 'Best {months}' },
    zh: { rating: '{month}{level}', best: '最佳 {months}' },
    'zh-TW': { rating: '{month}{level}', best: '最佳 {months}' },
    ja: { rating: '{month}は{level}', best: 'ベスト {months}' },
    fr: { rating: '{level} en {month}', best: 'Idéal : {months}' },
    de: { rating: '{level} im {month}', best: 'Beste Zeit: {months}' },
    es: { rating: '{level} en {month}', best: 'Mejor: {months}' },
    it: { rating: '{level} a {month}', best: 'Ideale: {months}' },
    pt: { rating: '{level} em {month}', best: 'Melhor: {months}' },
    ru: { rating: '{level} · {month}', best: 'Лучше всего: {months}' },
    ko: { rating: '{month} {level}', best: '추천 {months}' },
    nl: { rating: '{level} in {month}', best: 'Beste: {months}' },
    sv: { rating: '{level} i {month}', best: 'Bäst: {months}' },
    no: { rating: '{level} i {month}', best: 'Best: {months}' },
    id: { rating: '{level} di bulan {month}', best: 'Terbaik: {months}' }
  };
  // Worded as on the dive site page.
  const unavailable = {
    en: 'Rating unavailable',
    zh: '评分暂不可用',
    'zh-TW': '評分暫時無法使用',
    ja: '評価を利用できません',
    fr: 'Note indisponible',
    de: 'Bewertung nicht verfügbar',
    es: 'Valoración no disponible',
    it: 'Valutazione non disponibile',
    pt: 'Avaliação indisponível',
    ru: 'Оценка недоступна',
    ko: '평점을 사용할 수 없습니다',
    nl: 'Beoordeling niet beschikbaar',
    sv: 'Betyg saknas',
    no: 'Vurdering utilgjengelig',
    id: 'Penilaian tidak tersedia'
  };
  // The popup's two "open this" links: the dive site page and the monthly rating.
  const more = {
    en: ['Details', 'All months'],
    zh: ['详情', '全部月份'],
    'zh-TW': ['詳情', '全部月份'],
    ja: ['詳細', '全月'],
    fr: ['Détails', 'Tous les mois'],
    de: ['Details', 'Alle Monate'],
    es: ['Detalles', 'Todos los meses'],
    it: ['Dettagli', 'Tutti i mesi'],
    pt: ['Detalhes', 'Todos os meses'],
    ru: ['Подробнее', 'Все месяцы'],
    ko: ['자세히', '전체 월'],
    nl: ['Details', 'Alle maanden'],
    sv: ['Detaljer', 'Alla månader'],
    no: ['Detaljer', 'Alle måneder'],
    id: ['Detail', 'Semua bulan']
  };
  // The month's typical clarity and wave height under the rating; {value} has its unit.
  const conditions = {
    en: ['{value} clarity', '{value} waves'],
    zh: ['能见度 {value}', '浪高 {value}'],
    'zh-TW': ['能見度 {value}', '浪高 {value}'],
    ja: ['透明度 {value}', '波高 {value}'],
    fr: ['visibilité {value}', 'vagues {value}'],
    de: ['Sicht {value}', 'Wellen {value}'],
    es: ['visibilidad {value}', 'olas {value}'],
    it: ['visibilità {value}', 'onde {value}'],
    pt: ['visibilidade {value}', 'ondas {value}'],
    ru: ['видимость {value}', 'волны {value}'],
    ko: ['시야 {value}', '파고 {value}'],
    nl: ['zicht {value}', 'golven {value}'],
    sv: ['sikt {value}', 'vågor {value}'],
    no: ['sikt {value}', 'bølger {value}'],
    id: ['jarak pandang {value}', 'ombak {value}']
  };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const base = lang => String(lang || 'en').split('-')[0];
  const text = lang => copy[lang] || copy[base(lang)] || copy.en;
  const moreText = lang => {
    const [details, allMonths] = more[lang] || more[base(lang)] || more.en;
    return { details, allMonths };
  };
  // Temperature, clarity, wave height, each already formatted or empty.
  function conditionsText(temperature, clarity, waves, lang) {
    const [clear, high] = conditions[lang] || conditions[base(lang)] || conditions.en;
    return [temperature, clarity && clear.replace('{value}', clarity), waves && high.replace('{value}', waves)]
      .filter(Boolean).join(' · ');
  }
  // Blue words that say where they lead, then the chevron for "open".
  const moreMarkup = label => `${escapeHtml(label)}<i class="dive-popup-chevron" aria-hidden="true"></i>`;

  // The name with the project chevron kept on the same line as its last word (or
  // last two characters, for names without spaces).
  function titleMarkup(name) {
    const space = name.lastIndexOf(' ');
    const characters = Array.from(name);
    const cut = space >= 0 && name.length - space <= 21 ? space + 1 : characters.slice(0, -2).join('').length;
    return `${escapeHtml(name.slice(0, cut))}<span class="dive-popup-title-end">${escapeHtml(name.slice(cut))}`
      + '<i class="dive-popup-chevron" aria-hidden="true"></i></span>';
  }

  // Neighbouring levels of the source's scale read as a range, others as a list.
  // SSI has no Intermediate, so there Beginner and Advanced are neighbours.
  function levels(raw, label, separator = ', ') {
    const found = [...new Set(String(raw || '').split(/\s*(?:\||,|;|\bto\b)\s*/i).map(value => value.trim()).filter(Boolean))];
    const scale = ['beginner', ...(found.some(value => /^intermediate$/i.test(value)) ? ['intermediate'] : []), 'advanced', 'expert'];
    const at = value => scale.indexOf(value.toLowerCase());
    const runs = [];
    for (const value of found.filter(value => at(value) >= 0).sort((a, b) => at(a) - at(b))) {
      const run = runs[runs.length - 1];
      if (run && at(value) === at(run[run.length - 1]) + 1) run.push(value);
      else runs.push([value]);
    }
    return [...runs.map(run => run.length > 1 ? `${label(run[0])}–${label(run[run.length - 1])}` : label(run[0])),
      ...found.filter(value => at(value) < 0).map(label)].join(separator);
  }

  const listSeparator = lang => ['zh', 'ja'].includes(base(lang)) ? '、' : ', ';
  // "Reef, wall": only German keeps the capital on the words after the first.
  function list(words, lang) {
    return words.filter(Boolean).map((word, index) => index && base(lang) !== 'de' ? word.toLocaleLowerCase(lang) : word)
      .join(listSeparator(lang));
  }

  function ratingText(level, month, lang) {
    const name = new Intl.DateTimeFormat(lang || 'en', { month: base(lang) === 'zh' ? 'short' : 'long', timeZone: 'UTC' })
      .format(Date.UTC(2024, month - 1, 1));
    return text(lang).rating.replace('{level}', level).replace('{month}', name);
  }
  const unavailableText = lang => unavailable[lang] || unavailable[base(lang)] || unavailable.en;
  const bestText = (months, lang) => months ? text(lang).best.replace('{months}', months) : '';

  const files = new Map();
  const requests = new Map();
  const language = lang => LANGUAGES.has(base(lang)) ? base(lang) : 'en';
  const fileName = (siteId, lang) => `${language(lang)}/${String(siteId).slice(-1).toLowerCase()}.json`;
  function entry(data, siteId, lang) {
    const value = data[String(siteId).toLowerCase()];
    if (!value) return null;
    // A list holds the English sentence in a translated file.
    return Array.isArray(value) ? { text: value[0], lang: 'en' } : { text: value, lang: language(lang) };
  }
  // undefined while unknown; null when the site has no description.
  function peekDescription(siteId, lang) {
    const data = files.get(fileName(siteId, lang));
    return data ? entry(data, siteId, lang) : undefined;
  }
  // A failed load answers "none", and is tried again the next time.
  function loadDescription(siteId, lang) {
    const name = fileName(siteId, lang);
    if (!requests.has(name)) {
      requests.set(name, root.fetch(`${DATA_ROOT}${name}${DATA_VERSION}`)
        .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then(data => { files.set(name, data); return data; })
        .catch(error => { requests.delete(name); throw error; }));
    }
    return requests.get(name).then(data => entry(data, siteId, lang)).catch(() => null);
  }

  // Fills the popup's description slot, again whenever the content is rebuilt.
  function mountDescription(popup, { siteId, lang }) {
    popup._diveAtlasDescription = { siteId, lang };
    if (!popup._diveAtlasDescriptionBound) {
      popup._diveAtlasDescriptionBound = true;
      popup.on('contentupdate', () => fill(popup));
    }
    fill(popup);
  }
  function fill(popup) {
    const { siteId, lang } = popup._diveAtlasDescription;
    const slot = () => popup.getElement()?.querySelector('.dive-popup-description');
    const known = peekDescription(siteId, lang);
    if (known !== undefined) return render(popup, slot(), known, false);
    loadDescription(siteId, lang).then(description => {
      if (popup.isOpen() && popup._diveAtlasDescription.siteId === siteId && popup._diveAtlasDescription.lang === lang) {
        render(popup, slot(), description, true);
      }
    });
  }
  function render(popup, element, description, late) {
    if (!element || !description || !element.hidden) return;
    element.textContent = description.text;
    element.lang = description.lang;
    element.hidden = false;
    // update() would re-set the content and fire contentupdate again; only re-measure the popup.
    const measure = () => { popup._updateLayout?.(); popup._updatePosition?.(); };
    measure();
    if (late && !root.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.animate?.([{ maxHeight: '0px', opacity: 0 }, { maxHeight: `${element.offsetHeight}px`, opacity: 1 }], 160)
        ?.finished.then(measure).catch(() => {});
    }
  }

  const api = { text, conditionsText, moreText, moreMarkup, titleMarkup, levels, list, listSeparator, ratingText, bestText, unavailableText, peekDescription, loadDescription, mountDescription };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasPopupHeader = api;
})(typeof window === 'object' ? window : globalThis);
