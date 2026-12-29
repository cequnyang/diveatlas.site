// "DiveAtlas Rating by month" on dive-site.html. Built static pages already carry
// the same section, written at build time (tools/detail_page_extras.py); this
// writes the identical markup in the browser for the shared page. The twelve
// scores come from the one small shard of datasets/site-months/ (js/site-months.js,
// the same scores as datasets/dive-site-monthly-ratings.json.gz), not the whole
// catalogue's ratings. The section sits straight after the facts, below
// "Marine life recorded nearby" and "When to dive". A site without scores gets none.
// Keep the markup and the wording in step with tools/detail_page_extras.py.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasSiteSeason = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') api.start();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STYLE_URL = '/assets/site-season.css?v=4';
  // The loader's own ?v= is the shards' content hash: tools/build_site_monthly_ratings.js keeps it in step.
  const MONTHS_SCRIPT = '/js/site-months.js?v=ee205479a3fbc7f1';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const CARD_LABELS = { Challenging: 'Not ideal', Fair: 'Okay', Good: 'Good', Excellent: 'Great' };
  const BEST_MONTH_MARGIN = 2;  // months this close to the peak count as "best"
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  function ratingLabel(score, thresholds) {
    if (score >= thresholds.excellent) return 'Excellent';
    if (score >= thresholds.good) return 'Good';
    if (score >= thresholds.fair) return 'Fair';
    return 'Challenging';
  }

  // Name 1-based months as ranges, wrapping December into January.
  function monthRanges(months) {
    const chosen = [...new Set(months)].sort((a, b) => a - b);
    if (!chosen.length) return '';
    if (chosen.length === 12) return 'all year';
    const runs = [];
    for (const month of chosen) {
      if (runs.length && month === runs[runs.length - 1].at(-1) + 1) runs[runs.length - 1].push(month);
      else runs.push([month]);
    }
    if (runs.length > 1 && runs[0][0] === 1 && runs.at(-1).at(-1) === 12) runs[0] = [...runs.pop(), ...runs[0]];
    const names = runs.map(run => run.length === 1 ? MONTHS[run[0] - 1] : `${MONTHS[run[0] - 1]}–${MONTHS[run.at(-1) - 1]}`);
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  }

  function facts(scores, thresholds) {
    const rated = scores.map((score, index) => [index + 1, score]).filter(([, score]) => score != null);
    const peak = Math.max(...rated.map(([, score]) => score));
    const low = Math.min(...rated.map(([, score]) => score));
    return {
      peak, low, rated,
      best: rated.filter(([, score]) => score >= peak - BEST_MONTH_MARGIN).map(([month]) => month),
      worst: rated.filter(([, score]) => score === low).map(([month]) => month),
      flat: peak - low <= BEST_MONTH_MARGIN,
      peakLabel: ratingLabel(peak, thresholds), lowLabel: ratingLabel(low, thresholds)
    };
  }

  function summary(scores, thresholds) {
    const f = facts(scores, thresholds);
    if (f.flat) {
      return `By DiveAtlas Rating, conditions here rate about the same all year: ${f.low}–${f.peak}/100 (${CARD_LABELS[f.peakLabel]}).`;
    }
    return `By DiveAtlas Rating, the best months to dive here are <strong>${monthRanges(f.best)}</strong> `
      + `(up to ${f.peak}/100, ${CARD_LABELS[f.peakLabel]}). `
      + `Lowest rated: ${monthRanges(f.worst)} (${f.low}/100, ${CARD_LABELS[f.lowLabel]}).`;
  }

  function sectionMarkup(scores, thresholds) {
    const f = facts(scores, thresholds);
    const cells = scores.map((score, index) => {
      const name = MONTHS[index];
      if (score == null) {
        return '<li class="season-month season-month--none"><span class="season-month__name">'
          + `<abbr title="${name}">${name.slice(0, 3)}</abbr></span><span class="season-month__score">–</span>`
          + '<span class="season-month__label">No rating</span></li>';
      }
      const band = ratingLabel(score, thresholds);
      return `<li class="season-month season-month--${band.toLowerCase()}" style="--season-score:${score}">`
        + `<span class="season-month__name"><abbr title="${name}">${name.slice(0, 3)}</abbr></span>`
        + `<span class="season-month__score">${score}</span>`
        + `<span class="season-month__label">${CARD_LABELS[band]}</span></li>`;
    }).join('');
    const attributes = {
      peak: f.peak, low: f.low, 'peak-label': f.peakLabel.toLowerCase(), 'low-label': f.lowLabel.toLowerCase(),
      best: f.best.join(','), worst: f.worst.join(','), flat: Number(f.flat)
    };
    return '<section class="detail-section season-section" aria-labelledby="season-heading" '
      + Object.entries(attributes).map(([key, value]) => `data-season-${key}="${value}"`).join(' ') + '>'
      + '<details class="site-disclosure season-disclosure">'
      + '<summary><h2 id="season-heading">DiveAtlas Rating by month</h2></summary>'
      + `<p class="season-summary">${summary(scores, thresholds)}</p>`
      + `<ol class="season-months" aria-label="DiveAtlas rating by month, out of 100">${cells}</ol>`
      + '</details>'
      + '<div class="season-source" data-info="About these scores" data-info-after=".season-disclosure" data-info-beside="summary">'
      + '<p class="season-note">Scores out of 100 for a typical month, modelled from water clarity, current, waves and '
      + 'water temperature, plus reef habitat, fish and heat-stress records. A planning guide, not a forecast: '
      + 'check local conditions before you dive.</p>'
      + '</div></section>';
  }

  function pageSite() {
    const main = document.querySelector('main');
    const facts = main?.querySelector(':scope > .facts-section');
    const id = String(main?.dataset.canonicalId || main?.dataset.siteId || '').toLowerCase();
    return facts && UUID.test(id) ? { main, facts, id } : null;
  }

  const settled = new Set();  // site ids answered, with or without scores
  let rendering = '';
  async function render() {
    const site = pageSite();
    if (!site || site.main.querySelector('.season-section')) return;
    if (settled.has(site.id) || rendering === site.id) return;
    rendering = site.id;
    try {
      const months = window.DiveAtlasSiteMonths;
      const data = months && await months.load(site.id);
      settled.add(site.id);
      if (!data || !data.scores.some(score => score != null)) return;
      const current = pageSite();
      if (!current || current.id !== site.id || current.main.querySelector('.season-section')) return;
      const [{ loadStylesheet }, { watchInfoNotes }] = await Promise.all([
        import('/js/section-styles.js?v=1'),
        import('/js/info-popover.js?v=2').catch(() => null)
      ]);
      await loadStylesheet(STYLE_URL);
      if (!watchInfoNotes) document.documentElement.classList.add('info-notes-plain');
      else watchInfoNotes();
      const template = document.createElement('template');
      template.innerHTML = sectionMarkup(data.scores, data.thresholds);
      const live = pageSite();
      if (!live || live.id !== site.id || live.main.querySelector('.season-section')) return;
      live.facts.after(template.content);
      // Words and month names in the page language (js/dive-site-detail-i18n.js
      // words the section when it loads after this, and on each language change).
      const language = document.documentElement.lang || 'en';
      if (!/^en(-|$)/.test(language)) window.DiveAtlasSiteDetailI18n?.setLanguage(language);
    } catch (error) {
      console.warn('DiveAtlas Rating by month could not be loaded.', error);
    } finally {
      rendering = '';
    }
  }

  // One request for the script, however often this is asked. Adding the tag changes the document, and the
  // observer below runs on every change: a tag added for each call would call again, without end, in
  // microtasks that never let the script arrive, and the page would stop responding.
  let monthsRequest = null;
  function loadMonths() {
    if (window.DiveAtlasSiteMonths) return Promise.resolve();
    return monthsRequest ||= new Promise(resolve => {
      const script = document.createElement('script');
      script.src = MONTHS_SCRIPT;
      script.onload = script.onerror = () => resolve();
      document.head.append(script);
    });
  }

  function start() {
    // dive-site.html renders the record after load; watch until the facts exist.
    const run = () => loadMonths().then(render);
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued || !pageSite()) return;
      queued = true;
      Promise.resolve().then(() => { queued = false; run(); });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    run();
  }

  return Object.freeze({ monthRanges, summary, sectionMarkup, start });
});
