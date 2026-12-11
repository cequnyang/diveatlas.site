// One attribution presentation for every map and image (styles in
// /assets/attribution.css): MapLibre's compact pill, whose (i) button shows or
// hides the credits. Every pill starts folded to the button. Pages that build credits in the browser use create() or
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
  function markup(innerHtml, {open = false, className = ''} = {}) {
    const text = escapeAttribute(label());
    return `<details class="${PILL}${className ? ` ${escapeAttribute(className)}` : ''}"${open ? ' open' : ''}>` +
      `<summary class="${TOGGLE}" title="${text}" aria-label="${text}"></summary>` +
      `<span class="${INNER}">${innerHtml}</span></details>`;
  }

  function create({open = false, className = '', content = []} = {}) {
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

  function relabel(scope = document) {
    const text = label();
    scope.querySelectorAll?.(`.${TOGGLE}`).forEach(toggle => {
      toggle.title = text;
      toggle.setAttribute('aria-label', text);
    });
  }

  window.DiveAtlasAttribution = Object.freeze({label, markup, create, inner, render, relabel});
  window.addEventListener('diveatlas:language-change', () => relabel());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => relabel(), {once: true});
  else relabel();
})();
