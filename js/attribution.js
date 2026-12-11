// One attribution presentation for every map and image (styles in
// /assets/attribution.css): MapLibre's compact pill, whose (i) button shows or
// hides the credits. Pages that build credits in the browser use create() or
// markup(); generated pages carry the same markup from tools/attribution_markup.py.
(() => {
  'use strict';
  if (window.DiveAtlasAttribution) return;

  // Credits keep provider and licence names in their original wording; only
  // the button's accessible name follows the page language.
  const LABELS = {
    en: 'Toggle attribution',
    zh: '显示或隐藏版权信息',
    'zh-TW': '顯示或隱藏版權資訊',
    ja: '帰属表示の切り替え',
    ko: '저작자 표시 전환',
    fr: 'Afficher ou masquer l’attribution',
    de: 'Quellenangaben ein- oder ausblenden',
    nl: 'Bronvermelding tonen of verbergen',
    it: 'Mostra o nascondi l’attribuzione',
    ru: 'Показать или скрыть атрибуцию',
    pt: 'Mostrar ou ocultar a atribuição',
    es: 'Mostrar u ocultar la atribución',
    sv: 'Visa eller dölj källhänvisning',
    no: 'Vis eller skjul kildehenvisning',
    id: 'Tampilkan atau sembunyikan atribusi'
  };
  const PILL = 'attribution-pill';
  const TOGGLE = 'attribution-pill__toggle';
  const INNER = 'attribution-pill__inner';

  function label(lang = document.documentElement.lang) {
    const value = String(lang || 'en');
    if (/^zh-(tw|hk|mo|hant)/i.test(value)) return LABELS['zh-TW'];
    return LABELS[value] || LABELS[value.split('-')[0].toLowerCase()] || LABELS.en;
  }

  function escapeAttribute(value) {
    return String(value).replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
  }

  // innerHtml must already be safe markup; callers escape record text.
  function markup(innerHtml, {open = true, className = ''} = {}) {
    const text = escapeAttribute(label());
    return `<details class="${PILL}${className ? ` ${escapeAttribute(className)}` : ''}"${open ? ' open' : ''}>` +
      `<summary class="${TOGGLE}" title="${text}" aria-label="${text}"></summary>` +
      `<span class="${INNER}">${innerHtml}</span></details>`;
  }

  function create({open = true, className = '', content = []} = {}) {
    const root = document.createElement('details');
    root.className = className ? `${PILL} ${className}` : PILL;
    root.open = Boolean(open);
    const toggle = document.createElement('summary');
    toggle.className = TOGGLE;
    toggle.title = label();
    toggle.setAttribute('aria-label', label());
    const inner = document.createElement('span');
    inner.className = INNER;
    inner.append(...[].concat(content).filter(item => item != null));
    root.append(toggle, inner);
    return root;
  }

  // The element that holds the credits inside a host, adding a pill when the
  // host is still a plain credit box.
  function inner(host, options = {}) {
    if (!host) return null;
    if (host.classList.contains(PILL)) return host.querySelector(`:scope > .${INNER}`);
    const existing = host.querySelector(`:scope > .${PILL} > .${INNER}`);
    if (existing) return existing;
    const pill = create({...options, content: [...host.childNodes]});
    host.classList.add('attribution-pill-host');
    host.append(pill);
    return pill.querySelector(`.${INNER}`);
  }

  // Replace the credits in a host; an empty credit hides the host.
  function render(host, content, options = {}) {
    if (!host) return null;
    const target = inner(host, options);
    const nodes = [].concat(content).filter(item => item != null && item !== '');
    target.replaceChildren(...nodes);
    if (!host.classList.contains(PILL)) host.hidden = !target.textContent.trim();
    return target;
  }

  // Like MapLibre, a map's credits fold away the first time someone moves the
  // map; after that the (i) button alone decides.
  function collapseOnce(pill, target, eventName = 'dragstart') {
    if (!pill || !target) return;
    const close = () => { pill.open = false; };
    if (typeof target.once === 'function') target.once(eventName, close);
    else target.addEventListener(eventName, close, {once: true, passive: true});
  }

  // In a frame 640px wide or less (MapLibre's compact width) a pill starts
  // folded, so the credits do not cover a phone-sized picture. A frame that is
  // not laid out yet (hidden) is left for a later call, and a pill is fitted
  // only once, so a reader's own choice stays.
  function fit(pill, frame = pill?.parentElement, narrow = 640) {
    if (!pill || !frame || pill.dataset.attributionFitted) return;
    const width = frame.getBoundingClientRect().width;
    if (!width) return;
    pill.dataset.attributionFitted = 'true';
    if (width <= narrow) pill.open = false;
  }

  function fitAll(scope = document) {
    scope.querySelectorAll?.(`.${PILL}`).forEach(pill => fit(pill));
  }

  function relabel(scope = document) {
    const text = label();
    scope.querySelectorAll?.(`.${TOGGLE}`).forEach(toggle => {
      toggle.title = text;
      toggle.setAttribute('aria-label', text);
    });
  }

  window.DiveAtlasAttribution = Object.freeze({label, markup, create, inner, render, fit, fitAll, collapseOnce, relabel});
  window.addEventListener('diveatlas:language-change', () => relabel());
  const start = () => { relabel(); fitAll(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
  else start();
})();
