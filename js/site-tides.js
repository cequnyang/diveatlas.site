// "Tides" on dive site pages: the predicted high and low tides for today and the
// next two days in the site's local time, from the same EOT20 tide model the
// map's Tide view uses (js/tides/runtime.js, loaded only when the section is
// drawn). Gives divers planning a shore or slack-water dive a reason to check
// back. Works on generated /dive-sites/ pages and on the shared dive-site.html,
// which renders its record after load. Fixed English labels are localized by
// js/dive-site-detail-i18n.js; dates, times and heights come from Intl.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteTides = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') api.start();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RUNTIME_URL = '/js/tides/runtime.js';
  const STYLE_URL = '/assets/site-tides.css?v=1';
  const STEP_MS = 10 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const DAYS = 3;
  const REFRESH_MS = 15 * 60 * 1000;
  const FEET_PER_METER = 3.28084;

  function dateParts(timestamp, timezone) {
    return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(timestamp)).map(part => [part.type, part.value]));
  }

  // The local calendar day (YYYY-MM-DD) of a moment in a time zone.
  function localDayKey(timestamp, timezone) {
    const parts = dateParts(timestamp, timezone);
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function offsetMinutes(timestamp, timezone) {
    const parts = dateParts(timestamp, timezone);
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    return Math.round((represented - Math.floor(timestamp / 60000) * 60000) / 60000);
  }

  // The UTC moment of local midnight starting the day that contains timestamp.
  function localDayStart(timestamp, timezone) {
    const parts = dateParts(timestamp, timezone);
    const target = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
    let start = target;
    for (let attempt = 0; attempt < 4; attempt += 1) start = target - offsetMinutes(start, timezone) * 60000;
    return start;
  }

  function utcOffsetLabel(timestamp, timezone) {
    const offset = offsetMinutes(timestamp, timezone);
    const abs = Math.abs(offset);
    const pad = value => String(value).padStart(2, '0');
    return `UTC${offset < 0 ? '−' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  }

  // Highs and lows of a sampled series: points above (below) both neighbours.
  function turningPoints(series) {
    const points = [];
    for (let index = 1; index < series.length - 1; index += 1) {
      const before = series[index - 1].level_m, current = series[index].level_m, after = series[index + 1].level_m;
      if (current >= before && current > after) points.push({ kind: 'high', time_utc: series[index].time_utc, level_m: current });
      else if (current <= before && current < after) points.push({ kind: 'low', time_utc: series[index].time_utc, level_m: current });
    }
    return points;
  }

  // The turning points of each of `count` local days starting with the day of
  // `fromUtc`: [{key, noon_utc, turns: [...]}]. series must cover those days.
  function tideDays(series, timezone, fromUtc, count = DAYS) {
    const ordered = [...new Map(series.filter(point => Number.isFinite(point.level_m))
      .map(point => [point.time_utc, point])).values()].sort((a, b) => a.time_utc - b.time_utc);
    const points = turningPoints(ordered);
    const days = [];
    let start = localDayStart(fromUtc, timezone);
    for (let index = 0; index < count; index += 1) {
      const key = localDayKey(start, timezone);
      days.push({ key, noon_utc: start + 12 * HOUR_MS, turns: points.filter(point => localDayKey(point.time_utc, timezone) === key) });
      // 26 hours always lands in the next local day, DST changes included.
      start = localDayStart(start + 26 * HOUR_MS, timezone);
    }
    return days;
  }

  function formatHeight(meters, unit, language) {
    const feet = unit === 'ft';
    const value = feet ? meters * FEET_PER_METER : meters;
    const digits = feet ? 1 : 2;
    try {
      return new Intl.NumberFormat([language, 'en'], {
        style: 'unit', unit: feet ? 'foot' : 'meter', unitDisplay: 'short', signDisplay: 'exceptZero',
        minimumFractionDigits: digits, maximumFractionDigits: digits
      }).format(value);
    } catch (_) {
      return `${value > 0 ? '+' : ''}${value.toFixed(digits)} ${feet ? 'ft' : 'm'}`;
    }
  }

  function pageLanguage() {
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || 'en';
    return lang === 'no' ? 'nb' : lang;
  }

  function lengthUnit() {
    try { return localStorage.getItem('diveatlas-length-unit') === 'ft' ? 'ft' : 'm'; } catch (_) { return 'm'; }
  }

  function capitalize(text, language) {
    return text ? text[0].toLocaleUpperCase(language) + text.slice(1) : text;
  }

  // "Today", "Tomorrow", then the weekday, all from Intl in the page language.
  function dayLabel(index, noonUtc, timezone, language) {
    try {
      if (index < 2) return capitalize(new Intl.RelativeTimeFormat([language, 'en'], { numeric: 'auto' }).format(index, 'day'), language);
      return capitalize(new Intl.DateTimeFormat([language, 'en'], { weekday: 'long', timeZone: timezone }).format(new Date(noonUtc)), language);
    } catch (_) {
      return ['Today', 'Tomorrow'][index] || new Date(noonUtc).toDateString().slice(0, 3);
    }
  }

  function dayDate(noonUtc, timezone, language) {
    try {
      return new Intl.DateTimeFormat([language, 'en'], { day: 'numeric', month: 'short', timeZone: timezone }).format(new Date(noonUtc));
    } catch (_) {
      return new Date(noonUtc).toISOString().slice(5, 10);
    }
  }

  function clock(timestamp, timezone, language) {
    try {
      return new Intl.DateTimeFormat([language, 'en'], { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(timestamp));
    } catch (_) {
      return new Date(timestamp).toISOString().slice(11, 16);
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function plain(tag, className, text) {
    const node = el(tag, className, text);
    node.setAttribute('data-i18n-ignore', '');
    return node;
  }

  function siteCoordinates() {
    const rating = document.querySelector('main .site-photo-gallery-rating[data-rating-lat][data-rating-lng]');
    if (!rating) return null;
    const lat = Number(rating.dataset.ratingLat);
    const lon = Number(rating.dataset.ratingLng);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  }

  // forecast: {now, level_m, rising, timezone, days}
  function buildSection(forecast, site) {
    const language = pageLanguage();
    const unit = lengthUnit();
    const { timezone } = forecast;
    const section = el('section', 'detail-section site-tides');
    section.setAttribute('aria-labelledby', 'site-tides-heading');
    section.dataset.siteTidesFor = `${site.lat},${site.lon}`;
    section.dataset.unit = unit;
    section.dataset.language = language;

    const head = el('div', 'site-tides__head');
    const heading = el('h2', '', 'Tides');
    heading.id = 'site-tides-heading';
    const now = el('p', 'site-tides__now');
    now.dataset.trend = forecast.rising ? 'rising' : 'falling';
    const arrow = el('span', 'site-tides__arrow', forecast.rising ? '↑' : '↓');
    arrow.setAttribute('aria-hidden', 'true');
    now.append(el('span', 'site-tides__now-label', 'Now'), plain('strong', 'site-tides__level', formatHeight(forecast.level_m, unit, language)),
      arrow, el('span', 'site-tides__trend', forecast.rising ? 'Rising' : 'Falling'));
    head.append(heading, now);

    const list = el('ol', 'site-tides__days');
    forecast.days.forEach((day, index) => {
      const item = el('li', 'site-tides__day');
      item.dataset.date = day.key;
      const title = el('h3', 'site-tides__day-title');
      title.append(plain('span', 'site-tides__day-name', dayLabel(index, day.noon_utc, timezone, language)),
        plain('span', 'site-tides__day-date', dayDate(day.noon_utc, timezone, language)));
      const turns = el('ul', 'site-tides__turns');
      for (const turn of day.turns) {
        const row = el('li', 'site-tides__turn');
        row.dataset.kind = turn.kind;
        const time = plain('time', 'site-tides__time', clock(turn.time_utc, timezone, language));
        time.dateTime = new Date(turn.time_utc).toISOString();
        row.append(el('span', 'site-tides__kind', turn.kind === 'high' ? 'High tide' : 'Low tide'), time,
          plain('span', 'site-tides__height', formatHeight(turn.level_m, unit, language)));
        turns.append(row);
      }
      item.append(title, turns);
      list.append(item);
    });

    const note = el('p', 'site-tides__note');
    const zone = plain('span', 'site-tides__zone', `${timezone.replace(/_/g, ' ')} (${utcOffsetLabel(forecast.now, timezone)})`);
    const credit = plain('a', 'site-tides__credit', 'EOT20');
    credit.href = 'https://doi.org/10.17882/79489';
    credit.target = '_blank';
    credit.rel = 'noopener noreferrer';
    note.append(el('span', '', 'Local time'), document.createTextNode(': '), zone, document.createTextNode(' · '),
      el('span', '', 'Model estimate relative to mean sea level. Reefs, channels and harbours can differ; check local tide tables before diving.'),
      document.createTextNode(' '), credit);
    section.append(head, list, note);
    return section;
  }

  // After the facts and the When to dive chart, before the airports and the evidence.
  function insertSection(section) {
    const main = document.querySelector('main');
    const after = main?.querySelector(':scope > .monthly-conditions-section') || main?.querySelector(':scope > .facts-section');
    if (!after) return false;
    after.after(section);
    return true;
  }

  function ensureStyles() {
    if (document.querySelector('link[data-site-tides-css]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE_URL;
    link.dataset.siteTidesCss = '';
    document.head.append(link);
  }

  async function forecastAt(lat, lon, now = Date.now()) {
    const runtime = await import(RUNTIME_URL);
    const current = await runtime.predictAt(lat, lon, now);
    if (!current || !current.timezone || !Number.isFinite(current.level_m)) return null;
    const timezone = current.timezone;
    // One step either side of the three local days so their edges can be turning points.
    const start = localDayStart(now, timezone) - STEP_MS;
    const [first, second] = await Promise.all([
      runtime.getTideSeries(lat, lon, start, 48),
      runtime.getTideSeries(lat, lon, start + 48 * HOUR_MS, 26)
    ]);
    if (!first || !second) return null;
    const days = tideDays([...first, ...second], timezone, now);
    if (!days.some(day => day.turns.length)) return null;
    return { now, level_m: current.level_m, rising: current.rising, timezone, days };
  }

  let shown = null;          // {key, forecast}
  let rendering = '';
  async function render(force = false) {
    const site = siteCoordinates();
    if (!site || !document.querySelector('main .facts-section')) return;
    const key = `${site.lat},${site.lon}`;
    const existing = document.querySelector('.site-tides');
    const fresh = shown && shown.key === key && Date.now() - shown.forecast.now < REFRESH_MS;
    if (!force && ((existing && existing.dataset.siteTidesFor === key && fresh) || rendering === key)) return;
    rendering = key;
    try {
      const forecast = fresh ? shown.forecast : await forecastAt(site.lat, site.lon);
      const current = siteCoordinates();
      if (!current || `${current.lat},${current.lon}` !== key) return;
      document.querySelector('.site-tides')?.remove();
      if (!forecast) return;
      shown = { key, forecast };
      ensureStyles();
      insertSection(buildSection(forecast, site));
    } catch (_) {
      // No tide model here (or it failed to load): the page stays as it was.
    } finally {
      if (rendering === key) rendering = '';
    }
  }

  // Redraw from the same forecast when the language or length unit changes.
  function redraw() {
    const section = document.querySelector('.site-tides');
    const site = siteCoordinates();
    if (!section || !site || !shown || shown.key !== `${site.lat},${site.lon}`) return;
    if (section.dataset.unit === lengthUnit() && section.dataset.language === pageLanguage()) return;
    section.replaceWith(buildSection(shown.forecast, site));
  }

  function start() {
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      (window.requestIdleCallback || (callback => setTimeout(callback, 200)))(() => { scheduled = false; render(); });
    };
    const begin = () => {
      schedule();
      // dive-site.html renders the record (and may replace it) after load.
      new MutationObserver(() => {
        const site = siteCoordinates();
        const section = document.querySelector('.site-tides');
        if (site && (!section || section.dataset.siteTidesFor !== `${site.lat},${site.lon}`)) schedule();
      }).observe(document.body, { childList: true, subtree: true });
      window.addEventListener('diveatlas:language-change', () => setTimeout(redraw, 0));
      new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      document.addEventListener('click', event => {
        if (event.target.closest?.('[data-length-unit]')) setTimeout(redraw, 0);
      });
      // A page left open (or reopened from the background) shows the current tide.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && shown && Date.now() - shown.forecast.now >= REFRESH_MS) render(true);
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
  }

  return Object.freeze({ localDayKey, localDayStart, utcOffsetLabel, turningPoints, tideDays, formatHeight, dayLabel, start });
});
