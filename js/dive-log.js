// Dive check-ins: the sites a diver has dived, kept in this browser like saved trips.
// Buttons carrying data-dive-log-site toggle a check-in; every such button on the page
// reflects the current state. The /dive-log/ page reads the same store.
(() => {
  'use strict';
  const KEY = 'diveatlas-dive-log-v1';
  const ID = /^[A-Za-z0-9-]{1,150}$/;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const copy = () => window.DiveAtlasDiveLogCopy;
  const t = key => copy()?.text(document.documentElement.lang || 'en', key) ?? key;
  const listeners = new Set();
  let storageOK = true;

  const short = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const clean = entry => {
    if (!entry || !ID.test(entry.id) || !Number.isFinite(entry.lat) || !Number.isFinite(entry.lng) ||
        Math.abs(entry.lat) > 90 || Math.abs(entry.lng) > 360) return null;
    const name = short(entry.name, 300);
    if (!name) return null;
    const loggedAt = Number.isSafeInteger(entry.loggedAt) && entry.loggedAt > 0 ? entry.loggedAt : Date.now();
    return {
      id: entry.id,
      name,
      lat: entry.lat,
      lng: entry.lng,
      country: short(entry.country, 120),
      region: short(entry.region, 160),
      date: typeof entry.date === 'string' && DATE.test(entry.date) ? entry.date : null,
      loggedAt,
      // The sync clock: the newest change to an entry wins on every device.
      updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt > 0 ? entry.updatedAt : loggedAt
    };
  };

  // owner: the account this browser's log was last synced with (null: never).
  // dirty/tombstones: changes and removals the server has not confirmed yet.
  let entries = [], owner = null, dirty = [], tombstones = [];
  function load(text) {
    const raw = JSON.parse(text || 'null');
    if (raw?.version !== 1 || !Array.isArray(raw.entries)) {
      entries = []; owner = null; dirty = []; tombstones = [];
      return;
    }
    const seen = new Set();
    entries = raw.entries.map(clean).filter(entry => entry && !seen.has(entry.id) && seen.add(entry.id));
    owner = typeof raw.owner === 'string' ? raw.owner : null;
    dirty = Array.isArray(raw.dirty) ? raw.dirty.filter(id => seen.has(id)) : [];
    tombstones = Array.isArray(raw.tombstones)
      ? raw.tombstones.filter(item => ID.test(item?.id || '') && Number.isSafeInteger(item.updatedAt)) : [];
  }
  try {
    load(localStorage.getItem(KEY));
  } catch (error) {
    storageOK = !(error instanceof DOMException);
  }

  function write() {
    try {
      localStorage.setItem(KEY, JSON.stringify({version:1, entries, owner, dirty, tombstones}));
      storageOK = true;
    } catch (_) {
      storageOK = false;
    }
  }

  function notify() {
    updateButtons();
    listeners.forEach(listener => listener(all()));
  }

  // A local change: save, show it, and send it to the account soon.
  function persist(id) {
    if (id && !dirty.includes(id)) dirty.push(id);
    write();
    notify();
    scheduleSync(1500);
  }

  const all = () => entries.map(entry => ({...entry}));
  const has = id => entries.some(entry => entry.id === id);

  function add(entry) {
    const now = Date.now();
    const value = clean({...entry, loggedAt: now, updatedAt: now});
    if (!value || has(value.id)) return false;
    entries.push(value);
    tombstones = tombstones.filter(item => item.id !== value.id);
    persist(value.id);
    return true;
  }

  function remove(id) {
    if (!has(id)) return;
    entries = entries.filter(entry => entry.id !== id);
    dirty = dirty.filter(item => item !== id);
    // Only an account that has seen the check-in needs to hear it is gone.
    if (owner) tombstones = [...tombstones.filter(item => item.id !== id), {id, updatedAt: Date.now()}];
    persist();
  }

  function setDate(id, date) {
    const entry = entries.find(item => item.id === id);
    if (!entry) return;
    entry.date = typeof date === 'string' && DATE.test(date) ? date : null;
    entry.updatedAt = Math.max(Date.now(), entry.updatedAt + 1);
    persist(id);
  }

  // Account sync, the same model as saved trips.
  let user = window.DiveAtlasCurrentUser, syncing = null, syncAgain = false, syncTimer = null, lastSync = 0;
  const signedIn = () => typeof user?.id === 'string' && user.id.length > 0;
  function scheduleSync(delay) {
    clearTimeout(syncTimer);
    if (signedIn()) syncTimer = setTimeout(() => { void sync(); }, delay);
  }
  function uploadBody(replace) {
    // A browser last synced with another account must not upload that account's log.
    if (replace) return [];
    const everything = !owner;
    return [
      ...entries.filter(entry => everything || dirty.includes(entry.id)),
      ...tombstones.map(item => ({id: item.id, updatedAt: item.updatedAt, deleted: true}))
    ];
  }
  function merge(local, server) {
    const byId = new Map(local.map(entry => [entry.id, entry]));
    for (const item of server) {
      const mine = byId.get(item.id);
      if (mine && mine.updatedAt > item.updatedAt) continue;
      if (item.deleted) byId.delete(item.id);
      else {
        const value = clean(item);
        if (value) byId.set(value.id, value);
      }
    }
    return [...byId.values()];
  }
  async function sync() {
    if (!signedIn()) return;
    if (syncing) { syncAgain = true; return syncing; }
    const account = user.id, replace = !!owner && owner !== account;
    const body = uploadBody(replace);
    const sent = new Map(body.map(item => [item.id, item.updatedAt]));
    syncing = (async () => {
      try {
        const response = await fetch('/api/dive-log/sync', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: {'Content-Type': 'application/json', Accept: 'application/json'},
          body: JSON.stringify({entries: body})
        });
        if (!response.ok) throw new Error(`Dive log sync: HTTP ${response.status}`);
        const result = await response.json();
        if (user?.id !== account) return;
        const server = (Array.isArray(result?.entries) ? result.entries : [])
          .filter(item => ID.test(item?.id || '') && Number.isSafeInteger(item.updatedAt));
        entries = merge(replace ? [] : entries, server);
        dirty = dirty.filter(id => { const entry = entries.find(item => item.id === id); return entry && sent.get(id) !== entry.updatedAt; });
        tombstones = tombstones.filter(item => sent.get(item.id) !== item.updatedAt);
        owner = account;
        write();
        notify();
        lastSync = Date.now();
      } catch (_) {
        // Offline, signed out elsewhere or over a limit: changes stay queued locally.
      } finally {
        syncing = null;
        if (syncAgain) { syncAgain = false; scheduleSync(0); }
      }
    })();
    return syncing;
  }
  window.addEventListener('diveatlas:auth-change', event => {
    user = event.detail?.user || null;
    if (signedIn()) void sync();
    notify();
  });
  document.addEventListener('visibilitychange', () => {
    // Pick up check-ins made on another device when the user comes back.
    if (document.visibilityState === 'visible' && Date.now() - lastSync > 30000) void sync();
  });

  const CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // In a map popup's header the toggle is an icon beside bookmark and share:
  // a dive flag bound like a logbook along its left edge, outlined until the
  // site is in the log, then filled in the flag's red.
  const LOGBOOK_FLAG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="4" width="14" height="16" rx="2"/><path d="M8.2 5.2 19.8 18.8" stroke-width="3.8"/><path d="M4.5 8h4M4.5 12h4M4.5 16h4"/></svg>';
  const LOGBOOK_FLAG_ON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="4" width="14" height="16" rx="2" fill="currentColor"/><path d="M8.6 5.6 19.4 18.4" stroke="#fff" stroke-width="5.2"/><path d="M4.5 8h4M4.5 12h4M4.5 16h4" stroke="var(--panel-solid, #fff)" stroke-width="3.6"/><path d="M4.5 8h4M4.5 12h4M4.5 16h4"/></svg>';
  function iconFor(button, on) {
    if (!button.classList.contains('dive-log-toggle--icon')) return CHECK_ICON;
    return on ? LOGBOOK_FLAG_ON_ICON : LOGBOOK_FLAG_ICON;
  }
  function paint(button) {
    const on = has(button.dataset.diveLogSite);
    const label = t(on ? 'on' : 'add');
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('is-logged', on);
    if (button.classList.contains('dive-log-toggle--icon')) button.title = label;
    else button.removeAttribute('title');
    button.innerHTML = `${iconFor(button, on)}<span>${label}</span>`;
  }

  function updateButtons() {
    document.querySelectorAll('[data-dive-log-site]').forEach(paint);
    const menuLink = document.getElementById('diveLogMenuLink');
    if (menuLink) menuLink.textContent = t('menu');
  }

  // Markup for a check-in button, already showing the current state.
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function buttonHtml(site, className = '') {
    // Repainted by paint() when the map moves it into a popup header.
    if (!site || !ID.test(site.id || '')) return '';
    const on = has(site.id);
    const data = {site:site.id, name:site.name, lat:site.lat, lng:site.lng, country:site.country, region:site.region};
    const attributes = Object.entries(data)
      .map(([key, value]) => `data-dive-log-${key}="${escape(value)}"`).join(' ');
    return `<button type="button" class="dive-log-toggle${on ? ' is-logged' : ''}${className ? ` ${escape(className)}` : ''}" ` +
      `aria-pressed="${on}" ${attributes}>${CHECK_ICON}<span>${escape(t(on ? 'on' : 'add'))}</span></button>`;
  }

  let feedbackTimer;
  function feedback(message) {
    let node = document.getElementById('diveLogFeedback');
    if (!node) {
      node = document.createElement('div');
      node.id = 'diveLogFeedback';
      node.className = 'dive-log-feedback';
      node.setAttribute('role', 'status');
      document.body.append(node);
    }
    const text = document.createElement('span');
    text.textContent = message;
    const link = document.createElement('a');
    link.href = '/dive-log/';
    link.textContent = t('view');
    node.replaceChildren(text, link);
    node.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { node.hidden = true; }, 4000);
  }

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-dive-log-site]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const id = button.dataset.diveLogSite;
    if (has(id)) {
      remove(id);
      feedback(t('removed'));
      return;
    }
    const added = add({
      id,
      name: button.dataset.diveLogName,
      lat: Number(button.dataset.diveLogLat),
      lng: Number(button.dataset.diveLogLng),
      country: button.dataset.diveLogCountry,
      region: button.dataset.diveLogRegion
    });
    if (added) window.DiveAtlasAnalytics?.track('content_save', { kind: 'dive-log', surface: entries.length === 1 ? 'first' : 'more' });
    feedback(added && storageOK ? t('added') : t('unavailable'));
  }, true);

  window.addEventListener('diveatlas:language-change', () => updateButtons());
  // Another tab may have changed the log.
  window.addEventListener('storage', event => {
    if (event.key !== KEY) return;
    try { load(event.newValue); } catch (_) { load(null); }
    notify();
  });

  window.DiveAtlasDiveLog = {
    all, has, add, remove, setDate, buttonHtml, sync, paint,
    get syncedAccount() { return signedIn() && owner === user.id; },
    get storageOK() { return storageOK; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  };
  updateButtons();
})();
