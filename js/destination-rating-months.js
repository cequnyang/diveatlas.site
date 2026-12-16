// "DiveAtlas Rating by month" on destination landing pages.
// js/seo-list-card-ratings.js loads this after the rating grid is ready and
// passes the shortlist cards' coordinates. Each month shows the median rating
// of those recorded sites, so the strip stays local to the destination rather
// than claiming destination-wide seasonal data.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationRatingMonths = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const TOP_BAND = 3;

  function median(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  // scoresBySite: one array of 12 monthly scores (null when unknown) per site.
  function monthlyMedians(scoresBySite) {
    return Array.from({length:12}, (_, month) => {
      const value = median(scoresBySite.map(scores => scores?.[month]));
      return value == null ? null : Math.round(value);
    });
  }

  // Months within a few points of the peak. Null when ratings are missing for
  // most of the year; "flat" when nearly every month is in the top band.
  function bestMonths(medians) {
    const known = medians.filter(Number.isFinite);
    if (known.length < 9) return null;
    const peak = Math.max(...known);
    const months = medians.map((score, index) => Number.isFinite(score) && score >= peak - TOP_BAND ? index : -1)
      .filter(index => index >= 0);
    return {peak, months, flat:months.length >= 10};
  }

  // Name consecutive months as ranges: [11, 0, 1, 4] -> "Dec–Feb, May".
  function monthRanges(months, label) {
    const set = new Set(months);
    if (!set.size) return '';
    if (set.size === 12) return `${label(0)}–${label(11)}`;
    let start = 0;
    while (set.has((start + 11) % 12) && set.has(start)) start = (start + 1) % 12;
    const parts = [];
    for (let step = 0; step < 12; step += 1) {
      const month = (start + step) % 12;
      if (!set.has(month) || set.has((month + 11) % 12)) continue;
      let end = month;
      while (set.has((end + 1) % 12) && (end + 1) % 12 !== month) end = (end + 1) % 12;
      parts.push(end === month ? label(month) : `${label(month)}–${label(end)}`);
    }
    return parts.join(', ');
  }

  function render({panel, medians, siteCount, t, locale, currentMonth}) {
    const best = bestMonths(medians);
    let block = panel.querySelector('.destination-rating-months');
    if (!best) {
      block?.remove();
      return null;
    }
    const short = new Intl.DateTimeFormat(locale, {month:'short', timeZone:'UTC'});
    const long = new Intl.DateTimeFormat(locale, {month:'long', timeZone:'UTC'});
    const label = month => short.format(new Date(Date.UTC(2020, month, 1)));
    const longLabel = month => long.format(new Date(Date.UTC(2020, month, 1)));
    if (!block) {
      block = document.createElement('div');
      block.className = 'destination-rating-months';
      const evidence = panel.querySelector('.destination-evidence');
      evidence ? evidence.before(block) : panel.append(block);
    }
    block.replaceChildren();
    const heading = document.createElement('h3');
    heading.className = 'destination-rating-months__title';
    heading.id = 'destination-rating-months-title';
    heading.textContent = t('ratingTitle');
    const summary = document.createElement('p');
    summary.className = 'destination-rating-months__best';
    summary.textContent = best.flat ? t('ratingFlat') : t('ratingBest').replace('{months}', monthRanges(best.months, label));
    const list = document.createElement('ol');
    list.className = 'destination-rating-months__bars';
    list.setAttribute('aria-labelledby', heading.id);
    const top = new Set(best.months);
    // Bars span this year's range (with headroom) so a few points show;
    // the printed score keeps the absolute value.
    const known = medians.filter(Number.isFinite);
    const floor = Math.max(0, Math.min(...known) - 8);
    const span = Math.max(1, best.peak - floor);
    medians.forEach((score, month) => {
      const item = document.createElement('li');
      item.className = 'destination-rating-months__month';
      if (!best.flat && top.has(month)) item.dataset.best = '';
      if (month === currentMonth) item.dataset.current = '';
      const bar = document.createElement('span');
      bar.className = 'destination-rating-months__bar';
      bar.style.setProperty('--level', String(Number.isFinite(score) ? Math.round(100 * (score - floor) / span) : 0));
      bar.setAttribute('aria-hidden', 'true');
      const value = document.createElement('span');
      value.className = 'destination-rating-months__score';
      value.textContent = Number.isFinite(score) ? String(score) : '–';
      value.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'destination-rating-months__label';
      name.textContent = label(month);
      name.setAttribute('aria-hidden', 'true');
      const spoken = document.createElement('span');
      spoken.className = 'sr-only';
      spoken.textContent = `${longLabel(month)}: ${Number.isFinite(score) ? `${score}/100` : '–'}${month === currentMonth ? ` (${t('ratingNow')})` : ''}`;
      item.append(value, bar, name, spoken);
      list.append(item);
    });
    const note = document.createElement('p');
    note.className = 'destination-rating-months__note';
    note.textContent = t('ratingNote').replace('{count}', String(siteCount));
    block.append(heading, summary, list, note);
    return block;
  }

  return {median, monthlyMedians, bestMonths, monthRanges, render};
});
