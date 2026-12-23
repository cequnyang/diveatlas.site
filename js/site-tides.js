// "Tides" on dive site pages: today's predicted water level as a line with its
// highs and lows, and the highs and lows of the next two days in the site's local time, from the same EOT20 tide model the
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
  const STYLE_URL = '/assets/site-tides.css?v=3';
  const STEP_MS = 10 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const DAYS = 3;
  const REFRESH_MS = 15 * 60 * 1000;
  const FEET_PER_METER = 3.28084;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CHART_HEIGHT = 156;
  const LABEL_ROOM = 36;    // two 12px lines above a high or below a low
  const LABEL_GAP = 6;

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

  // Each of the `count` local days from `fromUtc` with its samples, midnight to midnight.
  function daySpans(series, timezone, fromUtc, count = DAYS) {
    const ordered = [...new Map(series.filter(point => Number.isFinite(point.level_m))
      .map(point => [point.time_utc, point])).values()].sort((a, b) => a.time_utc - b.time_utc);
    const spans = [];
    let start = localDayStart(fromUtc, timezone);
    for (let index = 0; index < count; index += 1) {
      const end = localDayStart(start + 26 * HOUR_MS, timezone);
      spans.push({ start, end, series: ordered.filter(point => point.time_utc >= start && point.time_utc <= end) });
      start = end;
    }
    return spans;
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

  // Centres for labels of the given widths, one per point in left-to-right
  // order: each as near its point as it can be without leaving 0..width or
  // covering the one before it.
  function labelCentres(points, sizes, width) {
    const centres = points.map((x, index) => Math.min(Math.max(x, sizes[index] / 2), width - sizes[index] / 2));
    const apart = index => (sizes[index] + sizes[index + 1]) / 2 + LABEL_GAP;
    for (let index = 1; index < centres.length; index += 1) {
      centres[index] = Math.max(centres[index], centres[index - 1] + apart(index - 1));
    }
    for (let index = centres.length - 1; index >= 0; index -= 1) {
      const limit = index === centres.length - 1 ? width - sizes[index] / 2 : centres[index + 1] - apart(index);
      centres[index] = Math.min(centres[index], limit);
    }
    return centres;
  }

  function svgNode(parent, name, attributes, text) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }

  function translate(text) {
    return window.DiveAtlasSiteDetailI18n?.translate(text) || text;
  }

  // The lowest and highest water a day's chart shows, mean sea level included.
  function levelRange(series) {
    const levels = [0, ...series.map(point => point.level_m)];
    return { top: Math.max(...levels), bottom: Math.min(...levels) };
  }

  // Heights of one day's chart. Today's is CHART_HEIGHT; the other days use its
  // pixels per metre, so a larger range looks larger, and are only as tall as
  // their curve and labels need.
  function chartScale(day, turns, todaySeries) {
    const today = levelRange(todaySeries);
    const perMetre = (CHART_HEIGHT - 2 * LABEL_ROOM) / ((today.top - today.bottom) || 1);
    const { top, bottom } = levelRange(day.series);
    const room = (kind, edge) => Math.max(3, ...turns.filter(turn => turn.kind === kind)
      .map(turn => LABEL_ROOM - Math.abs(edge - turn.level_m) * perMetre));
    const above = day.series === todaySeries ? LABEL_ROOM : room('high', top);
    const below = day.series === todaySeries ? LABEL_ROOM : room('low', bottom);
    return { top, perMetre, above, height: day.series === todaySeries
      ? CHART_HEIGHT : Math.ceil(above + (top - bottom) * perMetre + below) };
  }

  // A day's water level, drawn at the chart's real width so 12px text stays 12px.
  function drawDay(svg, width, day, unit, language) {
    const { span, turns, scale, timezone, now } = day;
    const x = time => (time - span.start) / (span.end - span.start) * width;
    const y = level => scale.above + (scale.top - level) * scale.perMetre;
    svg.setAttribute('viewBox', `0 0 ${width} ${scale.height}`);
    svg.replaceChildren();
    svgNode(svg, 'line', { class: 'site-tides__sea-level', stroke: 'currentColor', x1: 0, x2: width, y1: y(0), y2: y(0) });
    svgNode(svg, 'path', { class: 'site-tides__curve', fill: 'none', stroke: 'currentColor', d: span.series.map((point, index) =>
      `${index ? 'L' : 'M'}${x(point.time_utc).toFixed(1)} ${y(point.level_m).toFixed(1)}`).join('') });
    if (now && now.time >= span.start && now.time <= span.end) {
      svgNode(svg, 'circle', { class: 'site-tides__dot', fill: 'currentColor', cx: x(now.time), cy: y(now.level), r: 4 });
    }
    for (const kind of ['high', 'low']) {
      // The text is measured once it is in the chart: fonts differ too much to guess.
      const labels = turns.filter(turn => turn.kind === kind).map(turn => {
        const base = kind === 'high' ? y(turn.level_m) - 22 : y(turn.level_m) + 17;
        const group = svgNode(svg, 'g', { class: 'site-tides__mark', fill: 'currentColor', 'data-kind': kind });
        const label = { turn, texts: [
          svgNode(group, 'text', { class: 'site-tides__mark-time', y: base }, clock(turn.time_utc, timezone, language)),
          svgNode(group, 'text', { class: 'site-tides__mark-height', y: base + 14 }, formatHeight(turn.level_m, unit, language))
        ] };
        label.measure = () => { label.size = Math.ceil(Math.max(...label.texts.map(text => text.getComputedTextLength()))) + 2; };
        label.measure();
        return label;
      });
      // Where even then they cannot sit side by side, the least extreme ones give up their height.
      const crowded = () => labels.reduce((sum, label) => sum + label.size + LABEL_GAP, -LABEL_GAP) > width;
      const mildestFirst = [...labels].sort((a, b) => (kind === 'high' ? 1 : -1) * (a.turn.level_m - b.turn.level_m));
      for (const label of mildestFirst) {
        if (!crowded()) break;
        label.texts.pop().remove();
        label.measure();
      }
      const centres = labelCentres(labels.map(label => x(label.turn.time_utc)), labels.map(label => label.size), width);
      labels.forEach((label, index) => label.texts.forEach(text => text.setAttribute('x', centres[index])));
    }
  }

  // The chart of forecast.days[index]; `title` names the day for screen readers.
  function dayChart(forecast, index, title, unit, language) {
    const { timezone } = forecast;
    const span = forecast.spans[index];
    const { turns } = forecast.days[index];
    const day = { span, turns, timezone, scale: chartScale(span, turns, forecast.spans[0].series),
      now: index ? null : { time: forecast.now, level: forecast.level_m } };
    const box = el('div', 'site-tides__chart');
    box.style.height = `${day.scale.height}px`;
    const svg = svgNode(box, 'svg', { role: 'img', 'data-i18n-ignore': '' });
    svg.setAttribute('aria-label', `${title}: ${turns.map(turn =>
      `${translate(turn.kind === 'high' ? 'High tide' : 'Low tide')} ${clock(turn.time_utc, timezone, language)} ${
        formatHeight(turn.level_m, unit, language)}`).join(', ')}`);
    let drawn = 0;
    let awaitingFonts = Boolean(document.fonts);
    const draw = () => {
      const width = Math.round(box.clientWidth);
      if (!width || width === drawn) return;
      drawn = width;
      drawDay(svg, width, day, unit, language);
      if (!awaitingFonts) return;
      awaitingFonts = false;
      // A web font that arrives after this changes the labels' widths.
      document.fonts.ready.then(() => {
        drawn = 0;
        draw();
      });
    };
    if ('ResizeObserver' in window) new ResizeObserver(draw).observe(box);
    else setTimeout(draw, 0);
    return box;
  }

  // forecast: {now, level_m, rising, timezone, days, spans: [{start, end, series}] per day}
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
    const arrow = el('span', 'site-tides__arrow');
    arrow.setAttribute('aria-hidden', 'true');
    now.append(el('span', 'site-tides__now-label', 'Now'), plain('strong', 'site-tides__level', formatHeight(forecast.level_m, unit, language)),
      arrow, el('span', 'site-tides__trend', forecast.rising ? 'Rising' : 'Falling'));
    head.append(heading, now);

    const more = el('details', 'site-disclosure site-tides__more');
    more.append(el('summary', '', 'Next 2 days'));
    const list = el('ol', 'site-tides__days');
    forecast.days.slice(1).forEach((day, offset) => {
      const index = offset + 1;
      const item = el('li', 'site-tides__day');
      item.dataset.date = day.key;
      const title = el('h3', 'site-tides__day-title');
      const name = dayLabel(index, day.noon_utc, timezone, language);
      const date = dayDate(day.noon_utc, timezone, language);
      title.append(plain('span', 'site-tides__day-name', name), plain('span', 'site-tides__day-date', date));
      item.append(title, dayChart(forecast, index, `${name}, ${date}`, unit, language));
      list.append(item);
    });
    more.append(list);

    const note = el('p', 'site-tides__note');
    const zone = plain('span', 'site-tides__zone', utcOffsetLabel(forecast.now, timezone));
    const credit = plain('a', 'site-tides__credit', 'EOT20');
    credit.href = 'https://doi.org/10.17882/79489';
    credit.target = '_blank';
    credit.rel = 'noopener noreferrer';
    note.append(el('span', '', 'Local time'), document.createTextNode(': '), zone, document.createTextNode(' · '),
      el('span', '', 'Check local tide tables before diving.'));
    const source = el('div', 'site-tides__source');
    source.dataset.info = 'About these tides';
    const method = el('p', '');
    method.append(el('span', '', 'Model estimate relative to mean sea level. Reefs, channels and harbours can differ.'),
      document.createTextNode(' '), credit);
    source.append(method);
    section.append(head, dayChart(forecast, 0, translate('Tides'), unit, language), more, note, source);
    return section;
  }

  // Tides and Getting there share one row (js/site-airports.js does the same, so
  // either may arrive first). It goes above the source evidence.
  function sitePlan(main) {
    let plan = main.querySelector(':scope > .site-plan');
    if (plan) return plan;
    plan = el('div', 'site-plan');
    const sources = [...main.children].find(child => child.matches('.record-evidence, .source-section, .data-note'));
    if (sources) sources.before(plan);
    else {
      const after = [...main.children].filter(child =>
        child.matches('.facts-section, .site-species, .monthly-conditions-section, .season-section')).pop();
      if (!after) return null;
      after.after(plan);
    }
    return plan;
  }

  function insertSection(section) {
    const main = document.querySelector('main');
    const plan = main && sitePlan(main);
    if (!plan) return false;
    plan.prepend(section);
    return true;
  }

  // Requested when the script starts; the section waits until it applies.
  let styles = null;
  function ensureStyles() {
    // Without the popover module the source notes stay as text in the page.
    styles ||= Promise.all([
      import('/js/section-styles.js?v=1').then(module => module.loadStylesheet(STYLE_URL)).catch(() => {}),
      import('/js/info-popover.js?v=1').then(module => module.watchInfoNotes())
        .catch(() => document.documentElement.classList.add('info-notes-plain'))
    ]);
    return styles;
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
    return { now, level_m: current.level_m, rising: current.rising, timezone, days,
      spans: daySpans([...first, ...second], timezone, now) };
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
      await ensureStyles();
      const current = siteCoordinates();
      if (!current || `${current.lat},${current.lon}` !== key) return;
      const previous = document.querySelector('.site-tides');
      if (!forecast) {
        previous?.remove();
        return;
      }
      shown = { key, forecast };
      const section = buildSection(forecast, site);
      if (previous) replaceSection(previous, section);
      else insertSection(section);
    } catch (_) {
      // No tide model here (or it failed to load): the page stays as it was.
    } finally {
      if (rendering === key) rendering = '';
    }
  }

  // Keep the next days open across a redraw.
  function replaceSection(previous, section) {
    section.querySelector('details').open = previous.querySelector('details')?.open || false;
    previous.replaceWith(section);
  }

  // Redraw from the same forecast when the language or length unit changes.
  function redraw() {
    const section = document.querySelector('.site-tides');
    const site = siteCoordinates();
    if (!section || !site || !shown || shown.key !== `${site.lat},${site.lon}`) return;
    if (section.dataset.unit === lengthUnit() && section.dataset.language === pageLanguage()) return;
    replaceSection(section, buildSection(shown.forecast, site));
  }

  function start() {
    ensureStyles();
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

  return Object.freeze({ localDayKey, localDayStart, utcOffsetLabel, turningPoints, tideDays, daySpans, chartScale, formatHeight, dayLabel, labelCentres, start });
});
