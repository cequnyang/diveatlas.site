(() => {
  const page = document.querySelector('main.detail-page');
  const details = page?.querySelector('.facts-section');
  if (!page || !details) return;

  const localizedMonths = () => Array.from({ length:12 }, (_, index) =>
    new Intl.DateTimeFormat(document.documentElement.lang || 'en', { month:'short', timeZone:'UTC' })
      .format(new Date(Date.UTC(2020, index, 1))));
  let MONTHS = localizedMonths();
  const translate = value => window.DiveAtlasSiteDetailI18n?.translate(value) || value;
  const SERIES = Object.freeze([
    { key:'clarity', label:'Water clarity', tooltipLabel:'Clarity', unit:'m', kind:'line', color:'rgb(230, 126, 34)' },
    { key:'temperature', label:'Water temperature · 5 m', tooltipLabel:'Temp', unit:'°C', kind:'line', color:'rgb(180, 55, 65)' },
    { key:'current', label:'Current speed · 10 m', tooltipLabel:'Current', unit:'m/s', kind:'line', color:'rgb(53, 88, 166)' },
    { key:'waves', label:'Wave height', tooltipLabel:'Waves', unit:'m', kind:'line', color:'rgb(0, 158, 115)' }
  ]);
  const OVERALL_SCORE = Object.freeze({ key:'overallScore', label:'Overall condition score', tooltipLabel:'Score', unit:'0–100', kind:'bar', color:'var(--muted)',
    swatch:'linear-gradient(90deg, rgb(253, 231, 37), rgb(94, 201, 98) 25%, rgb(33, 145, 140) 50%, rgb(59, 82, 139) 75%, rgb(68, 1, 84))' });
  // Score bars use the map's Dive experience ramp (0 = yellow, 100 = deep violet) so a month's
  // color reads the same here as on the map; keep these stops in step with that legend.
  const SCORE_RAMP = Object.freeze([[0, [253, 231, 37]], [25, [94, 201, 98]], [50, [33, 145, 140]], [75, [59, 82, 139]], [100, [68, 1, 84]]]);
  function scoreRampColor(score) {
    const value = Math.max(0, Math.min(100, Number(score)));
    const upper = SCORE_RAMP.findIndex(([at]) => at >= value);
    const [rightAt, right] = SCORE_RAMP[upper];
    const [leftAt, left] = SCORE_RAMP[Math.max(0, upper - 1)];
    const position = rightAt === leftAt ? 0 : (value - leftAt) / (rightAt - leftAt);
    return `rgb(${left.map((channel, index) => Math.round(channel + (right[index] - channel) * position)).join(', ')})`;
  }
  const AXES = Object.freeze([
    { key:'clarity-temperature', series:[SERIES[0], SERIES[1]], side:'left', column:0 },
    { key:'current-waves', series:[SERIES[2], SERIES[3]], side:'right', column:0 },
    { key:OVERALL_SCORE.key, series:[OVERALL_SCORE], side:'left', column:1 }
  ]);
  const chart = document.createElement('section');
  // Without monthly conditions, the page's "DiveAtlas Rating by month" (when
  // the build added one) is the monthly view: an empty "When to dive" beside
  // it would claim there is no monthly data at all.
  function hideWhenRatedByMonth() {
    if (document.querySelector('.season-section')) chart.hidden = true;
  }
  chart.className = 'detail-section monthly-conditions-section';
  chart.setAttribute('aria-labelledby', 'monthly-conditions-heading');
  chart.innerHTML = `
    <h2 id="monthly-conditions-heading">When to dive</h2>
    <p class="monthly-conditions-status" role="status" aria-live="polite">Loading monthly estimates…</p>
    <div class="monthly-best-window" hidden>
      <p><span class="monthly-best-window-dot" aria-hidden="true"></span><strong class="monthly-best-window-label"></strong> <span class="monthly-best-window-months"></span></p>
    </div>
    <div class="monthly-conditions-chart" hidden></div>
    <div class="monthly-conditions-legend" aria-label="Chart legend"></div>
    <div class="monthly-exposure-suit" hidden>
      <h3 class="monthly-exposure-suit-heading">What to wear</h3>
      <ul class="monthly-exposure-suit-list"></ul>
      <div class="monthly-exposure-suit-source" data-info="About these suit suggestions" data-info-after=".monthly-exposure-suit-heading">
        <p class="monthly-exposure-suit-note">Suggested from typical water temperature at 5 m. Deeper water is often colder, and cold tolerance varies: ask local dive shops.</p>
      </div>
    </div>`;
  // After the facts, and after the marine life where it arrived first.
  (page.querySelector(':scope > .site-species') || details).after(chart);

  const status = chart.querySelector('.monthly-conditions-status');
  const plot = chart.querySelector('.monthly-conditions-chart');
  let started = false;
  let latestResults = null;
  // Page-local only: resizing and language changes preserve choices; reload resets them.
  const hiddenSeries = new Set();
  chart.querySelector('.monthly-conditions-legend').addEventListener('click', event => {
    const button = event.target.closest('button[data-series]');
    if (!button || button.disabled) return;
    const key = button.dataset.series;
    hiddenSeries.has(key) ? hiddenSeries.delete(key) : hiddenSeries.add(key);
    if (latestResults) render(latestResults);
    chart.querySelector(`button[data-series="${key}"]`)?.focus({ preventScroll:true });
  });

  function readCoordinates() {
    const schema = document.querySelector('script[type="application/ld+json"]');
    try {
      const data = JSON.parse(schema?.textContent || 'null');
      const geo = Array.isArray(data) ? data.find(item => item?.geo)?.geo : data?.geo;
      const lat = Number(geo?.latitude), lng = Number(geo?.longitude);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    } catch (_) { return null; }
  }

  function loadScript(src, async = true) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = async;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.append(script);
    });
  }

  async function loadModules() {
    const modules = [
      ['/js/current-math.js', 'DiveAtlasCurrentMath'],
      ['/js/current-tile-cache.js', 'DiveAtlasCurrentTileCache'],
      ['/js/regional-currents.js', 'DiveAtlasRegionalCurrents'],
      ['/js/waves-view.js', 'DiveAtlasWavesView'],
      ['/js/temperature-query.js', 'DiveAtlasTemperatureQuery'],
      ['/js/water-clarity-query.js', 'DiveAtlasWaterClarityQuery'],
      ['/js/dive-conditions-model.js?v=5', 'DiveAtlasConditionsModel'],
      ['/js/dive-conditions-service.js', 'DiveAtlasConditionsService']
    ];
    // All requested at once and run in this order (async = false), instead of
    // one round trip after another: that chain was most of the wait on a slow link.
    await Promise.all(modules.filter(([, globalName]) => !window[globalName]).map(([src]) => loadScript(src, false)));
    for (const [, globalName] of modules) {
      if (!window[globalName]) throw new Error(`${globalName} did not initialize`);
    }
  }

  function formatValue(value, unit, digits = 1) {
    if (value == null || !Number.isFinite(Number(value))) return 'No data';
    const number = Number(value);
    const formatted = Number.isInteger(number) ? String(number) : number.toFixed(digits).replace(/\.0$/, '');
    return `${formatted} ${unit}`;
  }

  let bestWindowGlassSequence = 0;
  // The chart is rebuilt on resize and legend changes; one listener dismisses whichever render is live.
  let dismissInspection = null;
  let lastInspectedMonth = null;
  document.addEventListener('pointerdown', event => {
    if (dismissInspection && !plot.contains(event.target)) dismissInspection();
  }, true);

  function appendSvg(parent, name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    parent.append(element);
    return element;
  }

  function niceCeiling(value) {
    if (!(value > 0)) return 1;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const fraction = value / magnitude;
    const nice = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(candidate => candidate >= fraction);
    return (nice || 10) * magnitude;
  }

  function axisFor(axis, results) {
    const values = results.flatMap(result => axis.series
      .filter(series => series !== OVERALL_SCORE)
      .map(series => Number(result.metrics[series.key].value)))
      .filter(value => Number.isFinite(value) && value >= 0);
    const maxValue = values.length ? Math.max(...values) : 1;
    return { max:niceCeiling(maxValue * 1.08) };
  }

  function axisMaxFor(axis, results) {
    return axis.series.includes(OVERALL_SCORE) ? 100 : axisFor(axis, results).max;
  }

  function axisLabel(value, max) {
    if (max < 1) return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    if (max < 10 && !Number.isInteger(value)) return value.toFixed(1).replace(/\.0$/, '');
    return String(Math.round(value * 100) / 100);
  }

  function monthReadings(result) {
    const readings = SERIES.map(series => `${translate(series.label)}: ${formatValue(result.metrics[series.key].value, series.unit)}`);
    readings.push(`${translate(OVERALL_SCORE.tooltipLabel)}: ${result.overallScore == null ? translate('No data') : `${result.overallScore}/100`}`);
    return readings.join('; ');
  }

  // Water temperature in the unit chosen on the map, to the nearest degree.
  function temperatureRange(min, max) {
    let fahrenheit = false;
    try { fahrenheit = localStorage.getItem('diveatlas-temperature-unit') === 'F'; } catch (_) {}
    const [low, high] = [min, max].map(value => Math.round(fahrenheit ? value * 9 / 5 + 32 : value));
    return `${low === high ? low : `${low}–${high}`} ${fahrenheit ? '°F' : '°C'}`;
  }

  function renderExposureSuits(results) {
    const section = chart.querySelector('.monthly-exposure-suit');
    const plan = window.DiveAtlasConditionsModel?.exposureSuitPlan?.(results.map(result => ({
      month:result.month, temperature:result.metrics.temperature.value
    })));
    section.hidden = !plan;
    if (!plan) return;
    const list = section.querySelector('.monthly-exposure-suit-list');
    list.replaceChildren(...plan.runs.map(({ start, end, suits, min, max }) => {
      const item = document.createElement('li');
      item.dataset.suit = suits.map(suit => suit.key).join(' ');
      const months = document.createElement('span');
      months.className = 'monthly-exposure-suit-months';
      months.textContent = plan.allYear ? translate('All year') :
        start === end ? MONTHS[start - 1] : `${MONTHS[start - 1]}–${MONTHS[end - 1]}`;
      const label = document.createElement('strong');
      label.textContent = suits.map(suit => translate(suit.label)).join(' / ');
      const temperature = document.createElement('span');
      temperature.className = 'monthly-exposure-suit-temperature';
      temperature.setAttribute('data-i18n-ignore', '');
      temperature.textContent = temperatureRange(min, max);
      item.append(months, label, temperature);
      return item;
    }));
    section.querySelector('.monthly-exposure-suit-heading').textContent = translate('What to wear');
  }

  function render(results) {
    latestResults = results;
    MONTHS = localizedMonths();
    const summary = chart.querySelector('.monthly-best-window');
    const best = window.DiveAtlasConditionsModel?.bestOverallWindows(results);
    summary.hidden = !best;
    if (best) {
      summary.querySelector('.monthly-best-window-label').textContent = `${translate('Best overall window')}:`;
      summary.querySelector('.monthly-best-window-months').textContent = best.allYear ? translate('All year') :
        best.windows.map(({ start, end }) => start === end ? MONTHS[start - 1] : `${MONTHS[start - 1]}–${MONTHS[end - 1]}`).join(' · ');
    }
    renderExposureSuits(results);
    const available = results.reduce((count, result) => count + SERIES.filter(series =>
      result.metrics[series.key].value != null && Number.isFinite(Number(result.metrics[series.key].value))).length, 0);
    if (!available) {
      status.textContent = 'Monthly estimates are not available for this location.';
      chart.classList.add('is-unavailable');
      hideWhenRatedByMonth();
      return;
    }
    status.textContent = '';

    chart.querySelector('.monthly-conditions-legend').innerHTML = [...SERIES, OVERALL_SCORE].map(series => {
      // Zero is a real measurement; only absent/non-finite readings are missing.
      const hasData = results.some(result => {
        const value = series === OVERALL_SCORE ? result.overallScore : result.metrics[series.key].value;
        return value != null && Number.isFinite(Number(value));
      });
      return `<button type="button" class="monthly-conditions-legend-item" data-series="${series.key}" aria-pressed="${!hiddenSeries.has(series.key)}" data-kind="${series.kind}" ${hasData ? '' : `disabled title="${translate('No data')}" style="color:var(--muted);cursor:default"`}><i style="--series-color:${series.swatch || series.color}" aria-hidden="true"></i>${translate(series.label)} (${series.unit})</button>`;
    }).join('');

    // Keep the outside tick columns close to the canvas edge so the plot can use more width.
    const mobile = window.matchMedia('(max-width: 720px)').matches;
    // Match mobile SVG units to screen pixels so text does not shrink with the desktop canvas.
    const width = mobile ? Math.max(280, plot.getBoundingClientRect().width || 320) : 840;
    const height = mobile ? 229 : 237.5;
    const left = mobile ? 58 : 82, right = mobile ? 36 : 40, top = 11, bottom = mobile ? 26 : 29;
    const innerWidth = width - left - right, innerHeight = height - top - bottom;
    const axisLabelGap = mobile ? 8 : 12;
    const barWidth = Math.min(42, innerWidth / 14);
    // Keep the first and last bars inside the plot instead of letting them cover the outer tick labels.
    const dataLeft = left + barWidth / 2, dataRight = width - right - barWidth / 2;
    const dataWidth = dataRight - dataLeft;
    const xAt = month => dataLeft + ((month - 1) / 11) * dataWidth;
    const axisBySeries = new Map(AXES.flatMap(axis => axis.series.map(series => [series.key, axis])));
    const axes = new Map(AXES.map(axis => [axis.key, { max:axisMaxFor(axis, results) }]));
    const yAt = (series, value) => {
      const axis = axisBySeries.get(series.key);
      return top + innerHeight - (Number(value) / axes.get(axis.key).max) * innerHeight;
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'group');
    const chartAriaLabel = 'Monthly water clarity and water temperature share a vertical scale; current speed and wave height share another. Overall dive-condition score is shown as bars on its own scale. Hover the chart or focus it and use the arrow keys to read each month.';
    svg.setAttribute('aria-label', chartAriaLabel);
    // Like the map popup's month charts, the whole chart is one Tab stop and the arrow keys move between months.
    svg.setAttribute('tabindex', '0');
    const defs = appendSvg(svg, 'defs');
    for (const axis of AXES.filter(item => item.series.length === 2)) {
      const gradient = appendSvg(defs, 'linearGradient', {
        id:`${axis.key}-axis-gradient`, x1:'0%', y1:'0%', x2:'100%', y2:'100%'
      });
      appendSvg(gradient, 'stop', { offset:'0%', 'stop-color':axis.series[0].color });
      appendSvg(gradient, 'stop', { offset:'49%', 'stop-color':axis.series[0].color });
      appendSvg(gradient, 'stop', { offset:'51%', 'stop-color':axis.series[1].color });
      appendSvg(gradient, 'stop', { offset:'100%', 'stop-color':axis.series[1].color });
    }

    // Pair the measures with similar numeric ranges to reduce axis clutter; tooltips retain each
    // measurement's original unit so the shared scale does not erase the underlying readings.
    for (let tick = 0; tick <= 4; tick += 1) {
      const ratio = tick / 4;
      const y = top + innerHeight - ratio * innerHeight;
      appendSvg(svg, 'line', { x1:left, x2:width - right, y1:y, y2:y, class:'monthly-conditions-gridline' });
      AXES.forEach(({ key, series, side, column }) => {
        const max = axes.get(key).max;
        const value = max * ratio;
        const onLeft = side === 'left';
        if (series.length === 2) {
          const label = appendSvg(svg, 'text', {
            x:onLeft ? left - axisLabelGap : width - right + axisLabelGap, y:y + 4,
            'text-anchor':onLeft ? 'end' : 'start',
            class:'monthly-conditions-axis-label', style:`fill:url(#${key}-axis-gradient)`
          });
          label.textContent = axisLabel(value, max);
          label.setAttribute('aria-hidden', 'true');
          return;
        }
        series.forEach((item, seriesIndex) => {
          const seriesOffset = seriesIndex * 28;
          const axisColumnGap = mobile ? 28 : 38;
          const x = onLeft
            ? left - axisLabelGap - column * axisColumnGap - seriesOffset
            : width - right + axisLabelGap + column * axisColumnGap + seriesOffset;
          const label = appendSvg(svg, 'text', {
            x, y:y + 4, 'text-anchor':onLeft ? 'end' : 'start',
            class:'monthly-conditions-axis-label', style:`color:${item.color}`
          });
          label.textContent = axisLabel(value, max);
          label.setAttribute('aria-hidden', 'true');
        });
      });
    }

    // The month being inspected gets the same mark as the map popup's selected month: a column
    // tinted with that month's score color behind the bars, plus a bold month label.
    const activeColumnWidth = Math.min(barWidth + 18, dataWidth / 11 - 2);
    const activeColumn = appendSvg(svg, 'rect', { x:0, y:top - 6, width:activeColumnWidth, height:height - top + 6,
      rx:6, class:'monthly-conditions-active-column', 'aria-hidden':'true' });

    // Bars carry the score color, so the best window is drawn as a liquid-glass pill around the
    // month labels (matching the summary swatch) rather than as a stroke that would recolor the bars.
    const bestMonths = new Set(best ? results.filter(result => result.overallScore != null
      && Number.isFinite(Number(result.overallScore)) && result.overallScore >= best.threshold).map(result => result.month) : []);
    if (bestMonths.size) {
      // The chart re-renders in place, so gradient and filter ids must not repeat between renders.
      const id = `monthly-best-window-glass-${++bestWindowGlassSequence}`;
      const shadow = appendSvg(defs, 'filter', { id:`${id}-shadow`, x:'-10%', y:'-50%', width:'120%', height:'220%' });
      appendSvg(shadow, 'feDropShadow', { dx:0, dy:2, stdDeviation:2.5, 'flood-color':'#0f172a', class:'monthly-best-window-pill-drop' });
      const sheen = appendSvg(defs, 'linearGradient', { id:`${id}-sheen`, x1:0, y1:0, x2:0, y2:1 });
      appendSvg(sheen, 'stop', { offset:0, 'stop-color':'#fff', 'stop-opacity':.6 });
      appendSvg(sheen, 'stop', { offset:.52, 'stop-color':'#fff', 'stop-opacity':0 });
      appendSvg(sheen, 'stop', { offset:1, 'stop-color':'#fff', 'stop-opacity':.1 });
      const edge = appendSvg(defs, 'linearGradient', { id:`${id}-edge`, x1:0, y1:0, x2:0, y2:1 });
      appendSvg(edge, 'stop', { offset:0, 'stop-color':'#fff', 'stop-opacity':.95 });
      appendSvg(edge, 'stop', { offset:.55, 'stop-color':'#fff', 'stop-opacity':.2 });
      appendSvg(edge, 'stop', { offset:1, class:'monthly-best-window-pill-edge-low' });
      const pillHeight = mobile ? 18 : 20;
      const pillY = height - 9 - (mobile ? 13 : 14);
      const pad = Math.min(barWidth / 2 + 4, dataWidth / 22 - 1);
      for (let month = 1; month <= 12; month += 1) {
        if (!bestMonths.has(month) || bestMonths.has(month - 1)) continue;
        let end = month;
        while (bestMonths.has(end + 1)) end += 1;
        const x = xAt(month) - pad, w = xAt(end) - xAt(month) + pad * 2;
        const group = appendSvg(svg, 'g', { class:'monthly-best-window-pill', 'aria-hidden':'true' });
        appendSvg(group, 'rect', { x, y:pillY, width:w, height:pillHeight, rx:pillHeight / 2,
          class:'monthly-best-window-pill-base', filter:`url(#${id}-shadow)` });
        appendSvg(group, 'rect', { x, y:pillY, width:w, height:pillHeight, rx:pillHeight / 2,
          class:'monthly-best-window-pill-sheen', fill:`url(#${id}-sheen)` });
        appendSvg(group, 'rect', { x:x + .5, y:pillY + .5, width:w - 1, height:pillHeight - 1, rx:(pillHeight - 1) / 2,
          fill:'none', stroke:`url(#${id}-edge)`, 'stroke-width':1 });
      }
    }

    const markTargets = [];
    for (const result of results) {
      const score = result.overallScore;
      if (hiddenSeries.has(OVERALL_SCORE.key)) continue;
      if (score == null || !Number.isFinite(Number(score))) continue;
      const x = xAt(result.month), y = yAt(OVERALL_SCORE, score);
      const color = scoreRampColor(score);
      const rect = appendSvg(svg, 'rect', { x:x - barWidth / 2, y, width:barWidth, height:top + innerHeight - y,
        rx:4, fill:color, stroke:color, class:`monthly-conditions-bar${bestMonths.has(result.month) ? ' is-best-window' : ''}` });
      rect.dataset.month = String(result.month);
      rect.setAttribute('aria-label', `${MONTHS[result.month - 1]}. ${monthReadings(result)}`);
      markTargets.push({ element:rect, result, x, y });
    }

    for (const series of SERIES) {
      if (hiddenSeries.has(series.key)) continue;
      let segment = [];
      const segments = [];
      for (const result of results) {
        const metric = result.metrics[series.key];
        if (metric.value == null || !Number.isFinite(Number(metric.value))) {
          if (segment.length) segments.push(segment);
          segment = [];
        } else segment.push({ result, metric, x:xAt(result.month), y:yAt(series, metric.value) });
      }
      if (segment.length) segments.push(segment);
      for (const points of segments) {
        if (points.length > 1) {
          const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
          appendSvg(svg, 'path', { d:path, fill:'none', stroke:series.color, 'stroke-width':3.5,
            'stroke-linecap':'round', 'stroke-linejoin':'round', class:'monthly-conditions-line' });
        }
        for (const point of points) {
          const circle = appendSvg(svg, 'circle', { cx:point.x, cy:point.y, r:5.5, fill:series.color,
            stroke:'var(--panel-solid)', 'stroke-width':2, class:'monthly-conditions-point' });
          circle.dataset.month = String(point.result.month);
          circle.setAttribute('aria-label', `${MONTHS[point.result.month - 1]}. ${monthReadings(point.result)}`);
          markTargets.push({ element:circle, result:point.result, x:point.x, y:point.y });
        }
      }
    }

    const monthLabels = new Map();
    for (let month = 1; month <= 12; month += 1) {
      const label = appendSvg(svg, 'text', { x:xAt(month), y:height - 9, 'text-anchor':'middle',
        class:`monthly-conditions-month${bestMonths.has(month) ? ' is-best-window' : ''}` });
      label.textContent = MONTHS[month - 1];
      monthLabels.set(month, label);
      if (mobile && dataWidth / 11 < 24) {
        label.textContent = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
          month:'narrow', timeZone:'UTC'
        }).format(new Date(Date.UTC(2020, month - 1, 1)));
        label.setAttribute('aria-label', MONTHS[month - 1]);
      }
    }

    // The inspected month's score sits above its bar in a liquid-glass pill tinted with the bar
    // color, the same mark as the map popup's selected month. It is drawn last so lines pass under it.
    const pillId = `monthly-active-pill-${++bestWindowGlassSequence}`;
    const pillShadow = appendSvg(defs, 'filter', { id:`${pillId}-shadow`, x:'-30%', y:'-50%', width:'160%', height:'220%' });
    appendSvg(pillShadow, 'feDropShadow', { dx:0, dy:2, stdDeviation:2.5, 'flood-color':'#0f172a', class:'monthly-active-pill-drop' });
    const pillSheen = appendSvg(defs, 'linearGradient', { id:`${pillId}-sheen`, x1:0, y1:0, x2:.45, y2:1 });
    appendSvg(pillSheen, 'stop', { offset:0, 'stop-color':'#fff', 'stop-opacity':.62 });
    appendSvg(pillSheen, 'stop', { offset:.5, 'stop-color':'#fff', 'stop-opacity':0 });
    appendSvg(pillSheen, 'stop', { offset:1, 'stop-color':'#fff', 'stop-opacity':.1 });
    const pillEdge = appendSvg(defs, 'linearGradient', { id:`${pillId}-edge`, x1:0, y1:0, x2:.35, y2:1 });
    appendSvg(pillEdge, 'stop', { offset:0, 'stop-color':'#fff', 'stop-opacity':.95 });
    appendSvg(pillEdge, 'stop', { offset:.55, 'stop-color':'#fff', 'stop-opacity':.2 });
    appendSvg(pillEdge, 'stop', { offset:1, class:'monthly-active-pill-edge-low' });
    const pillWidth = mobile ? 32 : 38, pillHeight = mobile ? 18 : 20;
    const activePill = appendSvg(svg, 'g', { class:'monthly-active-pill', 'aria-hidden':'true' });
    const pillBase = appendSvg(activePill, 'rect', { width:pillWidth, height:pillHeight, rx:pillHeight / 2,
      class:'monthly-active-pill-base', filter:`url(#${pillId}-shadow)` });
    const pillShine = appendSvg(activePill, 'rect', { width:pillWidth, height:pillHeight, rx:pillHeight / 2,
      class:'monthly-active-pill-sheen', fill:`url(#${pillId}-sheen)` });
    const pillRim = appendSvg(activePill, 'rect', { width:pillWidth - 1, height:pillHeight - 1, rx:(pillHeight - 1) / 2,
      fill:'none', stroke:`url(#${pillId}-edge)`, 'stroke-width':1 });
    const pillText = appendSvg(activePill, 'text', { 'text-anchor':'middle', class:'monthly-active-pill-text' });

    // An HTML sibling samples the rendered chart behind it. A foreignObject
    // inside SVG can report backdrop-filter while leaving SVG marks unblurred.
    const tooltip = document.createElement('div');
    tooltip.className = 'monthly-conditions-tooltip monthly-conditions-tooltip-html';
    tooltip.setAttribute('aria-hidden', 'true');
    const visibleSeries = [...SERIES, OVERALL_SCORE].filter(series => !hiddenSeries.has(series.key));
    // The tooltip sizes to its rows (CSS width: max-content); it is measured each time it is filled.
    let tooltipWidth = 0, tooltipHeight = 0;
    const tooltipTitle = document.createElement('strong');
    tooltipTitle.className = 'monthly-conditions-tooltip-html-title';
    tooltip.append(tooltipTitle);
    const tooltipRows = visibleSeries.map(series => {
      const row = document.createElement('div');
      row.className = 'monthly-conditions-tooltip-html-row';
      const swatch = document.createElement('i');
      swatch.style.background = series.swatch || series.color;
      const text = document.createElement('span');
      row.append(swatch, text);
      tooltip.append(row);
      return { text, swatch };
    });

    function hideTooltip() {
      tooltip.classList.remove('is-visible');
      tooltip.setAttribute('aria-hidden', 'true');
    }
    function showTooltip(result, targetX, targetY, pointerEvent) {
      tooltipTitle.textContent = MONTHS[result.month - 1];
      if (!visibleSeries.length) return;
      visibleSeries.forEach((series, index) => {
        const value = series === OVERALL_SCORE
          ? (result.overallScore == null ? translate('No data') : `${result.overallScore}/100`)
          : formatValue(result.metrics[series.key].value, series.unit);
        tooltipRows[index].text.textContent = `${translate(series.tooltipLabel)}: ${value}`;
        if (series === OVERALL_SCORE && result.overallScore != null) tooltipRows[index].swatch.style.background = scoreRampColor(result.overallScore);
      });
      tooltipWidth = tooltip.offsetWidth;
      tooltipHeight = tooltip.offsetHeight;
      // Beside the inspected month's column, flipping to its left near the right edge (as in the map
      // popup). A pointer centers it on the cursor's height; the keyboard anchors it at the bar top.
      const columnClearance = activeColumnWidth / 2 + 6;
      let x = targetX + columnClearance;
      if (x + tooltipWidth > width - 8) x = targetX - columnClearance - tooltipWidth;
      x = Math.max(8, Math.min(x, width - tooltipWidth - 8));
      const preferredY = pointerEvent ? targetY - tooltipHeight / 2 : targetY;
      let y = Math.max(top, Math.min(preferredY, height - bottom - tooltipHeight));
      if (mobile && pointerEvent?.pointerType === 'touch') {
        const matrix = svg.getScreenCTM();
        if (matrix) {
          // Position in screen pixels so the finger clearance stays constant at any SVG scale.
          const gap = 32;
          const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0;
          const safeTop = Math.max(8, headerBottom + 8);
          const screenHeight = tooltipHeight * matrix.d;
          const screenWidth = tooltipWidth * matrix.a;
          let screenY = pointerEvent.clientY - gap - screenHeight;
          if (screenY < safeTop) screenY = pointerEvent.clientY + gap;
          screenY = Math.max(safeTop, Math.min(screenY, window.innerHeight - screenHeight - 8));
          const screenX = Math.max(8, Math.min(pointerEvent.clientX - screenWidth / 2, window.innerWidth - screenWidth - 8));
          const position = svg.createSVGPoint();
          position.x = screenX;
          position.y = screenY;
          const local = position.matrixTransform(matrix.inverse());
          x = local.x;
          y = local.y;
          tooltip.style.transition = 'opacity 140ms ease-out, visibility 140ms ease-out';
        }
      }
      const svgBox = svg.getBoundingClientRect();
      const plotBox = plot.getBoundingClientRect();
      const scale = svgBox.width / width;
      tooltip.style.left = `${svgBox.left - plotBox.left + x * scale}px`;
      tooltip.style.top = `${svgBox.top - plotBox.top + y * scale}px`;
      tooltip.style.transform = `scale(${scale})`;
      tooltip.classList.add('is-visible');
      tooltip.setAttribute('aria-hidden', 'false');
    }
    let activeMonth = null;
    function setActiveMonth(month) {
      if (activeMonth === month) return;
      activeMonth = month;
      if (month != null) lastInspectedMonth = month;
      for (const target of markTargets) {
        target.element.classList.toggle('is-active', month != null && target.result.month === month);
      }
      for (const [labelMonth, label] of monthLabels) label.classList.toggle('is-active', labelMonth === month);
      activeColumn.classList.toggle('is-visible', month != null);
      if (month == null) {
        activePill.classList.remove('is-visible');
        return;
      }
      const score = resultByMonth.get(month)?.overallScore;
      const scored = score != null && Number.isFinite(Number(score)) && !hiddenSeries.has(OVERALL_SCORE.key);
      const tint = scored ? scoreRampColor(score) : 'var(--text)';
      activeColumn.setAttribute('x', xAt(month) - activeColumnWidth / 2);
      activeColumn.style.setProperty('--active-month-tint', tint);
      activePill.classList.toggle('is-visible', scored);
      if (!scored) return;
      // Near the top of the scale the pill overlaps the bar's top edge rather than leaving the chart.
      const pillX = Math.min(Math.max(xAt(month) - pillWidth / 2, 1), width - pillWidth - 1);
      const pillY = Math.max(0, yAt(OVERALL_SCORE, score) - pillHeight - 4);
      for (const rect of [pillBase, pillShine]) { rect.setAttribute('x', pillX); rect.setAttribute('y', pillY); }
      pillRim.setAttribute('x', pillX + .5);
      pillRim.setAttribute('y', pillY + .5);
      pillText.setAttribute('x', pillX + pillWidth / 2);
      pillText.setAttribute('y', pillY + pillHeight / 2 + (mobile ? 4.2 : 4.6));
      pillText.textContent = String(Math.round(Number(score)));
      activePill.style.setProperty('--active-month-tint', tint);
    }
    const resultByMonth = new Map(results.map(result => [result.month, result]));
    function inspectMonth(month, pointerEvent, pointerY) {
      const result = resultByMonth.get(month);
      if (!result) return;
      setActiveMonth(month);
      const score = Number(result.overallScore);
      const barAnchorY = result.overallScore != null && Number.isFinite(score) && !hiddenSeries.has(OVERALL_SCORE.key)
        ? yAt(OVERALL_SCORE, score) - pillHeight - 4 : top;
      showTooltip(result, xAt(month), pointerEvent ? pointerY : barAnchorY, pointerEvent);
      svg.setAttribute('aria-label', `${MONTHS[month - 1]}. ${monthReadings(result)}`);
    }
    function endInspection() {
      if (activeMonth == null) return;
      hideTooltip();
      setActiveMonth(null);
      svg.setAttribute('aria-label', chartAriaLabel);
    }
    function trackPointer(event) {
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const chartPoint = point.matrixTransform(svg.getScreenCTM().inverse());
      const month = Math.max(1, Math.min(12, Math.round(1 + ((chartPoint.x - dataLeft) / dataWidth) * 11)));
      inspectMonth(month, event, chartPoint.y);
    }
    svg.addEventListener('pointerdown', trackPointer);
    svg.addEventListener('pointermove', trackPointer);
    // A tap keeps its month until the next tap outside the chart; a scroll gesture cancels it.
    svg.addEventListener('pointercancel', endInspection);
    svg.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') endInspection(); });
    svg.addEventListener('focus', () => {
      inspectMonth(activeMonth ?? lastInspectedMonth ?? results[0]?.month);
    });
    svg.addEventListener('blur', endInspection);
    svg.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const months = results.map(result => result.month);
      const current = Math.max(0, months.indexOf(activeMonth ?? lastInspectedMonth));
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? months.length - 1
        : Math.max(0, Math.min(months.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1)));
      inspectMonth(months[next]);
    });
    dismissInspection = endInspection;

    plot.replaceChildren(svg, tooltip);
    plot.hidden = false;
  }

  async function load() {
    if (started) return;
    started = true;
    const location = readCoordinates();
    if (!location) {
      status.textContent = 'Monthly estimates are not available for this location.';
      hideWhenRatedByMonth();
      return;
    }
    try {
      await loadModules();
      // Query modules use root-relative dataset paths; detail pages are nested under /dive-sites/.
      const rootFetch = (input, options) => fetch(new URL(input, `${window.location.origin}/`), options);
      const temperature = window.DiveAtlasTemperatureQuery.createTemperatureQuery({ fetchImpl:rootFetch });
      const clarity = window.DiveAtlasWaterClarityQuery.createWaterClarityQuery({ fetchImpl:rootFetch });
      const current = window.DiveAtlasRegionalCurrents.createCurrentView({ L:null, map:null, fetchImpl:rootFetch });
      const waves = window.DiveAtlasWavesView.createWavesView({ L:null, map:null, fetchImpl:rootFetch });
      const service = window.DiveAtlasConditionsService.createDiveConditionsService({
        temperature, clarity, current, waves, model:window.DiveAtlasConditionsModel
      });
      const results = [];
      // Bound concurrent monthly work: each query can fetch and decode four source datasets.
      for (let start = 1; start <= 12; start += 3) {
        const batch = await Promise.all(Array.from({ length:Math.min(3, 13 - start) }, (_, offset) =>
          service.query(location, start + offset)));
        results.push(...batch);
      }
      render(results.map(result => ({
        month:result.month,
        overallScore:result.suitability.score,
        metrics:Object.fromEntries(SERIES.map(series => {
          const metric = result.metrics[series.key];
          return [series.key, { value:metric.value }];
        }))
      })));
    } catch (error) {
      console.warn('Monthly dive conditions could not be loaded:', error);
      status.textContent = 'Monthly estimates could not be loaded. Please try again later.';
    }
  }

  window.addEventListener('diveatlas:language-change', () => {
    MONTHS = localizedMonths();
    if (latestResults) render(latestResults);
  });

  document.addEventListener('click', event => {
    if (!event.target.closest?.('[data-temperature-unit]')) return;
    setTimeout(() => { if (latestResults) renderExposureSuits(latestResults); }, 0);
  });

  let chartWidth = 0;
  let resizeFrame = 0;
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const nextWidth = plot.getBoundingClientRect().width;
      if (!nextWidth || Math.abs(nextWidth - chartWidth) < 1) return;
      chartWidth = nextWidth;
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => { if (latestResults) render(latestResults); });
    }).observe(plot);
  }

  // The estimates are fetched once the page is idle after it loads, well before
  // "When to dive" is reached, so scrolling to it finds the chart drawn. Nothing
  // here runs before first paint. Scrolling to the section first loads it at once.
  function loadWhenIdle() {
    const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(() => void load(), { timeout:2000 }) : setTimeout(() => void load(), 500));
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once:true });
  }
  loadWhenIdle();

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void load();
    }, { rootMargin:'240px' });
    observer.observe(chart);
  } else void load();
})();
