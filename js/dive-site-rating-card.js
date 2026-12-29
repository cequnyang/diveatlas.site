(() => {
  const card = document.querySelector('.site-photo-gallery-rating');
  if (!card) return;

  const score = card.querySelector('.site-photo-gallery-rating__score');
  let scoreFitFrame = 0;
  function fitScoreText() {
    const parts = Array.from(score.querySelectorAll('.site-photo-gallery-rating__value, .site-photo-gallery-rating__level'));
    if (parts.length !== 2) return;
    // Always measure the CSS size again: a short translation or wider viewport
    // must recover its original typography. The brand is deliberately untouched.
    parts.forEach(part => part.style.removeProperty('font-size'));
    score.style.removeProperty('column-gap');
    const style = getComputedStyle(score);
    if (style.display !== 'flex' || style.flexDirection !== 'row') return;
    const available = score.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (available <= 0) return;
    const widths = parts.map(part => {
      const range = document.createRange();
      range.selectNodeContents(part);
      return range.getBoundingClientRect().width;
    });
    const naturalGap = parseFloat(style.columnGap) || 0;
    const total = widths.reduce((sum, width) => sum + width, 0);
    if (total + naturalGap <= available) return;
    const gap = Math.min(naturalGap, 4);
    score.style.columnGap = `${gap}px`;
    const scale = Math.min(1, (available - gap - 1) / total);
    parts.forEach(part => {
      part.style.fontSize = `${parseFloat(getComputedStyle(part).fontSize) * scale}px`;
    });
  }
  function scheduleScoreFit() {
    cancelAnimationFrame(scoreFitFrame);
    scoreFitFrame = requestAnimationFrame(fitScoreText);
  }
  // Translations can arrive after the language event; observe text rather than
  // relying on event ordering. Style changes are excluded to avoid feedback.
  new MutationObserver(scheduleScoreFit).observe(score, { childList: true, characterData: true, subtree: true });
  if ('ResizeObserver' in window) new ResizeObserver(scheduleScoreFit).observe(score);
  window.addEventListener('resize', scheduleScoreFit);
  document.fonts?.ready.then(scheduleScoreFit);
  const trendPanel = card.querySelector('.site-photo-gallery-rating__trend');
  const trendTitle = card.querySelector('.site-photo-gallery-rating__trend-title');
  const trendChart = card.querySelector('.site-photo-gallery-rating__trend-chart');
  const useGlassLayer = document.body.classList.contains('cinematic-pilot') && typeof trendPanel.showPopover === 'function';
  function positionGlassLayer() {
    if (!useGlassLayer || !trendPanel.matches(':popover-open')) return;
    const anchor = card.getBoundingClientRect();
    const mobile = matchMedia('(max-width: 720px)').matches;
    const width = Math.min(560, mobile ? innerWidth - 40 : anchor.width);
    Object.assign(trendPanel.style, {
      left: `${mobile ? anchor.left : anchor.right - width}px`,
      top: `${anchor.bottom}px`, width: `${width}px`
    });
  }
  function openGlassLayer() {
    if (!useGlassLayer) return;
    // A nested panel can report backdrop-filter while sampling only its card's
    // paint group. The native top layer samples the page beneath it, while the
    // unchanged DOM parent preserves hover, focus, and drag event delegation.
    if (!trendPanel.matches(':popover-open')) {
      const height = trendPanel.getBoundingClientRect().height || parseFloat(trendPanel.style.height) || 260;
      trendPanel.setAttribute('popover', 'manual');
      Object.assign(trendPanel.style, { position:'fixed', inset:'auto', margin:'0', height:`${height}px` });
      trendPanel.showPopover();
    }
    positionGlassLayer();
  }
  if (useGlassLayer) {
    window.addEventListener('scroll', positionGlassLayer, { passive:true });
    window.addEventListener('resize', positionGlassLayer, { passive:true });
    if ('ResizeObserver' in window) new ResizeObserver(positionGlassLayer).observe(card);
  }
  const trendHandle = document.createElement('button');
  trendHandle.className = 'site-photo-gallery-rating__trend-handle';
  trendHandle.type = 'button';
  trendHandle.setAttribute('aria-label', 'Collapse monthly rating chart');
  trendHandle.innerHTML = '<span aria-hidden="true"></span>';
  trendPanel.append(trendHandle);
  // The recommendation cards may be on the page already (generated pages) or
  // arrive after the score (live pages); bindRecommendations() covers both.
  let ratingRecommendations = null;
  let ratingTab = null;
  let outcome = null;
  const currentSiteId = document.querySelector('.detail-page')?.dataset.siteId || '';
  // Rank the full published catalog by distance, but sample at most this many
  // sites so opening the rating tab stays responsive as the catalog grows.
  const ratingRecommendationLimit = 512;
  let ratingCandidatePromise = null;
  const location = { lat:Number(card.dataset.ratingLat), lng:Number(card.dataset.ratingLng) };
  if (!Number.isFinite(location.lat) || !Number.isFinite(location.lng)) return;

  if (trendTitle) trendTitle.textContent = 'Monthly Rating';

  let trendDragStartY = null;
  let trendDragStartClip = 0;
  let trendDragPointerId = null;
  let trendDragStartedOnHandle = false;
  let trendHandleDragged = false;
  let trendCollapseAnimation = null;
  let trendReturnAnimation = null;
  const trendClip = amount => amount === 0 ? 'none' : `inset(0px 0px ${amount}px 0px round 14px)`;
  const cancelTrendAnimation = animation => {
    if (animation) animation.cancel();
  };
  const animateTrendClip = (fromClip, toClip, duration, finish) => {
    const animation = trendPanel.animate(
      [{ clipPath: fromClip }, { clipPath: toClip }],
      { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'forwards' }
    );
    animation.onfinish = () => {
      // Retain the final frame before removing the animation's fill. In particular,
      // a closed panel must stay clipped while its visibility/opacity styles settle.
      trendPanel.style.clipPath = toClip;
      finish();
      animation.cancel();
    };
    return animation;
  };
  const updateTrendDrag = clientY => {
    const distance = clientY - trendDragStartY;
    const collapseDistance = Math.min(trendPanel.getBoundingClientRect().height, Math.max(0, trendDragStartClip - distance));
    trendPanel.style.clipPath = trendClip(collapseDistance);
    trendHandleDragged = trendDragStartedOnHandle && Math.abs(distance) >= 8;
    return distance;
  };
  // Let desktop cursors drag the narrow panel itself; touch gestures stay on the handle.
  trendPanel.addEventListener('pointerdown', event => {
    const startedOnHandle = trendHandle.contains(event.target);
    if (event.pointerType === 'touch' && !startedOnHandle) return;
    if (event.pointerType === 'mouse' && (!window.matchMedia('(max-width: 720px)').matches || event.button !== 0)) return;
    if (!['touch', 'mouse'].includes(event.pointerType) && !startedOnHandle) return;
    const currentClip = getComputedStyle(trendPanel).clipPath;
    const clipValues = currentClip.match(/inset\(([^)]+)\)/)?.[1].split(/\s+/);
    trendDragStartClip = clipValues ? parseFloat(clipValues[2] || clipValues[0]) : 0;
    trendPanel.style.clipPath = currentClip;
    cancelTrendAnimation(trendCollapseAnimation);
    cancelTrendAnimation(trendReturnAnimation);
    trendCollapseAnimation = null;
    trendReturnAnimation = null;
    trendPanel.classList.remove('is-collapsing');
    trendDragStartY = event.clientY;
    trendDragPointerId = event.pointerId;
    trendDragStartedOnHandle = startedOnHandle;
    trendHandleDragged = false;
    trendPanel.classList.add('is-dragging');
    const captureTarget = startedOnHandle ? trendHandle : trendPanel;
    captureTarget.setPointerCapture?.(event.pointerId);
  });
  trendPanel.addEventListener('pointermove', event => {
    if (trendDragStartY == null || event.pointerId !== trendDragPointerId) return;
    updateTrendDrag(event.clientY);
  });
  trendPanel.addEventListener('pointerup', event => {
    if (trendDragStartY == null || event.pointerId !== trendDragPointerId) return;
    const distance = updateTrendDrag(event.clientY);
    trendDragStartY = null;
    trendDragPointerId = null;
    trendDragStartedOnHandle = false;
    trendPanel.classList.remove('is-dragging');
    // Include the preserved clip when a drag interrupts an in-progress animation.
    if (trendDragStartClip - distance >= 40) {
      const currentClip = trendPanel.style.clipPath;
      const panelHeight = trendPanel.getBoundingClientRect().height;
      const fullClip = trendClip(panelHeight);
      trendPanel.classList.add('is-collapsing');
      // Keep the open state until the clip animation finishes; otherwise the
      // closed-state styles replace the release frame before the upward motion can continue.
      trendCollapseAnimation = animateTrendClip(currentClip, fullClip, 260, () => {
        card.classList.add('is-trend-dismissed');
        card.classList.remove('show-rating-trend');
        trendPanel.classList.remove('is-collapsing');
        trendCollapseAnimation = null;
      });
    } else {
      const currentClip = trendPanel.style.clipPath;
      trendReturnAnimation = animateTrendClip(currentClip, trendClip(0), 160, () => {
        trendReturnAnimation = null;
      });
    }
  });
  trendPanel.addEventListener('pointercancel', event => {
    if (trendDragStartY == null || event.pointerId !== trendDragPointerId) return;
    const currentClip = getComputedStyle(trendPanel).clipPath;
    trendDragStartY = null;
    trendDragPointerId = null;
    trendDragStartedOnHandle = false;
    trendHandleDragged = false;
    trendPanel.classList.remove('is-dragging');
    trendReturnAnimation = animateTrendClip(currentClip, trendClip(0), 160, () => {
      trendReturnAnimation = null;
    });
  });
  trendHandle.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    if (trendHandleDragged) {
      trendHandleDragged = false;
      return;
    }
    card.classList.remove('show-rating-trend');
    card.classList.add('is-trend-dismissed');
  });

  const scoreLabels = Object.freeze({ Challenging:'Not ideal', Fair:'Okay', Good:'Good', Excellent:'Great' });
  const currentMonth = new Date().getMonth() + 1;
  const ratingSamples = new Map();
  const siteSlug = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dive-site';
  let trendPromise = null;
  let ratingStore = null;
  let currentRecommendationScore = NaN;
  let trendScores = null;
  // The twelve scores of a precomputed record that was checked against the data the page uses
  // (js/site-score-precomputed.js): the monthly chart shows these, with no grid.
  let precomputedYear = null;

  function renderRatingTrend(monthlyScores) {
    trendScores = monthlyScores;
    const width = 300;
    const chartBounds = trendChart.getBoundingClientRect();
    const scale = chartBounds.width > 0 ? chartBounds.width / width : 1;
    const height = chartBounds.height > 0 ? chartBounds.height / scale : 112;
    const detailScale = card.dataset.ratingTrendDetailScale === 'true';
    const left = detailScale ? 32 / scale : 18, right = 8, top = 20 / scale, bottom = 22 / scale;
    const availableScores = monthlyScores.filter(value => value != null);
    const minScore = availableScores.length ? Math.min(...availableScores) : 0;
    const maxScore = availableScores.length ? Math.max(...availableScores) : 100;
    // The pilot emphasizes small differences with one point of headroom on
    // either side. Constant series still have a nonzero, labelled range.
    const scoreRange = availableScores.length ? Math.max(20, maxScore - minScore) : 100;
    const domainMin = detailScale && availableScores.length
      ? Math.max(0, Math.floor(minScore - 1))
      : availableScores.length
        ? Math.max(0, Math.min((minScore + maxScore - scoreRange) / 2, 100 - scoreRange)) : 0;
    const domainMax = detailScale && availableScores.length
      ? Math.min(100, Math.ceil(maxScore + 1)) : Math.min(100, domainMin + scoreRange);
    const points = monthlyScores.map((value, index) => value == null ? null : ({
      x:left + index * (width - left - right) / 11,
      y:top + (domainMax - value) * (height - top - bottom) / (domainMax - domainMin),
      value
    }));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Monthly DiveAtlas rating scores from January to December');
    const ns = 'http://www.w3.org/2000/svg';
    // Label the zoomed axis explicitly so its actual range remains visible.
    if (detailScale) {
      for (const tick of [domainMin, (domainMin + domainMax) / 2, domainMax]) {
        const y = top + (domainMax - tick) * (height - top - bottom) / (domainMax - domainMin);
        const grid = document.createElementNS(ns, 'line');
        grid.setAttribute('x1', left);
        grid.setAttribute('x2', width - right);
        grid.setAttribute('y1', y);
        grid.setAttribute('y2', y);
        grid.setAttribute('stroke', 'var(--line)');
        grid.setAttribute('stroke-width', String(1 / scale));
        const label = document.createElementNS(ns, 'text');
        label.setAttribute('x', '0');
        label.setAttribute('y', y);
        label.setAttribute('dominant-baseline', 'middle');
        label.setAttribute('fill', 'var(--text-secondary)');
        label.setAttribute('font-size', String(11 / scale));
        label.textContent = tick;
        svg.append(grid, label);
      }
    }
    const line = document.createElementNS(ns, 'path');
    let penDown = false;
    line.setAttribute('d', points.map(point => {
      if (!point) { penDown = false; return ''; }
      const command = `${penDown ? 'L' : 'M'}${point.x},${point.y}`;
      penDown = true;
      return command;
    }).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'rgb(55, 104, 213)');
    line.setAttribute('stroke-width', String(3 / scale));
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('stroke-linejoin', 'round');
    svg.append(line);
    const labels = Array.from({ length:12 }, (_, index) =>
      new Intl.DateTimeFormat(document.documentElement.lang || 'en', { month:'short', timeZone:'UTC' })
        .format(new Date(Date.UTC(2020, index, 1))));
    const monthLabels = [];
    points.forEach((point, index) => {
      if (point) {
        const marker = document.createElementNS(ns, 'circle');
        marker.setAttribute('cx', point.x);
        marker.setAttribute('cy', point.y);
        marker.setAttribute('r', String(3.5 / scale));
        marker.setAttribute('fill', 'rgb(55, 104, 213)');
        const title = document.createElementNS(ns, 'title');
        title.textContent = `${labels[index]}: ${Math.round(point.value)}/100`;
        marker.append(title);
        svg.append(marker);
        const value = document.createElementNS(ns, 'text');
        value.setAttribute('x', point.x);
        value.setAttribute('y', Math.max(top + 10 / scale, point.y - 7 / scale));
        value.setAttribute('text-anchor', 'middle');
        value.setAttribute('fill', 'rgb(55, 104, 213)');
        value.setAttribute('font-size', String(13.2 / scale));
        value.setAttribute('font-weight', '700');
        value.textContent = String(detailScale ? Math.round(point.value * 100) / 100 : Math.round(point.value));
        svg.append(value);
      }
      const month = document.createElementNS(ns, 'text');
      month.setAttribute('x', left + index * (width - left - right) / 11);
      month.setAttribute('y', height - 4 / scale);
      month.setAttribute('text-anchor', 'middle');
      month.setAttribute('fill', 'currentColor');
      month.setAttribute('font-size', String((detailScale ? 11 : 9) / scale));
      month.setAttribute('font-weight', '700');
      month.textContent = labels[index];
      monthLabels.push(month);
      svg.append(month);
    });
    if (detailScale) {
      // Shared mobile CSS magnifies all SVG text with !important. Retain this
      // chart's pixel-normalized sizes so values and months cannot collide.
      svg.querySelectorAll('text').forEach(text => {
        text.style.setProperty('font-size', `${text.getAttribute('font-size')}px`, 'important');
      });
    }
    trendChart.replaceChildren(svg);
    // Measure rendered text: minimum font settings and translations can widen labels.
    const monthBounds = monthLabels.map(label => label.getBoundingClientRect());
    const labelsOverlap = monthBounds.some((bounds, index) =>
      index > 0 && monthBounds[index - 1].right + 2 > bounds.left);
    if (labelsOverlap) {
      const narrowMonth = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
        month:'narrow', timeZone:'UTC'
      });
      monthLabels.forEach((label, index) => {
        label.textContent = Array.from(narrowMonth.format(new Date(Date.UTC(2020, index, 1))))[0];
        label.setAttribute('aria-label', labels[index]);
        const title = document.createElementNS(ns, 'title');
        title.textContent = labels[index];
        label.append(title);
      });
    }
    trendChart.setAttribute('aria-label', monthlyScores.some(value => value != null)
      ? 'Monthly DiveAtlas rating scores. Focus a point to read its month and score.'
      : 'Monthly DiveAtlas rating scores are unavailable.');
  }

  window.addEventListener('diveatlas:language-change', () => {
    if (trendScores) renderRatingTrend(trendScores);
  });

  document.fonts?.ready.then(() => {
    if (trendScores) renderRatingTrend(trendScores);
  });

  let trendResizeFrame = 0;
  if ('ResizeObserver' in window) {
    const trendChartResizeObserver = new ResizeObserver(() => {
      if (!trendScores) return;
      cancelAnimationFrame(trendResizeFrame);
      trendResizeFrame = requestAnimationFrame(() => renderRatingTrend(trendScores));
    });
    trendChartResizeObserver.observe(trendChart);
  }

  async function loadRatingTrend(store) {
    if (score.dataset.status !== 'ready') return;
    if (trendPromise) return trendPromise;
    trendPromise = (async () => {
      if (precomputedYear) { renderRatingTrend([...precomputedYear]); return; }
      const values = [];
      for (let start = 1; start <= 12; start += 3) {
        const batch = await Promise.all(Array.from({ length:Math.min(3, 13 - start) }, (_, offset) =>
          store.sample(location, start + offset).then(result => result?.score == null ? null : Number(result.score)).catch(() => null)));
        values.push(...batch);
      }
      renderRatingTrend(values);
    })().catch(error => {
      trendPromise = null;
      trendChart.textContent = 'Monthly scores are unavailable.';
      console.warn('Monthly DiveAtlas ratings could not be calculated:', error);
    });
    return trendPromise;
  }

  const dismissedTrendClicks = new WeakSet();
  document.addEventListener('click', event => {
    if (trendPanel.contains(event.target) || getComputedStyle(trendPanel).visibility !== 'visible') return;
    dismissedTrendClicks.add(event);
    card.classList.remove('show-rating-trend');
    card.classList.add('is-trend-dismissed');
  }, true);
  card.addEventListener('pointerenter', event => {
    if (score.dataset.status !== 'ready') return;
    if (event.pointerType === 'touch' || trendDragStartY != null || trendCollapseAnimation || trendReturnAnimation) return;
    // Clipping changes hover hit testing. Only entering the rating card itself,
    // rather than the disappearing popup's footprint, is a deliberate reopen.
    const bounds = card.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    trendPanel.style.clipPath = trendClip(0);
    card.classList.remove('is-trend-dismissed');
    if (useGlassLayer) card.classList.add('show-rating-trend');
    openGlassLayer();
    void loadRatingTrend(ratingStore);
  });
  const leaveGlassLayer = event => {
    if (!useGlassLayer || event.pointerType !== 'mouse' || trendDragStartY != null || trendCollapseAnimation || trendReturnAnimation) return;
    if (!card.contains(event.relatedTarget)) card.classList.remove('show-rating-trend');
  };
  card.addEventListener('pointerleave', leaveGlassLayer);
  trendPanel.addEventListener('pointerleave', leaveGlassLayer);
  card.addEventListener('focusout', event => {
    if (useGlassLayer && !card.contains(event.relatedTarget)) card.classList.remove('show-rating-trend');
  });
  // Closing a captured drag produces pointerleave and can leave the handle focused.
  // Keep dismissal through those events; only a fresh pointer or keyboard entry reopens it.
  card.addEventListener('focusin', event => {
    if (score.dataset.status !== 'ready') return;
    if (!card.contains(event.relatedTarget) && trendDragStartY == null && !trendCollapseAnimation && !trendReturnAnimation) {
      trendPanel.style.clipPath = trendClip(0);
      card.classList.remove('is-trend-dismissed');
      // Touch focuses the card before its click toggles the panel; setting the
      // open class here would make that first tap immediately close it again.
      if (useGlassLayer && matchMedia('(hover: hover)').matches) card.classList.add('show-rating-trend');
      openGlassLayer();
    }
    void loadRatingTrend(ratingStore);
  });
  card.addEventListener('click', event => {
    if (score.dataset.status !== 'ready') return;
    if (trendPanel.contains(event.target) || dismissedTrendClicks.has(event)) return;
    if (event.pointerType === 'touch' || matchMedia('(hover: none)').matches) {
      trendPanel.style.clipPath = trendClip(0);
      card.classList.remove('is-trend-dismissed');
      card.classList.toggle('show-rating-trend');
      if (card.classList.contains('show-rating-trend')) openGlassLayer();
      void loadRatingTrend(ratingStore);
    }
  });

  function sampleRating(candidate, store) {
    const lat = Number(candidate.lat);
    const lng = Number(candidate.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve(null);
    const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    if (!ratingSamples.has(key)) {
      ratingSamples.set(key, store.sample({ lat, lng }, currentMonth)
        .then(result => result?.score == null ? null : Number(result.score))
        .catch(() => null));
    }
    return ratingSamples.get(key);
  }

  async function refreshStaticCardRatings(store, targetCards) {
    const cards = targetCards || [...document.querySelectorAll('.site-recommendations__group .site-recommendations__card')];
    for (const [index, card] of cards.entries()) {
      const score = card.querySelector('.site-recommendations__rating');
      const rating = await sampleRating({ lat:card.dataset.ratingLat, lon:card.dataset.ratingLng }, store);
      if (score) score.textContent = rating == null ? 'Rating unavailable' : `${Math.round(rating)}/100`;
      if ((index + 1) % 8 === 0) await new Promise(resolve => window.setTimeout(resolve, 0));
    }
  }

  function showRatingRecommendations(currentScore, store) {
    if (!ratingRecommendations) return;
    if (!Number.isFinite(currentScore)) {
      ratingRecommendations.recommendationTotal = 0;
      ratingRecommendations.recommendationRenderMore = null;
      window.DiveAtlasRecommendationCards?.configureExpansion(ratingRecommendations);
      const item = document.createElement('li');
      item.className = 'site-recommendations__empty';
      item.textContent = 'Current month rating is unavailable.';
      ratingRecommendations.replaceChildren(item);
      return;
    }
    if (ratingRecommendations.dataset.status === 'loading' || ratingRecommendations.dataset.status === 'ready') return;
    ratingRecommendations.dataset.status = 'loading';
    const status = document.createElement('li');
    status.className = 'site-recommendations__empty';
    status.textContent = 'Comparing ratings among nearby published dive sites…';
    ratingRecommendations.replaceChildren(status);

    (async () => {
      let candidates = ratingRecommendations.recommendationCandidates;
      if (!Array.isArray(candidates)) {
        const inline = ratingRecommendations.dataset.recommendationRatingCandidates;
        if (inline) candidates = JSON.parse(inline);
        else {
          const source = ratingRecommendations.dataset.recommendationRatingCandidatesSrc;
          if (!source) candidates = [];
          else {
            if (!ratingCandidatePromise) {
              ratingCandidatePromise = fetch(source, { credentials:'same-origin' })
                .then(response => {
                  if (!response.ok) throw new Error(`Could not load published-site ratings (${response.status}).`);
                  return response.json();
                })
                .then(values => {
                  if (!Array.isArray(values)) throw new Error('Published-site rating data is invalid.');
                  return values;
                })
                .catch(error => {
                  ratingCandidatePromise = null;
                  throw error;
                });
            }
            candidates = await ratingCandidatePromise;
            ratingRecommendations.recommendationCandidates = candidates;
          }
        }
      }
      // Each candidate triggers an environmental sample. Keep the on-demand
      // comparison local enough to stay responsive as the published catalog grows.
      const nearbyCandidates = candidates
        .filter(candidate => candidate.site_id !== currentSiteId
          && !(document.querySelector('.detail-page')?.dataset.identityMembers || '').split(',').includes(candidate.site_id)
          && (candidate.canonical_id || candidate.site_id) !== (document.querySelector('.detail-page')?.dataset.canonicalId || currentSiteId)
          && Number.isFinite(Number(candidate.lat)) && Number.isFinite(Number(candidate.lon)))
        .sort((a, b) => {
          const distance = candidate => {
            const latDelta = Number(candidate.lat) - location.lat;
            const rawLonDelta = Number(candidate.lon) - location.lng;
            const lonDelta = ((rawLonDelta + 540) % 360) - 180;
            return latDelta ** 2 + (lonDelta * Math.cos(location.lat * Math.PI / 180)) ** 2;
          };
          return distance(a) - distance(b) || a.name.localeCompare(b.name);
        })
        .slice(0, ratingRecommendationLimit);
      const matches = [];
      const batchSize = 128;
      for (let start = 0; start < nearbyCandidates.length; start += batchSize) {
        const batch = nearbyCandidates.slice(start, start + batchSize);
        const sampled = await Promise.all(batch.map(async candidate => {
          if (!Number.isFinite(candidate.lat) || !Number.isFinite(candidate.lon)) return null;
          try {
            const result = await sampleRating(candidate, store);
            return result != null && Math.abs(result - currentScore) <= 5
              ? { candidate, score:Math.round(result), difference:Math.abs(result - currentScore) }
              : null;
          } catch (_) {
            // A candidate with unavailable environmental data should not block the other matches.
            return null;
          }
        }));
        matches.push(...sampled.filter(Boolean));
        await new Promise(resolve => window.setTimeout(resolve, 0));
      }

      matches.sort((a, b) => a.difference - b.difference || a.candidate.name.localeCompare(b.candidate.name));
      const orderedMatches = window.DiveAtlasRecommendationOrdering?.spreadByPreview(matches,
        match => match.candidate?.photo) || matches;
      const fragment = document.createDocumentFragment();
      if (orderedMatches.length) {
        const createRatingCard = ({ candidate, score }, expanded = false) => {
          const cardCandidate = {
            ...candidate,
            photoCredit:candidate.photo_credit,
            features:candidate.features,
            detailUrl:candidate.detail_url || `/dive-site.html?id=${encodeURIComponent(`${siteSlug(candidate.name)}-${candidate.site_id}`)}`
          };
          return window.DiveAtlasRecommendationCards.create(cardCandidate, score, expanded);
        };
        for (const match of orderedMatches.slice(0, 5)) {
          fragment.append(createRatingCard(match));
        }
        ratingRecommendations.recommendationTotal = orderedMatches.length;
        ratingRecommendations.recommendationRenderMore = (start, count) => {
          const nextCards = document.createDocumentFragment();
          for (const match of orderedMatches.slice(start, start + count)) nextCards.append(createRatingCard(match, true));
          return nextCards;
        };
      } else {
        ratingRecommendations.recommendationTotal = 0;
        ratingRecommendations.recommendationRenderMore = null;
        const item = document.createElement('li');
        item.className = 'site-recommendations__empty';
        item.textContent = 'No nearby published sites are within 5 points of this rating.';
        fragment.append(item);
      }
      ratingRecommendations.replaceChildren(fragment);
      window.DiveAtlasRecommendationCards?.configureExpansion(ratingRecommendations);
      ratingRecommendations.dataset.status = 'ready';
    })().catch(error => {
      console.warn('Dive-site rating recommendations could not be calculated:', error);
      const item = document.createElement('li');
      item.className = 'site-recommendations__empty';
      item.textContent = 'Similar ratings are unavailable right now.';
      ratingRecommendations.replaceChildren(item);
      ratingRecommendations.dataset.status = 'error';
    });
  }

  function refreshAllCardRatings(store) {
    refreshStaticCardRatings(store).catch(error => {
      console.warn('Dive-site recommendation ratings could not be calculated:', error);
    });
  }

  function showSimilarUnavailable() {
    if (!ratingRecommendations) return;
    const item = document.createElement('li');
    item.className = 'site-recommendations__empty';
    item.textContent = 'Similar ratings are unavailable right now.';
    ratingRecommendations.replaceChildren(item);
    ratingRecommendations.dataset.status = 'error';
  }

  // Bring the rating list up to date with a score that is already known.
  function showOutcomeInRecommendations() {
    // The comparison samples other sites from the grid, which a precomputed score has not loaded yet.
    if (outcome === 'ready' && !ratingStore) return;
    if (outcome === 'error') showSimilarUnavailable();
    else if (outcome === 'unavailable') showRatingRecommendations(NaN, ratingStore);
    else if (outcome === 'ready' && ratingTab?.getAttribute('aria-selected') === 'true') {
      showRatingRecommendations(currentRecommendationScore, ratingStore);
    }
  }

  function bindRecommendations() {
    const list = document.querySelector('[data-recommendation-rating-candidates]');
    if (ratingRecommendations || !list) return false;
    ratingRecommendations = list;
    ratingTab = document.querySelector('[data-recommendation-tab="rating"]');
    document.querySelector('.site-recommendations')?.addEventListener('diveatlas:recommendations-expanded', event => {
      if (!ratingStore || event.target.closest('[data-recommendation-group="rating"]')) return;
      refreshStaticCardRatings(ratingStore, event.detail.cards);
    });
    ratingTab?.addEventListener('click', () => {
      if (ratingStore && Number.isFinite(currentRecommendationScore)) {
        showRatingRecommendations(currentRecommendationScore, ratingStore);
      }
    });
    return true;
  }
  if (!bindRecommendations()) {
    window.addEventListener('diveatlas:recommendations-ready', () => {
      if (!bindRecommendations()) return;
      if (ratingStore) refreshAllCardRatings(ratingStore);
      showOutcomeInRecommendations();
    });
  }

  // Each request the score needs is tried twice: a failure or a stall waits
  // two seconds and asks once more for that file only. A slow download that
  // keeps arriving is left to finish, however long it takes.
  const stallLimitMs = 15000;
  // Before its first byte a request may only be queued behind the page's own
  // content, so it is given longer than a download that stops part-way.
  const answerLimitMs = 45000;
  const moduleTimeoutMs = 60000;
  const retryDelayMs = 2000;
  const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));

  // The files arrive one behind another on a slow link, so they share one clock:
  // bytes for any of them show that the others are only waiting their turn.
  const stallClocks = new Set();
  function progressed() {
    for (const restart of stallClocks) restart();
    // Other downloads on the page keep waiting while the score is arriving.
    window.dispatchEvent(new CustomEvent('diveatlas:rating-progress'));
  }

  async function fetchOnce(url, options) {
    const controller = new AbortController();
    const abort = () => controller.abort(options?.signal?.reason);
    options?.signal?.addEventListener('abort', abort, { once:true });
    if (options?.signal?.aborted) abort();
    let timer;
    let answered = false;
    const alive = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => controller.abort(new DOMException('Rating data stalled.', 'TimeoutError')),
        answered ? stallLimitMs : answerLimitMs);
    };
    alive();
    stallClocks.add(alive);
    try {
      // Low priority for the large files: what the visitor reads comes first.
      // The two small files that everything else waits on keep the default.
      const priority = /manifest\.json|land-mask/.test(url) ? 'auto' : 'low';
      const response = await window.fetch(url, { priority, ...options, signal:controller.signal });
      if (!response.ok) throw new Error(`Rating data HTTP ${response.status}: ${url}`);
      answered = true;
      progressed();
      // Read the body here, so a connection lost part-way is retried too.
      const chunks = [];
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          progressed();
        }
      }
      return new Response(new Blob(chunks), { status:response.status, headers:response.headers });
    } finally {
      stallClocks.delete(alive);
      window.clearTimeout(timer);
      options?.signal?.removeEventListener('abort', abort);
    }
  }

  async function fetchRatingData(url, options, early) {
    try { return await (early || fetchOnce(url, options)); }
    catch (error) {
      if (options?.signal?.aborted) throw error;
      await wait(retryDelayMs);
      // Skip the HTTP cache, which may hold the bad answer.
      return fetchOnce(url, { ...options, cache:'reload' });
    }
  }

  async function loadOutlookModule() {
    const load = url => new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Rating module timed out.')), moduleTimeoutMs);
      import(url).then(resolve, reject).finally(() => window.clearTimeout(timer));
    });
    try { await load('./dive-experience-outlook-map.js?v=7'); }
    catch (_) {
      await wait(retryDelayMs);
      // A browser remembers a failed module by its URL, so the retry names another.
      await load('./dive-experience-outlook-map.js?v=7&retry=1');
    }
  }

  // The scoring files are the same for every site, so ask for them while the
  // scoring module loads.
  function requestEarly(manifestUrl, landMaskUrl, manifestRequest) {
    const early = new Map();
    const get = url => {
      const request = fetchOnce(url, { cache:'force-cache' });
      request.catch(() => {});
      early.set(url, request);
      return request;
    };
    get(landMaskUrl);
    // The manifest may already be on its way: the version check asks for it first.
    const manifestResponse = manifestRequest || get(manifestUrl);
    if (manifestRequest) early.set(manifestUrl, manifestRequest);
    manifestResponse.then(response => response.clone().json()).then(manifest => {
      const baseUrl = new URL('./', manifestUrl).href;
      for (const file of [manifest.oceanMask.file, manifest.encoding.staticSupport.file,
        manifest.months[currentMonth - 1].asset]) get(`${baseUrl}${file}`);
    }).catch(() => {});
    return early;
  }

  // The shard script of the scores computed at build time; tools/build_site_monthly_ratings.js keeps its hash.
  const MONTHS_SCRIPT = '/js/site-months.js?v=4bc69af87d11f4ea';
  // What the precomputed scores must have been computed by: a version of the sampling code, land mask and
  // decision rule (tools/scoring_inputs_version.js). The build and tools/build_site_monthly_ratings.js write it.
  const INPUTS_VERSION = '60c645b416e95240';
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function loadSiteMonths() {
    if (window.DiveAtlasSiteMonths) return Promise.resolve();
    return new Promise(resolve => {
      const script = document.createElement('script');
      script.src = MONTHS_SCRIPT;
      // The scores cannot be had: the rating comes from the grid, after the same limit as its own files.
      const timer = window.setTimeout(resolve, answerLimitMs);
      script.onload = script.onerror = () => { window.clearTimeout(timer); resolve(); };
      document.head.append(script);
    });
  }

  // The precomputed twelve months of this site: written on the page by the build, else the site's
  // shard. null when there are none; whether they can be used is decided against the manifest.
  async function precomputedRecord() {
    const api = window.DiveAtlasPrecomputedScore;
    if (!api || window.DIVEATLAS_PRECOMPUTED_RATING === false) return null;
    const written = api.fromAttributes(card.dataset, location);
    if (written) return written;
    if (!uuidPattern.test(currentSiteId)) return null;
    await loadSiteMonths();
    return window.DiveAtlasSiteMonths?.loadRecord ? window.DiveAtlasSiteMonths.loadRecord(currentSiteId) : null;
  }

  const outlookManifestUrl = () => window.DiveAtlasDataAssets?.external
    ? window.DiveAtlasDataAssets.url('data/dive-experience-outlook/v3/manifest.json')
    : new URL('/data/dive-experience-outlook/v3/manifest.json', window.location.origin).href;
  // One request for the manifest (about 26 KB), whether it is for the version check or for the grid.
  let manifestRequestPromise = null;
  function manifestRequest() {
    if (!manifestRequestPromise) {
      manifestRequestPromise = fetchOnce(outlookManifestUrl(), { cache:'force-cache' });
      manifestRequestPromise.catch(() => {});
    }
    return manifestRequestPromise;
  }

  // Only the manifest is needed to know the grid's version. Null when it cannot be read.
  async function readManifest() {
    try {
      const manifest = await (await manifestRequest()).clone().json();
      return manifest && typeof manifest.dataVersion === 'string' ? manifest : null;
    } catch (_) { return null; }
  }

  async function verifiedDecision() {
    const record = await precomputedRecord().catch(() => null);
    if (!record) return null;
    const manifest = await readManifest();
    const decision = window.DiveAtlasPrecomputedScore.decide(record, manifest, location, currentMonth, INPUTS_VERSION);
    if (decision) precomputedYear = record.scores;
    return decision;
  }

  function showSample(sample) {
    if (sample?.score == null) {
      score.textContent = 'No score available';
      score.dataset.status = 'unavailable';
      outcome = 'unavailable';
      showRatingRecommendations(NaN, ratingStore);
      return;
    }
    const value = document.createElement('span');
    value.className = 'site-photo-gallery-rating__value';
    value.textContent = `${Math.round(sample.score)}/100`;
    const level = document.createElement('span');
    level.className = 'site-photo-gallery-rating__level';
    level.textContent = scoreLabels[sample.label] || sample.label || 'Rated';
    score.replaceChildren(value, level);
    score.dataset.status = 'ready';
    currentRecommendationScore = sample.score;
    outcome = 'ready';
    showOutcomeInRecommendations();
  }

  // The store that samples the grid: the large downloads and the scoring module, started once.
  let storePromise = null;
  function ensureStore() {
    return storePromise ||= (async () => {
      // Detail pages have nested URLs; resolve the release explicitly rather than
      // relying on the map page's fetch rewrite, which uses the document directory.
      const manifestUrl = window.DiveAtlasDataAssets?.external
        ? window.DiveAtlasDataAssets.url('data/dive-experience-outlook/v3/manifest.json')
        : new URL('/data/dive-experience-outlook/v3/manifest.json', window.location.origin).href;
      const baseUrl = new URL('./', manifestUrl).href;
      const landMaskUrl = new URL('/datasets/dive-experience-land-mask-v1.bin.gz', window.location.origin).href;
      const early = requestEarly(manifestUrl, landMaskUrl, manifestRequestPromise);
      await loadOutlookModule();
      const outlook = window.DiveAtlasDiveExperienceMap;
      if (!outlook) throw new Error('Dive Experience Outlook module did not initialize.');
      // Calls that overlap share one download.
      const pending = new Map();
      const fetchImpl = (url, options) => {
        if (!pending.has(url)) {
          const started = early.get(url);
          early.delete(url);
          pending.set(url, fetchRatingData(url, options, started).finally(() => pending.delete(url)));
        }
        return pending.get(url).then(response => response.clone());
      };
      ratingStore = outlook.createDataStore({ baseUrl, landMaskUrl, fetchImpl });
      return ratingStore;
    })().catch(error => { storePromise = null; throw error; });
  }

  // Resolves with how the score was found: 'precomputed' (the grid is not loaded) or 'grid'.
  async function loadRating() {
    // Asked for now, alongside the precomputed months: the version check needs it, and so does the grid.
    if (window.DiveAtlasPrecomputedScore && window.DIVEATLAS_PRECOMPUTED_RATING !== false) manifestRequest();
    const decision = await verifiedDecision();
    if (decision) {
      card.dataset.ratingSource = 'precomputed';
      showSample(decision.state === 'ready' ? decision : null);
      return 'precomputed';
    }
    const store = await ensureStore();
    const sample = await store.sample(location, currentMonth);
    card.dataset.ratingSource = 'grid';
    if (card.matches(':hover')) void loadRatingTrend(store);
    showSample(sample);
    return 'grid';
  }

  // With the score on the page, the grid is fetched in a quiet moment, for the comparison with other sites.
  function loadGridLater() {
    const start = () => ensureStore().then(store => {
      refreshAllCardRatings(store);
      showOutcomeInRecommendations();
    }).catch(error => {
      console.warn('Dive Experience Outlook grid could not be loaded:', error);
      outcome = 'error';
      showSimilarUnavailable();
    });
    if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout:3000 });
    else window.setTimeout(start, 1500);
  }

  // Large downloads elsewhere on the page wait for this.
  function announceSettled() {
    window.DiveAtlasRatingSettled = true;
    window.dispatchEvent(new CustomEvent('diveatlas:rating-settled'));
  }

  // Card ratings are below the first screen: they follow the site's own score.
  loadRating().then(source => {
    if (source === 'precomputed') loadGridLater();
    else refreshAllCardRatings(ratingStore);
  }).catch(error => {
    console.warn('Dive-site rating card could not be loaded:', error);
    score.textContent = 'Rating unavailable';
    score.dataset.status = 'unavailable';
    outcome = 'error';
    showSimilarUnavailable();
  }).finally(announceSettled);
})();
