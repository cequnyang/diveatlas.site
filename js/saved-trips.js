(() => {
  'use strict';
  const KEY = 'diveatlas-saved-trips-v1';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // The same share icon and .top-menu-share button style as the header and site popups.
  const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15V3m0 0L7 8m5-5 5 5M3 14v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"></path></svg>';
  const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 19h16"></path></svg>';
  const GPX_SCRIPT = '/js/trip-gpx.js?v=1';
  const validSite = site => site && typeof site.id === 'string' && site.id.length <= 150 && typeof site.name === 'string' && site.name.length <= 300 && Number.isFinite(site.lat) && Math.abs(site.lat) <= 90 && Number.isFinite(site.lng) && Math.abs(site.lng) <= 180;
  // The map page's share dialog close icon; pages without it use the same glyph.
  const closeIcon = () => document.getElementById('shareCloseButton')?.innerHTML ??
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>';
  window.DiveAtlasSavedTrips = { mount(adapter) {
    if (document.getElementById('savedTripsPanel')) return;
    const locale = () => document.documentElement.lang || 'en';
    const tr = (key, values) => window.DiveAtlasTripCopy.text(locale(), key, values);
    const reminderMonth = trip => new Intl.DateTimeFormat(locale(), {month:'long'}).format(new Date(2020, trip.month - 1, 1));
    const count = (total, short = false) => window.DiveAtlasTripCopy.count(locale(), total, short);
    const cloud = window.DiveAtlasTripCloud;
    // undefined until the session check answers; null when signed out.
    let user = window.DiveAtlasCurrentUser, sharedView = null;
    const RESUME_SHARE_KEY = 'diveatlas-resume-trip-share';

    // owner: account the local trips were last synced with (null: never).
    // dirty/tombstones: edits and deletions not yet confirmed by the server.
    // shares: links created in this browser, with anonymous delete tokens.
    let data = { version:1, active:null, trips:[], owner:null, dirty:[], tombstones:[], shares:[] }, storageOK = true, pending = null, origin = null, timer, restoring = false, monthWheel, selectionFeedback = null, pendingContext = null, lastFeedback = null, pendingExample = null, acceptedExample = null;
    const validReminder = r => Boolean(r) && typeof r === 'object' && typeof r.lang === 'string' && Array.isArray(r.sites);
    const cleanTrip = t => ({ reminder:validReminder(t.reminder) ? t.reminder : null, id:t.id, name:t.name, month:Number.isInteger(t.month) && t.month >= 1 && t.month <= 12 ? t.month : null, sites:t.sites.filter(validSite), context:typeof t.context === 'string' && t.context.length <= 6000 ? t.context : null, updatedAt:Number.isSafeInteger(t.updatedAt) && t.updatedAt > 0 ? t.updatedAt : 1 });
    const tripShape = t => t && typeof t.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(t.id) && typeof t.name === 'string' && t.name.length <= 70 && Array.isArray(t.sites);
    try {
      const stored = localStorage.getItem(KEY);
      let raw;
      try { raw = JSON.parse(stored); } catch (_) { /* Ignore damaged data without treating writable storage as unavailable. */ }
      if (raw?.version === 1 && Array.isArray(raw.trips)) {
        data.trips = raw.trips.filter(tripShape).map(cleanTrip);
        data.active = data.trips.some(t => t.id === raw.active) ? raw.active : data.trips[0]?.id || null;
        data.owner = typeof raw.owner === 'string' ? raw.owner : null;
        data.dirty = Array.isArray(raw.dirty) ? raw.dirty.filter(id => data.trips.some(t => t.id === id)) : [];
        data.tombstones = Array.isArray(raw.tombstones) ? raw.tombstones.filter(t => typeof t?.id === 'string' && Number.isSafeInteger(t.updatedAt)) : [];
        data.shares = Array.isArray(raw.shares) ? raw.shares.filter(s => cloud?.isShareId(s?.id) && typeof s.url === 'string') : [];
      }
    } catch (_) { storageOK = false; }
    // Trips are stored in creation order, including records saved before this UI.
    const newestTrips = () => [...data.trips].reverse();
    let tripTrigger, tripMenuIndex = 0, tripHandleInteraction, siteListObserver;
    const tripSurface = document.createElement('div');
    tripSurface.id = 'savedTripsMenu'; tripSurface.className = 'dive-search-results saved-trips-menu';
    const tripScroll = document.createElement('div');
    tripScroll.className = 'dive-search-results-scroll'; tripScroll.setAttribute('role','listbox'); tripScroll.setAttribute('aria-label',tr('savedTrips'));
    tripSurface.append(tripScroll); document.body.append(tripSurface);
    const tripMenu = window.DiveAtlasSearchResultsMenu.create({
      surface:tripSurface, scroll:tripScroll, getInput:() => tripTrigger,
      onSelect:index => { const trip = newestTrips()[index]; if (!trip) return; remember(); data.active = trip.id; persist(); render(); tripTrigger.focus(); },
      onLoadMore:() => {}
    });
    const tripHandle = document.createElement('button');
    tripHandle.type = 'button'; tripHandle.className = 'dive-search-results-handle';
    tripHandle.setAttribute('aria-label',tr('handleUp'));
    tripHandle.title = tr('swipeUp');
    tripSurface.append(tripHandle);
    tripHandleInteraction = tripMenu.bindMobileHandle({
      resultsHandle:tripHandle,
      onDismiss:() => { dismissTripMenu(); tripTrigger?.focus({preventScroll:true}); }
    });
    tripSurface.querySelector('.dive-search-modes').hidden = true;
    tripSurface.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismissTripMenu(); tripTrigger?.focus(); }
    });
    function dismissTripMenu() { tripHandleInteraction?.cancel(); tripSurface.classList.remove('visible'); tripTrigger?.setAttribute('aria-expanded','false'); }
    function positionTripMenu() {
      if (!tripSurface.classList.contains('visible') || !tripTrigger?.isConnected) return;
      const topBoundary = (document.getElementById('topMenuBar')?.getBoundingClientRect().bottom || 0) + 8;
      tripMenu.position({anchor:tripTrigger,inline:true,fitContent:true,topBoundary});
      const direction = tripSurface.dataset.placement === 'above' ? 'down' : 'up';
      tripHandle.setAttribute('aria-label', tr(direction === 'down' ? 'handleDown' : 'handleUp'));
      tripHandle.title = tr(direction === 'down' ? 'swipeDown' : 'swipeUp');
    }
    function openTripMenu() {
      monthWheel?.close(); tripSurface.classList.add('visible'); tripTrigger.setAttribute('aria-expanded','true');
      const trips = newestTrips();
      tripMenuIndex = Math.max(0,trips.findIndex(t => t.id === data.active));
      tripMenu.render({items:trips.map(t => ({name:t.name,meta:count(t.sites.length)})),total:data.trips.length,query:'',activeIndex:tripMenuIndex});
      tripScroll.querySelectorAll('.dive-search-result').forEach((item,index) => {
        const trip = trips[index];
        const row = document.createElement('div'); row.className = 'saved-trips-row';
        item.before(row); row.append(item); item.classList.add('saved-trips-site');
        // The menu's glass thumb chooses the row it is let go over.
        row.addEventListener('click', event => { if (event.target === row) item.click(); });
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'tutorial-close';
        remove.setAttribute('aria-label', tr('deleteTrip',{name:trip.name})); remove.dataset.deleteTrip = trip.id; remove.title = tr('deleteTrip',{name:trip.name});
        remove.onclick = event => {
          event.preventDefault(); event.stopPropagation();
          confirmDeleteTrip(trip, index);
        };
        row.append(remove);
      });
      positionTripMenu();
    }
    function confirmDeleteTrip(trip, index) {
      // Keep confirmation in the same menu row as the delete target, without
      // moving the user's pointer/focus to a separate page-centered modal.
      if (tripScroll.querySelector('.saved-trips-delete-confirm')) openTripMenu();
      const row = tripScroll.querySelectorAll('.saved-trips-row')[index];
      if (!row) return;
      const confirmation = document.createElement('div');
      confirmation.className = 'saved-trips-delete-confirm'; confirmation.dataset.tripId = trip.id;
      confirmation.setAttribute('role','dialog');
      confirmation.setAttribute('aria-modal','false');
      confirmation.setAttribute('aria-label',tr('deleteTitle'));
      confirmation.innerHTML = `<p class="site-suggestion-copy">${escape(tr('confirmDelete',{name:trip.name,sites:count(trip.sites.length,true)}))}</p><div class="site-suggestion-actions"><button class="contact-button contact-button-secondary" type="button" data-cancel>${escape(tr('cancel'))}</button><button class="contact-button contact-button-primary" type="button" data-confirm>${escape(tr('delete'))}</button></div>`;
      row.replaceChildren(confirmation);
      const cancel = () => {
        openTripMenu();
        [...tripScroll.querySelectorAll('button[data-delete-trip]')][index]?.focus();
      };
      confirmation.querySelector('[data-cancel]').onclick = event => { event.stopPropagation(); cancel(); };
      confirmation.querySelector('[data-confirm]').onclick = event => {
        event.stopPropagation();
        remember();
        data.trips = data.trips.filter(candidate => candidate.id !== trip.id);
        if (data.active === trip.id) data.active = newestTrips()[Math.min(index,data.trips.length - 1)]?.id || null;
        persist(); render(); updateButtons();
        if (data.trips.length) { openTripMenu(); tripScroll.querySelector('button[data-delete-trip]')?.focus(); }
        else panel.querySelector(window.matchMedia('(max-width:720px)').matches ? '.diveatlas-mobile-sheet-handle' : '[data-close]').focus();
        announce({key:'deleted',values:{name:trip.name}},false);
      };
      confirmation.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
      });
      positionTripMenu();
      confirmation.scrollIntoView({block:'nearest'});
      confirmation.querySelector('[data-cancel]').focus({preventScroll:true});
    }
    document.addEventListener('pointerdown',event => { if (!tripSurface.contains(event.target) && !tripTrigger?.contains(event.target)) dismissTripMenu(); });
    window.addEventListener('resize',positionTripMenu);
    document.addEventListener('scroll',positionTripMenu,true);
    const nameKey = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    const active = () => data.trips.find(t => t.id === data.active);
    const write = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); storageOK = true; } catch (_) { storageOK = false; } };
    // persist() is called after every edit. Comparing each trip with its last
    // known content finds what changed without tracking every edit site.
    const fingerprint = t => JSON.stringify([t.name, t.month, t.sites, t.context, t.reminder || null]);
    let known = new Map();
    const adopt = () => { known = new Map(data.trips.map(t => [t.id, fingerprint(t)])); };
    adopt();
    const persist = () => {
      const now = Date.now(), ids = new Set();
      let changed = false;
      for (const trip of data.trips) {
        ids.add(trip.id);
        const print = fingerprint(trip);
        if (known.get(trip.id) === print) continue;
        known.set(trip.id, print);
        trip.updatedAt = Math.max(now, (trip.updatedAt || 0) + 1);
        if (!data.dirty.includes(trip.id)) data.dirty.push(trip.id);
        changed = true;
      }
      for (const id of [...known.keys()]) {
        if (ids.has(id)) continue;
        known.delete(id);
        data.dirty = data.dirty.filter(item => item !== id);
        // Only an account that has seen the trip needs to hear it is gone.
        if (data.owner) data.tombstones.push({id, updatedAt:now});
        changed = true;
      }
      write();
      if (changed) scheduleSync(1500);
      refreshReminders();
    };
    // A reminder's condition summary covers the trip month and first sites
    // it was worked out from; redo it once after either changes.
    let reminderRefresh = null;
    const failedReminders = new Set();
    function refreshReminders() {
      const helper = window.DiveAtlasTripReminder;
      if (reminderRefresh || !helper) return;
      const trip = data.trips.find(t => t.reminder && t.month && t.sites.length && t.reminder.key !== helper.key(t) && !failedReminders.has(t.id + helper.key(t)));
      if (!trip) return;
      const key = helper.key(trip);
      reminderRefresh = helper.summarize(trip).then(summary => {
        if (!trip.reminder || !data.trips.includes(trip) || helper.key(trip) !== key) return;
        trip.reminder = summary;
        reminderRefresh = null;
        persist();
      }).catch(() => { failedReminders.add(trip.id + key); }).finally(() => { reminderRefresh = null; });
    }
    let syncing = null, syncAgain = false, syncTimer = null, lastSync = 0;
    const signedIn = () => typeof user?.id === 'string' && user.id.length > 0;
    function scheduleSync(delay) {
      clearTimeout(syncTimer);
      if (signedIn() && cloud) syncTimer = setTimeout(() => { void sync(); }, delay);
    }
    function uploadBody(replace) {
      // A browser last synced with another account must not upload that
      // account's trips; it takes this account's trips instead.
      if (replace) return [];
      const all = !data.owner;
      return [
        ...data.trips.filter(t => all || data.dirty.includes(t.id)).map(cloud.forUpload),
        ...data.tombstones.map(t => ({id:t.id, updatedAt:t.updatedAt, deleted:true}))
      ];
    }
    async function sync() {
      if (!signedIn() || !cloud) return;
      if (syncing) { syncAgain = true; return syncing; }
      const account = user.id, replace = !!data.owner && data.owner !== account;
      const trips = uploadBody(replace);
      const sentVersions = new Map(trips.map(t => [t.id, t.updatedAt]));
      syncing = (async () => {
        try {
          const result = await cloud.sync(trips);
          if (user?.id !== account) return;
          const serverTrips = (Array.isArray(result?.trips) ? result.trips : []).filter(t => t.deleted === true ? typeof t.id === 'string' && Number.isSafeInteger(t.updatedAt) : tripShape(t) && Number.isSafeInteger(t.updatedAt));
          const merged = cloud.merge(replace ? [] : data.trips, serverTrips.map(t => t.deleted ? t : {...cleanTrip(t), updatedAt:t.updatedAt}));
          const before = fingerprintAll();
          data.trips = merged;
          data.dirty = data.dirty.filter(id => { const trip = data.trips.find(t => t.id === id); return trip && sentVersions.get(id) !== trip.updatedAt; });
          data.tombstones = data.tombstones.filter(t => sentVersions.get(t.id) !== t.updatedAt);
          if (replace) data.shares = [];
          data.owner = account;
          if (!data.trips.some(t => t.id === data.active)) data.active = newestTrips()[0]?.id || null;
          adopt(); write(); lastSync = Date.now();
          if (before !== fingerprintAll()) refreshAfterSync();
        } catch (_) {
          // Offline, signed out elsewhere or over a limit: edits stay queued
          // locally and the next change, focus or sign-in tries again.
        } finally {
          syncing = null;
          if (syncAgain) { syncAgain = false; scheduleSync(0); }
        }
      })();
      return syncing;
    }
    const fingerprintAll = () => JSON.stringify(data.trips.map(t => [t.id, fingerprint(t)]));
    function refreshAfterSync() {
      updateButtons();
      // Do not rebuild under an open picker, month wheel or dialog.
      if (!panel.hidden && !sharedView && !dialog.open && !tripSurface.classList.contains('visible') && (!monthWheel || monthWheel.panel.hidden)) render();
    }
    window.addEventListener('diveatlas:auth-change', event => {
      user = event.detail?.user || null;
      if (signedIn()) void sync();
      if (!panel.hidden && !sharedView) render();
      if (dialog.open && shareState && !shareState.busy) renderShare();
    });
    document.addEventListener('visibilitychange', () => {
      // Pick up edits made on another device when the user comes back.
      if (document.visibilityState === 'visible' && Date.now() - lastSync > 30000) void sync();
      else if (document.visibilityState === 'hidden' && signedIn() && data.owner === user.id && (data.dirty.length || data.tombstones.length)) {
        // Keepalive lets a pending edit reach the server as the tab closes.
        const trips = uploadBody(false);
        if (JSON.stringify(trips).length < 60000) cloud.sync(trips, {keepalive:true}).catch(() => {});
      }
    });
    const button = document.getElementById('savedTripsButton') || document.createElement('button');
    button.id = 'savedTripsButton'; button.type = 'button'; button.className = 'top-menu-share saved-trips-trigger';
    button.setAttribute('aria-label',tr('myTrips')); button.title = tr('myTrips');
    if (!button.querySelector('svg')) button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4Z" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/></svg>';
    button.setAttribute('aria-controls','savedTripsPanel'); button.setAttribute('aria-expanded','false');
    if (!button.isConnected) document.querySelector('.top-menu-controls').prepend(button);
    // Count badge: "trips | sites" once there is more than one trip, otherwise
    // just the unique saved-site count. The accessible name carries both
    // numbers, so the visual badge is hidden from assistive tech.
    const badge = button.querySelector('.saved-trips-count') || document.createElement('span');
    badge.className = 'saved-trips-count'; badge.setAttribute('aria-hidden','true');
    if (!badge.querySelector('.saved-trips-count-sites')) badge.innerHTML = '<span class="saved-trips-count-trips"></span><span class="saved-trips-count-sites"></span>';
    if (!badge.isConnected) button.append(badge);
    const badgeTrips = badge.querySelector('.saved-trips-count-trips'), badgeSites = badge.querySelector('.saved-trips-count-sites');
    const cap = n => n > 99 ? '99+' : String(n);
    // updateButtons runs from a body MutationObserver; only write on change so
    // updating the badge cannot retrigger that observer indefinitely.
    const put = (node, key, value) => { if (node[key] !== value) node[key] = value; };
    function updateCount() {
      const trips = data.trips.length;
      const sites = new Set(data.trips.flatMap(t => t.sites.map(s => s.id))).size;
      const split = trips > 1;
      put(badge, 'hidden', !(split || sites));
      put(badgeTrips, 'hidden', !split);
      put(badgeTrips, 'textContent', cap(trips));
      put(badgeSites, 'textContent', cap(sites));
      // The two-part badge is wider than the 40px button; widen the button so
      // the badge stays inside it instead of covering the next header control.
      if (button.classList.contains('has-trip-split') !== split) button.classList.toggle('has-trip-split', split);
      // The tooltip stays the plain name; the accessible name adds the counts.
      const parts = [tr('myTrips')];
      if (split) parts.push(window.DiveAtlasTripCopy.trips(locale(), trips));
      if (split || sites) parts.push(count(sites));
      const label = parts.join(' · ');
      if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label',label);
    }
    const panel = document.createElement('aside'); panel.id = 'savedTripsPanel'; panel.className = 'saved-trips-panel tutorial-dialog'; panel.hidden = true; panel.setAttribute('aria-label',tr('savedSites'));
    const dialog = document.createElement('dialog'); dialog.className = 'saved-trips-dialog site-suggestion-dialog share-dialog'; dialog.setAttribute('aria-labelledby','savedTripsDialogTitle');
    const feedback = document.createElement('div'); feedback.className = 'saved-trips-feedback'; feedback.hidden = true;
    document.body.append(panel, dialog, feedback);
    const localCopy = () => tr(!storageOK ? 'unavailable' : signedIn() ? 'synced' : 'local');
    function announce(message, action) {
      lastFeedback = {message, action};
      const text = typeof message === 'string' ? message : tr(message.key, message.values) + (!storageOK ? ' ' + tr('unavailable') : '');
      clearTimeout(timer);
      // A native dialog's backdrop covers body-level toasts. Keep feedback in
      // its owning modal until dismissal, then use the ordinary map toast.
      const inlineFeedback = dialog.open && dialog.querySelector('[data-feedback]');
      if (inlineFeedback) {
        feedback.hidden = true;
        const copy = typeof message === 'object' && message.key === 'saved' ? tr('added',message.values) + (!storageOK ? ' ' + tr('unavailable') : '') : text;
        inlineFeedback.querySelector('[data-feedback-copy]').textContent = copy;
        inlineFeedback.title = copy;
        inlineFeedback.classList.add('has-feedback');
        return;
      }
      feedback.replaceChildren(); const copy = document.createElement('span'); copy.setAttribute('role','status'); copy.textContent = text; feedback.append(copy);
      if (action) { const link = document.createElement('button'); link.className = 'contact-button contact-button-secondary'; link.textContent = tr('viewSites'); link.onclick = () => { feedback.hidden = true; open(false); }; feedback.append(link); }
      feedback.hidden = false; timer = setTimeout(() => { feedback.hidden = true; }, 7000);
    }
    function remember() { if (!restoring && !panel.hidden && active()) { active().context = adapter.capture(); persist(); } }
    function close(restoreFocus = true, keepShared = false) {
      if (panel.hidden) return;
      dismissTripMenu(); monthWheel?.close(); remember();
      const finish = () => {
        adapter.resetSheet(panel); panel.hidden = true;
        if (sharedView && !keepShared) leaveSharedView();
        button.setAttribute('aria-expanded','false');
        if (restoreFocus) button.focus();
      };
      adapter.exitSheet(panel, finish);
    }
    function open(restore = false) {
      adapter.resetSheet(panel);
      if (restore && active()?.context) adapter.restore(active().context);
      feedback.hidden = true; adapter.prepareOverlay({tripPanel:true}); panel.hidden = false; button.setAttribute('aria-expanded','true'); render(); panel.querySelector(window.matchMedia('(max-width:720px)').matches ? '.diveatlas-mobile-sheet-handle' : '[data-close]').focus();
      adapter.enterSheet(panel);
      const openedTrip = data.active;
      void adapter.loadSites().then(() => {
        if (!panel.hidden && data.active === openedTrip && !tripSurface.classList.contains('visible') && (!monthWheel || monthWheel.panel.hidden)) render();
      }).catch(() => {});
    }
    function siteMeta(site) { return [site.location, adapter.depth(site)].filter(Boolean).join(' · '); }
    function siteCopy(site, meta = siteMeta(site)) {
      return `<span class="dive-search-result-copy"><span class="dive-search-result-name"><span class="dive-search-result-title">${escape(site.name)}</span></span>${meta ? `<span class="dive-search-result-meta">${escape(meta)}</span>` : ''}</span>`;
    }
    function fitSiteList() {
      siteListObserver?.disconnect();
      const siteList = panel.querySelector('.saved-trips-site-list');
      if (!siteList) return;
      // Measure actual shared row geometry so font/unit changes preserve the
      // five-item limit without introducing a second row-size definition.
      const rows = [...siteList.children].slice(0, 5);
      const limitHeight = () => { siteList.style.maxHeight = `${rows.reduce((height,row) => height + row.getBoundingClientRect().height, 0)}px`; };
      siteListObserver = new ResizeObserver(limitHeight);
      rows.forEach(row => siteListObserver.observe(row));
      limitHeight();
    }
    // Download the trip's sites as GPX waypoints for map and GPS apps.
    const exportMarkup = () => `<button class="saved-trips-export" type="button" data-export-gpx title="${escape(tr('exportGpxHint'))}">${DOWNLOAD_ICON}<span>${escape(tr('exportGpx'))}</span></button>`;
    let gpxScript;
    function bindExport(trip) {
      const button = panel.querySelector('[data-export-gpx]');
      if (!button) return;
      button.onclick = async () => {
        try {
          if (!window.DiveAtlasTripGpx) {
            gpxScript ||= new Promise((resolve, reject) => {
              const script = Object.assign(document.createElement('script'), {src:GPX_SCRIPT, async:true});
              script.onload = resolve;
              script.onerror = () => { gpxScript = null; reject(new Error('GPX script did not load')); };
              document.head.append(script);
            });
            await gpxScript;
          }
          window.DiveAtlasTripGpx.download(trip);
          window.DiveAtlasAnalytics?.track('content_save', { kind: 'gpx', surface: sharedView ? 'shared' : 'own' });
        } catch (_) { announce({key:'exportFailed'}, false); }
      };
    }
    function render() {
      dismissTripMenu();
      monthWheel?.destroy();
      monthWheel = null;
      if (sharedView) { renderShared(); return; }
      const trip = active();
      const content = trip ? `<label>${escape(tr('trip'))}<span class="temperature-select-hit-area"><button class="map-welcome-language saved-trips-picker" type="button" aria-label="${escape(tr('chooseTrip'))}" aria-haspopup="listbox" aria-expanded="false" aria-controls="savedTripsMenu">${escape(trip.name)}</button></span></label>
        <label>${escape(tr('month'))}<span class="temperature-select-hit-area saved-trips-month-picker"><select id="savedTripMonth" aria-label="${escape(tr('month'))}"><option value="">${escape(tr('undecided'))}</option>${Array.from({length:12},(_,i) => `<option value="${i+1}"${trip.month === i+1 ? ' selected' : ''}>${new Intl.DateTimeFormat(locale(),{month:'long'}).format(new Date(2020,i,1))}</option>`).join('')}</select></span></label>
        ${cloud ? `<div class="saved-trips-reminder" data-reminder-row${trip.month && trip.sites.length ? '' : ' hidden'}>${signedIn()
          ? `<label><input type="checkbox" data-remind${trip.reminder ? ' checked' : ''}><span>${escape(tr('remind'))}</span></label><p class="saved-trips-reminder-status" data-remind-status role="status">${trip.reminder ? escape(tr('remindOn', {month:reminderMonth(trip)})) : ''}</p>`
          : `<p class="saved-trips-reminder-status">${escape(tr('remindSignIn'))} <a href="/api/auth/google">${escape(tr('signIn'))}</a></p>`}</div>` : ''}
        <div class="map-welcome-navigation" hidden><button class="tutorial-button primary tutorial-cta saved-trips-resume" data-resume type="button">${escape(tr('resume'))}</button></div><h3>${escape(count(trip.sites.length))}</h3>
        ${trip.sites.length ? `<div class="saved-trips-site-list" role="region" aria-label="${escape(tr('savedSites'))}" tabindex="0">${trip.sites.map((site,index) => `<div class="dive-search-result saved-trips-row"><button type="button" class="saved-trips-site" data-site="${index}" title="${escape(tr('showMap'))}">${siteCopy(site)}</button><button class="tutorial-close" type="button" data-remove="${index}" aria-label="${escape(tr('remove',{name:site.name}))}" title="${escape(tr('remove',{name:site.name}))}"></button></div>`).join('')}</div>${exportMarkup()}` : `<p class="saved-trips-empty">${escape(tr('noSites'))}</p>`}` :
        `<div class="saved-trips-empty saved-trips-first"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg><h3>${escape(tr('noTrips'))}</h3><p>${escape(tr('startTrip'))}</p><div class="map-welcome-navigation"><button class="tutorial-button primary tutorial-cta" type="button" data-explore>${escape(tr('explore'))}</button></div></div>`;
      panel.innerHTML = `<button class="diveatlas-mobile-sheet-handle" type="button" aria-label="${escape(tr('hideSheet'))}" title="${escape(tr('swipeDown'))}"></button><div class="saved-trips-heading"><h2 class="tutorial-title">${escape(tr('myTrips'))}</h2>${trip && cloud ? `<button class="top-menu-share saved-trips-share-button" type="button" data-share aria-label="${escape(tr('share'))}" title="${escape(tr(trip.sites.length ? 'share' : 'shareEmpty'))}"${trip.sites.length ? '' : ' disabled'}>${SHARE_ICON}</button>` : ''}<button class="tutorial-close" type="button" data-close aria-label="${escape(tr('closeSites'))}" title="${escape(tr('closeSites'))}"></button></div>${content}<p class="saved-trips-local">${escape(localCopy())}</p>`;
      fitSiteList();
      panel.querySelector('[data-close]').onclick = () => close();
      adapter.bindSheetDrag(panel.querySelector('.diveatlas-mobile-sheet-handle'), panel, close);
      if (!trip) { panel.querySelector('[data-explore]').onclick = () => close(); return; }
      const shareButton = panel.querySelector('[data-share]');
      if (shareButton) shareButton.onclick = () => openShare(trip, shareButton);
      bindExport(trip);
      tripTrigger = panel.querySelector('.saved-trips-picker');
      tripTrigger.value = '';
      tripTrigger.onclick = () => tripSurface.classList.contains('visible') ? dismissTripMenu() : openTripMenu();
      tripTrigger.onkeydown = event => {
        if (event.key === 'Escape' && tripSurface.classList.contains('visible')) { event.preventDefault(); event.stopPropagation(); dismissTripMenu(); return; }
        if (!tripSurface.classList.contains('visible') && ['ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); openTripMenu(); return; }
        if (tripSurface.classList.contains('visible')) tripMenu.keydown(event,{activeIndex:tripMenuIndex,visibleCount:data.trips.length,total:data.trips.length,setActive:index => { tripMenuIndex=tripMenu.setActive(index); },open:() => {},dismiss:dismissTripMenu});
      };
      const reminderRow = panel.querySelector('[data-reminder-row]'), remind = panel.querySelector('[data-remind]'), remindStatus = panel.querySelector('[data-remind-status]');
      panel.querySelector('#savedTripMonth').onchange = event => {
        trip.month = Number(event.target.value) || null; persist();
        if (reminderRow) reminderRow.hidden = !(trip.month && trip.sites.length);
        if (remindStatus && trip.reminder && trip.month) remindStatus.textContent = tr('remindOn', {month:reminderMonth(trip)});
      };
      if (remind) remind.onchange = async () => {
        if (!remind.checked) { trip.reminder = null; persist(); remindStatus.textContent = ''; return; }
        remind.disabled = true; remindStatus.textContent = tr('remindWorking');
        try {
          const summary = await window.DiveAtlasTripReminder.summarize(trip);
          // A sync during the wait may have replaced the trip object.
          const current = data.trips.find(t => t.id === trip.id);
          if (current) { current.reminder = summary; persist(); }
          remindStatus.textContent = tr('remindOn', {month:reminderMonth(trip)});
          window.DiveAtlasAnalytics?.track('trip_reminder', {kind:'on'});
        } catch (_) {
          remind.checked = false; remindStatus.textContent = tr('remindFailed');
        } finally { remind.disabled = false; }
      };
      monthWheel = adapter.monthWheel(panel.querySelector('#savedTripMonth'));
      panel.querySelector('[data-resume]').onclick = () => {
        const context = trip.context;
        // Restore emits ordinary map events. Do not let a partially applied
        // state overwrite the saved resume point while those events fire.
        restoring = true;
        try { if (context) adapter.restore(context); close(); } finally { restoring = false; }
      };
      panel.querySelectorAll('[data-site]').forEach(node => { node.onclick = async () => { const site = trip.sites[Number(node.dataset.site)]; close(); await adapter.focus(site); trip.context = adapter.capture(site.id); persist(); }; });
      panel.querySelectorAll('[data-remove]').forEach(node => { node.onclick = () => { trip.sites.splice(Number(node.dataset.remove),1); persist(); render(); panel.querySelector(window.matchMedia('(max-width:720px)').matches ? '.diveatlas-mobile-sheet-handle' : '[data-close]').focus(); updateButtons(); }; });
    }
    function updateButtons() {
      updateCount();
      document.querySelectorAll('[data-save-trip-site]').forEach(node => {
        const saved = data.trips.some(t => t.sites.some(s => s.id === node.dataset.saveTripSite));
        const label = saved ? tr('chooseTrip') : tr('saveTitle');
        node.setAttribute('aria-label', label);
        node.title = label;
        node.classList.toggle('is-saved', saved);
      });
    }
    function save(id, keepOpen = false) {
      const trip = data.trips.find(t => t.id === id); if (!trip || !pending) return;
      const exists = trip.sites.some(s => s.id === pending.id);
      if (exists && keepOpen) trip.sites = trip.sites.filter(site => site.id !== pending.id);
      else if (!exists) trip.sites.push(pending);
      data.active = id;
      if (!exists) trip.context = pendingContext || adapter.capture(pending.id);
      persist(); updateButtons(); if (!panel.hidden) render();
      if (!exists) window.DiveAtlasAnalytics?.track('trip_save', { kind: trip.sites.length === 1 ? 'first-site' : 'added-site' });
      if (keepOpen) {
        dialog.querySelectorAll('[data-trip]').forEach(node => {
          const item = data.trips.find(t => t.id === node.dataset.trip);
          const selected = item.sites.some(site => site.id === pending.id);
          node.setAttribute('aria-pressed', String(selected));
          node.querySelector('.dive-search-result-meta').textContent = count(item.sites.length,true);
          node.querySelector('.saved-trips-choice-status')?.remove();
          if (selected) node.insertAdjacentHTML('beforeend','<span class="saved-trips-choice-status" aria-hidden="true">✓</span>');
        });
      } else { selectionFeedback = null; dialog.close(); }
      const message = {key:exists && keepOpen ? 'removed' : 'saved', values:{name:trip.name}};
      if (keepOpen) selectionFeedback = message;
      announce(message,!keepOpen);
    }
    function choose(site, retainOrigin = false) {
      if (!validSite(site)) return;
      pending = site; shareState = null;
      if (!retainOrigin) {
        origin = document.activeElement; acceptedExample = null;
        // Keep the source site context while its sheet remains beneath this modal.
        pendingContext = adapter.capture(site.id);
        if (!panel.hidden) close(false);
        feedback.hidden = true;
        adapter.prepareOverlay({preserveSite:true});
      }
      const example = adapter.tripExample(site); pendingExample = example;
      const details = adapter.details(site) || siteMeta(site);
      const form = `<form id="savedTripsCreateForm" class="saved-trips-create"><label class="site-suggestion-field"><span>${escape(tr('tripName'))}</span><input class="site-suggestion-input" name="name" aria-describedby="savedTripNameError" required maxlength="70" placeholder="${escape(tr('example',{name:example.name}))}" autocomplete="off"></label><p id="savedTripNameError" class="site-suggestion-status is-error" role="alert" hidden></p><p class="site-suggestion-copy">${localCopy()}</p></form>`;
      dialog.innerHTML = `<div class="site-suggestion-header"><h2 class="site-suggestion-title" id="savedTripsDialogTitle">${escape(tr('saveTitle'))}</h2><button class="contact-dialog-close" id="savedTripsCloseButton" type="button" data-cancel aria-label="${escape(tr('closeSave'))}" title="${escape(tr('closeSave'))}">${closeIcon()}</button><div class="saved-trips-source-site"><div class="saved-trips-row"><div class="saved-trips-site">${siteCopy(site, details)}</div></div></div></div><div class="site-suggestion-form">${data.trips.length ? `<div class="saved-trips-choices"><p>${escape(tr('chooseTrip'))}</p><div class="saved-trips-choice-list" role="region" aria-label="${escape(tr('savedTrips'))}" tabindex="0">${newestTrips().map(t => `<button type="button" class="dive-search-result saved-trips-choice" data-trip="${escape(t.id)}" aria-pressed="${t.sites.some(s => s.id === site.id)}"><span class="dive-search-result-copy"><span class="dive-search-result-name"><span class="dive-search-result-title">${escape(t.name)}</span></span><span class="dive-search-result-meta">${escape(count(t.sites.length,true))}</span></span>${t.sites.some(s => s.id === site.id) ? '<span class="saved-trips-choice-status" aria-hidden="true">✓</span>' : ''}</button>`).join('')}</div></div><details><summary>${escape(tr('createTrip'))}</summary>${form}</details>` : form}<div class="site-suggestion-actions saved-trips-footer"><p class="site-suggestion-status saved-trips-inline-feedback" role="status" aria-live="polite" data-feedback><span data-feedback-copy></span></p><button class="contact-button contact-button-primary" type="button" form="savedTripsCreateForm" data-save>${escape(tr('save'))}</button></div></div>`;
      dialog.querySelectorAll('[data-cancel]').forEach(node => { node.onclick = () => dialog.close(); });
      const saveButton = dialog.querySelector('[data-save]');
      const createDetails = dialog.querySelector('details');
      const creating = () => !createDetails || createDetails.open;
      // One footer action owns both paths; native form submission keeps Enter
      // and required-field validation consistent with the visible action.
      const syncAction = () => {
        saveButton.textContent = tr(creating() ? 'createSave' : 'save');
        saveButton.type = creating() ? 'submit' : 'button';
      };
      createDetails?.addEventListener('toggle', syncAction);
      syncAction();
      saveButton.onclick = () => { if (!creating()) { persist(); dialog.close(); } };
      dialog.querySelectorAll('[data-trip]').forEach(node => { node.onclick = () => save(node.dataset.trip, true); });
      const nameInput = dialog.querySelector('input[name="name"]');
      const nameError = dialog.querySelector('#savedTripNameError');
      const showNameError = key => {
        nameError.dataset.errorKey = key;
        nameError.textContent = tr(key); nameError.hidden = false;
        nameInput.setAttribute('aria-invalid','true'); nameInput.focus();
      };
      nameInput.addEventListener('invalid',event => { event.preventDefault(); showNameError('requiredName'); });
      nameInput.addEventListener('input', () => { nameError.hidden = true; nameInput.removeAttribute('aria-invalid'); });
      nameInput.addEventListener('keydown', event => {
        // Tab accepts the visible example once; later Tab/Shift+Tab retain
        // normal focus traversal and never overwrite a name the user entered.
        if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || nameInput.value.trim()) return;
        event.preventDefault();
        acceptedExample = example;
        nameInput.value = example.name;
        nameInput.dispatchEvent(new Event('input', { bubbles:true }));
        nameInput.setSelectionRange(nameInput.value.length, nameInput.value.length);
      });
      dialog.querySelector('form').onsubmit = event => {
        event.preventDefault(); const input = dialog.querySelector('input'); const name = input.value.trim(); if (!name) { input.focus(); return; }
        if (data.trips.some(trip => nameKey(trip.name) === nameKey(name))) {
          showNameError('duplicate');
          return;
        }
        const id = crypto.randomUUID(); data.trips.push({id, name, month:name === example.name ? example.month : name === acceptedExample?.name ? acceptedExample.month : null, sites:[], context:null}); save(id);
      };
      if (!dialog.open) dialog.showModal();
    }
    const outsideDialog = event => {
      const rect = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom);
    };
    let backdropPress = false;
    dialog.addEventListener('pointerdown', event => { backdropPress = outsideDialog(event); });
    dialog.addEventListener('click', event => {
      // A drag starting in the form must not become an accidental dismissal.
      if (backdropPress && outsideDialog(event)) dialog.close();
      backdropPress = false;
    });
    dialog.addEventListener('close', () => {
      if (selectionFeedback) { announce(selectionFeedback,true); selectionFeedback = null; }
      if (origin?.isConnected) origin.focus({preventScroll:true});
    });
    button.onclick = () => {
      if (!(panel.hidden || panel.classList.contains('mobile-sheet-exiting'))) return close();
      window.DiveAtlasAnalytics?.track('trip_open', { kind: 'own' });
      open(false);
    };
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.saved-trips-dialog[open]') && !panel.hidden) { event.stopPropagation(); close(); } });
    document.addEventListener('click', event => { const target = event.target.closest('[data-save-trip-site]'); if (!target) return; event.preventDefault(); event.stopPropagation(); choose(adapter.describe(target.dataset.saveTripSite)); }, true);
    adapter.onOverlayOpen(event => {
      // Native modal input cannot select the map behind it. Late map data must
      // not reopen its source sheet or interrupt typing in the chooser.
      if (dialog.open && event.detail.owner === 'map-detail') { event.preventDefault(); return; }
      // A new task must receive focus; closing trips here must not steal it back.
      if (!panel.hidden || dialog.open) feedback.hidden = true;
      // Keep a shared trip open in the background so the trips button returns to it.
      if (!panel.hidden) close(false, true);
      if (dialog.open) { origin = null; selectionFeedback = null; dialog.close(); }
    });
    let previousLocale = locale();
    // Pages without the map fetch a language's trip copy after switching to it
    // and then send diveatlas:trip-copy-change to show it (relocalize(true)).
    const relocalize = force => {
      if (!force && locale() === previousLocale) return;
      previousLocale = locale();
      button.setAttribute('aria-label',tr('myTrips')); button.title = tr('myTrips');
      panel.setAttribute('aria-label',tr('savedSites'));
      tripScroll.setAttribute('aria-label',tr('savedTrips'));
      const menuOpen = tripSurface.classList.contains('visible');
      const deleting = tripScroll.querySelector('[data-trip-id]')?.dataset.tripId;
      if (!panel.hidden) {
        render();
        if (menuOpen) {
          openTripMenu();
          const trips = newestTrips();
          const index = trips.findIndex(item => item.id === deleting);
          if (index >= 0) confirmDeleteTrip(trips[index],index);
        }
      }
      if (dialog.open && shareState) renderShare();
      else if (dialog.open && pending) {
        const input = dialog.querySelector('input[name="name"]');
        if (input.value === pendingExample?.name) acceptedExample = pendingExample;
        const draft = {value:input.value, open:dialog.querySelector('details')?.open,
          error:input.hasAttribute('aria-invalid') ? dialog.querySelector('#savedTripNameError').dataset.errorKey : null, focused:document.activeElement === input,
          start:input.selectionStart, end:input.selectionEnd};
        choose(pending,true);
        const replacement = dialog.querySelector('input[name="name"]');
        replacement.value = draft.value;
        const details = dialog.querySelector('details');
        if (details) { details.open = draft.open; details.dispatchEvent(new Event('toggle')); }
        if (draft.error) {
          replacement.setAttribute('aria-invalid','true');
          const error = dialog.querySelector('#savedTripNameError');
          error.dataset.errorKey = draft.error; error.textContent = tr(draft.error); error.hidden = false;
        }
        if (draft.focused) { replacement.focus({preventScroll:true}); replacement.setSelectionRange(draft.start,draft.end); }
        if (selectionFeedback) announce(selectionFeedback,false);
      } else if (!feedback.hidden && lastFeedback) announce(lastFeedback.message,lastFeedback.action);
      updateButtons();
    };
    new MutationObserver(() => relocalize(false)).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    document.addEventListener('diveatlas:trip-copy-change', () => relocalize(true));
    adapter.onContextChange(remember);
    // Popup content is rebuilt by localization, viewport changes and marker refreshes.
    new MutationObserver(updateButtons).observe(document.body,{childList:true,subtree:true});
    updateButtons();
    // Share links: one dialog for creating, copying and revoking a trip's
    // links. Signed-out visitors can only share a snapshot.
    let shareState = null;
    const linkDate = time => new Intl.DateTimeFormat(locale(),{dateStyle:'medium'}).format(new Date(time));
    const shareSite = ({id,name,lat,lng,location}) => ({id,name,lat,lng,...(typeof location === 'string' && location ? {location} : {})});
    function tripLinks(tripId) {
      const links = new Map();
      for (const link of [...data.shares, ...(shareState?.remote || [])]) if (link.tripId === tripId && !links.has(link.id)) links.set(link.id, link);
      return [...links.values()].sort((a,b) => b.createdAt - a.createdAt);
    }
    const canRevoke = link => !!link.deleteToken || (signedIn() && (link.owner === user.id || shareState?.remote?.some(item => item.id === link.id)));
    // A link can be reused while it still shows the trip: live links always,
    // snapshots only while the name, month and sites match what they captured.
    const snapshotContent = trip => JSON.stringify([trip.name, trip.month, trip.sites.map(site => site.id)]);
    const reusableLink = (trip, mode) => tripLinks(trip.id).find(link => link.mode === mode && (mode === 'live' || link.content === snapshotContent(trip))) || null;
    const monthName = trip => trip.month ? new Intl.DateTimeFormat(locale(), {month:'long'}).format(new Date(2020, trip.month - 1, 1)) : '';
    const cardTrip = trip => ({name:trip.name, month:trip.month, sites:trip.sites.map(shareSite)});
    const cardLabels = trip => ({count:count(trip.sites.length), ...(trip.month ? {month:monthName(trip)} : {}), ...(trip.sites.length > 5 ? {more:`+${trip.sites.length - 5}`} : {})});
    // After sign-in from the share dialog, reopen it on the same trip (within 30 minutes).
    function resumeShare() {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(RESUME_SHARE_KEY) || 'null'); sessionStorage.removeItem(RESUME_SHARE_KEY); } catch (_) {}
      const trip = saved && Date.now() - saved.at < 1800000 && data.trips.find(t => t.id === saved.tripId);
      if (!trip || !trip.sites.length) return;
      data.active = trip.id; persist();
      open(true);
      const shareButton = panel.querySelector('[data-share]');
      if (shareButton) openShare(trip, shareButton);
    }
    function openShare(trip, trigger) {
      pending = null; selectionFeedback = null; origin = trigger;
      shareState = {tripId:trip.id, mode:'snapshot', link:reusableLink(trip, 'snapshot'), status:null, busy:false, remote:[], preview:null};
      feedback.hidden = true;
      renderShare();
      if (!dialog.open) dialog.showModal();
      focusShare();
      // The same 1200×630 card that link previews show, drawn on this device.
      const state = shareState;
      window.DiveAtlasTripCard?.draw(cardTrip(trip), cardLabels(trip)).then(canvas => {
        if (shareState !== state) return;
        canvas.className = 'saved-trips-share-card'; canvas.setAttribute('aria-hidden', 'true');
        state.preview = canvas;
        dialog.querySelector('[data-share-preview]')?.prepend(canvas);
      }).catch(error => console.debug('Trip share preview was not drawn.', String(error).slice(0, 180)));
      if (signedIn()) {
        cloud.listShares().then(result => {
          if (!shareState || shareState.tripId !== trip.id) return;
          shareState.remote = (Array.isArray(result?.shares) ? result.shares : []).filter(link => cloud.isShareId(link.id) && typeof link.url === 'string');
          shareState.link ||= reusableLink(trip, shareState.mode);
          renderShare();
        }).catch(() => {});
      }
    }
    const focusShare = () => (dialog.querySelector('#tripshareCopyButton') || dialog.querySelector('[data-share-action]'))?.focus();
    function shareStatusText() {
      return shareState.status ? `<span data-share-status>${escape(tr(shareState.status.key))}</span>` : '';
    }
    function renderShare() {
      const trip = data.trips.find(t => t.id === shareState?.tripId);
      if (!trip) { if (dialog.open) dialog.close(); return; }
      const state = shareState, link = state.link;
      const focusedAction = document.activeElement?.closest?.('.saved-trips-dialog :is([data-share-action], #tripshareCopyButton)');
      const modes = signedIn() ? `<fieldset class="saved-trips-share-modes"><legend>${escape(tr('shareContent'))}</legend>${['snapshot','live'].map(mode => `<label class="saved-trips-share-mode"><input type="radio" name="shareMode" value="${mode}"${state.mode === mode ? ' checked' : ''}${state.busy ? ' disabled' : ''}><span><strong>${escape(tr(mode === 'live' ? 'shareLive' : 'shareSnapshot'))}</strong><span>${escape(tr(mode === 'live' ? 'shareLiveHint' : 'shareSnapshotShort'))}</span></span></label>`).join('')}</fieldset>` :
        `<p class="saved-trips-share-hint">${escape(tr('shareSnapshotHint'))}</p>${user === null ? `<a class="saved-trips-share-signin" href="/api/auth/google" data-share-signin>${escape(tr('shareSignIn'))}</a>` : ''}`;
      const links = tripLinks(trip.id);
      const list = links.length ? `<details class="saved-trips-share-links"${state.linksOpen ? ' open' : ''}><summary>${escape(tr('existingLinks'))} (${links.length})</summary>${links.map(item => `<div class="saved-trips-share-link"><span>${escape(tr(item.mode === 'live' ? 'shareLive' : 'shareSnapshot'))} · ${escape(linkDate(item.createdAt))}</span><button class="contact-button contact-button-secondary" type="button" data-copy-link="${escape(item.id)}">${escape(tr('copyLink'))}</button>${canRevoke(item) ? `<button class="contact-button contact-button-secondary" type="button" data-revoke="${escape(item.id)}">${escape(tr('revoke'))}</button>` : ''}</div>`).join('')}</details>` : '';
      // Once a link exists the dialog offers the same destinations as every other share.
      // Like those dialogs it hides the raw URL, unless copying failed and it must be copied by hand.
      const row = link && window.DiveAtlasShare?.actionsMarkup;
      const url = link && (!row || state.status?.key === 'copyManually') ? `<input class="site-suggestion-input saved-trips-share-url" readonly value="${escape(link.url)}" aria-label="${escape(tr('shareLink'))}" data-share-url>` : '';
      const actions = link ? `${url}${row ? window.DiveAtlasShare.actionsMarkup('trip') : ''}`
        : `<button class="contact-button contact-button-primary saved-trips-share-create" type="button" data-share-action${state.busy ? ' disabled' : ''}>${escape(tr('createLink'))}</button>`;
      dialog.innerHTML = `<div class="share-dialog-header"><h2 class="share-dialog-title" id="savedTripsDialogTitle">${escape(tr('share'))}</h2><button class="contact-dialog-close" id="savedTripsCloseButton" type="button" data-cancel aria-label="${escape(tr('closeShare'))}" title="${escape(tr('closeShare'))}">${closeIcon()}</button></div><div class="share-dialog-body saved-trips-share"><div class="share-preview-frame saved-trips-share-preview" data-share-preview>${link ? `<button class="share-preview-copy" type="button" data-preview-copy><span class="share-preview-copy-content">${escape(tr('copyLink'))}</span></button>` : ''}</div><p class="saved-trips-share-trip"><strong>${escape(trip.name)}</strong> · ${escape(count(trip.sites.length,true))}</p>${modes}${actions}<p class="site-suggestion-status saved-trips-share-status${state.status?.error ? ' is-error' : ''}" role="status" aria-live="polite">${shareStatusText()}</p>${list}</div>`;
      if (state.preview) dialog.querySelector('[data-share-preview]').prepend(state.preview);
      dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
      // Sign-in leaves the page; remember this trip so the dialog reopens on return.
      dialog.querySelector('[data-share-signin]')?.addEventListener('click', () => {
        try { sessionStorage.setItem(RESUME_SHARE_KEY, JSON.stringify({tripId:trip.id, at:Date.now()})); } catch (_) {}
      });
      dialog.querySelectorAll('input[name="shareMode"]').forEach(input => { input.onchange = () => { state.mode = input.value; state.link = reusableLink(trip, input.value); state.status = null; renderShare(); }; });
      dialog.querySelector('[data-share-action]')?.addEventListener('click', () => createShare(trip));
      dialog.querySelector('[data-preview-copy]')?.addEventListener('click', () => copyLink(link));
      dialog.querySelector('details')?.addEventListener('toggle', event => { state.linksOpen = event.currentTarget.open; });
      dialog.querySelectorAll('[data-copy-link]').forEach(node => { node.onclick = () => { const item = tripLinks(trip.id).find(entry => entry.id === node.dataset.copyLink); if (item) copyLink(item); }; });
      dialog.querySelectorAll('[data-revoke]').forEach(node => { node.onclick = () => revokeLink(trip, node.dataset.revoke); });
      if (link && window.DiveAtlasShare?.createDestinations) bindDestinations(trip, link);
      if (focusedAction) focusShare();
    }
    // The platform row from share-dialog.js, with this dialog's own ids.
    function bindDestinations(trip, link) {
      const els = Object.fromEntries([...dialog.querySelectorAll('[id^="tripshare"]')].map(node => [node.id.slice(4), node]));
      const destinations = window.DiveAtlasShare.createDestinations({
        els, getLanguage: () => locale().slice(0, 2), getTitle: () => trip.name, getUrl: () => link.url,
        t: key => key === 'shareCopyForInstagram' ? 'Copy link for Instagram' : key,
        copyShareLink: () => copyLink(link),
        getPoster: () => ({title:trip.name, subtitle:[monthName(trip), count(trip.sites.length)].filter(Boolean).join(' · '),
          numbered:true, sites:trip.sites.map(shareSite), url:link.url})
      });
      els.shareCopyButtonText.textContent = tr('copyLink');
      els.shareCopyButton.addEventListener('click', () => copyLink(link));
      els.shareNativeButton.addEventListener('click', async () => {
        try { await navigator.share({title:`${trip.name} | DiveAtlas`, url:link.url}); }
        catch (error) { if (error?.name !== 'AbortError') console.debug('Native share picker could not be opened.', error); }
      });
      destinations.visibility(); destinations.links(); destinations.sort();
    }
    async function createShare(trip) {
      const mode = signedIn() ? shareState.mode : 'snapshot';
      if (mode === 'snapshot' && trip.sites.length > 100) { shareState.status = {key:'shareTooLarge', error:true}; renderShare(); return; }
      shareState.busy = true; shareState.status = null; renderShare();
      const state = shareState;
      try {
        if (mode === 'live') {
          // A live link reads the account copy, so this trip must reach it first.
          for (let attempt = 0; attempt < 3 && (data.owner !== user.id || data.dirty.includes(trip.id)); attempt += 1) await sync();
        }
        const result = await cloud.createShare(mode === 'live' ? {mode, tripId:trip.id} : {mode, tripId:trip.id, trip:{name:trip.name, month:trip.month, sites:trip.sites.map(shareSite)}});
        if (!cloud.isShareId(result?.id) || typeof result.url !== 'string') throw new Error('invalid response');
        const link = {id:result.id, url:result.url, tripId:trip.id, mode:result.mode === 'live' ? 'live' : 'snapshot', createdAt:Date.now(), owner:signedIn() ? user.id : null, ...(mode === 'snapshot' ? {content:snapshotContent(trip)} : {}), ...(typeof result.deleteToken === 'string' ? {deleteToken:result.deleteToken} : {})};
        data.shares = [link, ...data.shares].slice(0, 200); write();
        // The destination row appearing is the confirmation; the status line stays for copy and errors.
        state.link = link; state.status = null;
        // The preview card is a best-effort extra: the link already works.
        window.DiveAtlasTripCard?.upload(link, cardTrip(trip), cardLabels(trip)).catch(error => console.debug('Trip share card was not stored.', String(error).slice(0, 180)));
      } catch (error) {
        state.status = {key:error.status === 429 ? 'shareLimited' : 'shareFailed', error:true};
      } finally {
        state.busy = false;
        if (shareState === state && dialog.open) { renderShare(); focusShare(); }
      }
    }
    async function copyLink(link) {
      const state = shareState;
      try { await navigator.clipboard.writeText(link.url); state.status = {key:'copied'}; }
      catch (_) { state.link = link; state.status = {key:'copyManually'}; }
      if (shareState !== state || !dialog.open) return;
      if (state.status.key === 'copyManually') { renderShare(); dialog.querySelector('[data-share-url]')?.select(); return; }
      // Update only the status so the clicked control keeps focus.
      const status = dialog.querySelector('.saved-trips-share-status');
      if (status) { status.classList.remove('is-error'); status.innerHTML = shareStatusText(); }
    }
    async function revokeLink(trip, id) {
      const link = tripLinks(trip.id).find(item => item.id === id);
      if (!link) return;
      const state = shareState;
      try {
        await cloud.deleteShare(id, link.deleteToken);
        data.shares = data.shares.filter(item => item.id !== id); write();
        state.remote = state.remote.filter(item => item.id !== id);
        if (state.link?.id === id) state.link = reusableLink(trip, state.mode);
        state.status = {key:'revoked'};
      } catch (_) { state.status = {key:'revokeFailed', error:true}; }
      if (shareState === state && dialog.open) { renderShare(); focusShare(); }
    }
    dialog.addEventListener('close', () => { shareState = null; });

    // Read-only view of a shared link (?trip=<id>). It never touches the
    // visitor's own trips until they choose to save a copy.
    function leaveSharedView() {
      sharedView = null;
      const url = new URL(location.href);
      if (!url.searchParams.has('trip')) return;
      url.searchParams.delete('trip');
      history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    async function openSharedTrip(id) {
      sharedView = {id, status:'loading'};
      open(false);
      let next;
      try {
        const result = await cloud.readShare(id);
        const trip = result?.trip;
        if (!trip || typeof trip.name !== 'string' || !Array.isArray(trip.sites)) throw Object.assign(new Error('invalid'), {status:404});
        next = {id, status:'ready', mode:result.mode === 'live' ? 'live' : 'snapshot', updatedAt:Number(result.updatedAt) || Date.now(),
          trip:{name:trip.name.slice(0, 70), month:Number.isInteger(trip.month) && trip.month >= 1 && trip.month <= 12 ? trip.month : null, sites:trip.sites.filter(validSite).map(shareSite)}};
      } catch (error) {
        next = {id, status:error.status === 404 ? 'missing' : error.status === 410 ? 'removed' : 'failed'};
      }
      if (sharedView?.id !== id) return;
      if (next.status === 'ready') window.DiveAtlasAnalytics?.track('trip_open', { kind: 'shared' });
      sharedView = next;
      if (!panel.hidden) { render(); panel.querySelector('[data-copy-shared], [data-my-trips]')?.focus({preventScroll:true}); }
    }
    function renderShared() {
      const view = sharedView;
      let content;
      if (view.status === 'loading') content = `<p class="saved-trips-empty" role="status">${escape(tr('sharedLoading'))}</p>`;
      else if (view.status !== 'ready') content = `<p class="saved-trips-empty" role="alert">${escape(tr({missing:'sharedMissing', removed:'sharedRemoved'}[view.status] || 'sharedFailed'))}</p><div class="map-welcome-navigation"><button class="tutorial-button primary tutorial-cta" type="button" data-my-trips>${escape(tr('myTrips'))}</button></div>`;
      else {
        const trip = view.trip;
        const month = trip.month ? new Intl.DateTimeFormat(locale(),{month:'long'}).format(new Date(2020, trip.month - 1, 1)) : '';
        const note = view.mode === 'live' ? tr('sharedLiveNote') : tr('sharedSnapshotNote', {date:linkDate(view.updatedAt)});
        content = `<p class="saved-trips-shared-name"><strong>${escape(trip.name)}</strong>${month ? ` · ${escape(month)}` : ''}</p><p class="saved-trips-local">${escape(note)}</p><h3>${escape(count(trip.sites.length))}</h3>${trip.sites.length ? `<div class="saved-trips-site-list" role="region" aria-label="${escape(tr('savedSites'))}" tabindex="0">${trip.sites.map((site,index) => `<div class="dive-search-result saved-trips-row"><button type="button" class="saved-trips-site" data-shared-site="${index}" title="${escape(tr('showMap'))}">${siteCopy(site)}</button></div>`).join('')}</div>${exportMarkup()}` : ''}<div class="map-welcome-navigation saved-trips-shared-actions"><button class="tutorial-button" type="button" data-my-trips>${escape(tr('myTrips'))}</button><button class="tutorial-button primary tutorial-cta" type="button" data-copy-shared>${escape(tr('saveCopy'))}</button></div>`;
      }
      panel.innerHTML = `<button class="diveatlas-mobile-sheet-handle" type="button" aria-label="${escape(tr('hideSheet'))}" title="${escape(tr('swipeDown'))}"></button><div class="saved-trips-heading"><h2 class="tutorial-title">${escape(tr('sharedTrip'))}</h2><button class="tutorial-close" type="button" data-close aria-label="${escape(tr('closeSites'))}" title="${escape(tr('closeSites'))}"></button></div>${content}`;
      fitSiteList();
      panel.querySelector('[data-close]').onclick = () => close();
      adapter.bindSheetDrag(panel.querySelector('.diveatlas-mobile-sheet-handle'), panel, close);
      panel.querySelector('[data-my-trips]')?.addEventListener('click', () => { leaveSharedView(); render(); panel.querySelector('[data-close]').focus(); });
      panel.querySelector('[data-copy-shared]')?.addEventListener('click', copySharedTrip);
      if (view.trip) bindExport(view.trip);
      panel.querySelectorAll('[data-shared-site]').forEach(node => { node.onclick = () => {
        const site = view.trip.sites[Number(node.dataset.sharedSite)];
        // Keep the shared view so the trips button returns to it.
        close(true, true); void adapter.focus(site);
      }; });
    }
    function copySharedTrip() {
      const trip = sharedView?.trip;
      if (!trip) return;
      let name = trip.name, suffix = 2;
      while (data.trips.some(t => nameKey(t.name) === nameKey(name))) { const tag = ` (${suffix++})`; name = trip.name.slice(0, 70 - tag.length) + tag; }
      const id = crypto.randomUUID();
      data.trips.push({id, name, month:trip.month, sites:trip.sites.map(site => ({...site})), context:null, updatedAt:1});
      data.active = id; persist();
      window.DiveAtlasAnalytics?.track('content_save', { kind: 'trip-copy' });
      leaveSharedView(); render(); updateButtons();
      panel.querySelector('[data-close]').focus();
      announce({key:'copiedTrip', values:{name}}, false);
    }
    const sharedId = new URLSearchParams(location.search).get('trip');
    if (cloud?.isShareId(sharedId)) void openSharedTrip(sharedId);
    else resumeShare();
    if (signedIn()) void sync();
  } };
})();
