// My contributions: the signed-in diver's photo submissions and site suggestions with review state.
(() => {
  'use strict';
  const copy = window.DiveAtlasContributionCopy;
  const root = document.getElementById('myContributions');
  if (!copy || !root) return;

  const RETURN_KEY = 'diveatlas-return-after-sign-in';
  const lang = () => document.documentElement.lang || 'en';
  const t = (key, values) => copy.text(lang(), key, values);
  const status = root.querySelector('[data-contributions-status]');
  const signIn = root.querySelector('[data-contributions-sign-in]');
  const lists = root.querySelector('[data-contributions-lists]');
  let state = {phase:'loading', photos:[], suggestions:[]};

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const formatDate = value => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(copy.language(lang()), {dateStyle:'medium'}).format(date);
  };

  // Same detail link the site uses elsewhere: a readable slug ending in the site's id.
  const siteSlug = name => String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dive-site';
  const siteUrl = photo => `/dive-site.html?id=${encodeURIComponent(`${siteSlug(photo.siteName)}-${photo.siteId}`)}`;

  const statusKey = value => ['pending', 'approved', 'accepted', 'declined'].includes(value) ? value : 'pending';

  function item(name, href, statusValue, sentAt, detail) {
    const li = element('li', 'my-contributions__item');
    const body = element('div', 'my-contributions__body');
    const title = href ? element('a', 'my-contributions__name', name) : element('span', 'my-contributions__name', name);
    if (href) title.href = href;
    body.append(title);
    const meta = [detail, t('sent', {date:formatDate(sentAt)})].filter(Boolean).join(' · ');
    body.append(element('span', 'my-contributions__meta', meta));
    const key = statusKey(statusValue);
    const badge = element('span', `my-contributions__status my-contributions__status--${key}`, t(key));
    badge.dataset.status = key;
    li.append(body, badge);
    return li;
  }

  function section(titleKey, emptyKey, entries) {
    const wrap = element('section', 'my-contributions__section');
    wrap.append(element('h2', '', t(titleKey)));
    if (!entries.length) {
      wrap.append(element('p', 'my-contributions__empty', t(emptyKey)));
      return wrap;
    }
    const list = element('ul', 'my-contributions__list');
    list.append(...entries);
    wrap.append(list);
    return wrap;
  }

  function render() {
    document.title = `${t('title')} | DiveAtlas`;
    root.querySelectorAll('[data-contributions-text]').forEach(node => {
      node.textContent = t(node.dataset.contributionsText);
    });
    status.hidden = !['loading', 'error'].includes(state.phase);
    status.textContent = state.phase === 'error' ? t('error') : t('loading');
    signIn.hidden = state.phase !== 'signed-out';
    lists.hidden = state.phase !== 'ready';
    if (state.phase !== 'ready') return;
    lists.replaceChildren(
      section('photos', 'noPhotos', state.photos.map(photo => item(
        photo.siteName,
        siteUrl(photo),
        photo.status,
        photo.submittedAt
      ))),
      section('suggestions', 'noSuggestions', state.suggestions.map(suggestion => item(
        suggestion.siteName,
        '',
        suggestion.status,
        suggestion.submittedAt,
        suggestion.region
      )))
    );
  }

  async function getJson(url) {
    const response = await fetch(url, {credentials:'same-origin', cache:'no-store', headers:{Accept:'application/json'}});
    if (response.status === 401) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json();
  }

  async function load(user) {
    if (!user) {
      state = {phase:'signed-out', photos:[], suggestions:[]};
      render();
      return;
    }
    state = {phase:'loading', photos:[], suggestions:[]};
    render();
    try {
      const [photos, suggestions] = await Promise.all([
        getJson('/api/site-photo-submissions/mine'),
        getJson('/api/site-suggestions/mine')
      ]);
      if (!photos || !suggestions) {
        state = {phase:'signed-out', photos:[], suggestions:[]};
      } else {
        state = {phase:'ready', photos:photos.photos || [], suggestions:suggestions.suggestions || []};
      }
    } catch {
      state = {phase:'error', photos:[], suggestions:[]};
    }
    render();
  }

  signIn.querySelector('a')?.addEventListener('click', () => {
    try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({path:'/contributions/', at:Date.now()})); } catch (_) {}
  });
  window.addEventListener('diveatlas:auth-change', event => load(event.detail?.user || null));
  window.addEventListener('diveatlas:language-change', render);
  if (window.DiveAtlasCurrentUser !== undefined) load(window.DiveAtlasCurrentUser);
  else render();
})();
