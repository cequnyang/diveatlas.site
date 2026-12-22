(function attachDiveConditionsModel(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasConditionsModel = api;
})(typeof window === 'undefined' ? globalThis : window, function buildDiveConditionsModel() {
  const METRICS = Object.freeze(['temperature', 'clarity', 'current', 'waves']);

  // Seven consumer-facing bands per physical measure. These are experience
  // heuristics (not safety limits); raw units stay dimension-specific.
  const SCORE_BANDS = Object.freeze({
    temperature:Object.freeze([
      Object.freeze({ maximumInclusive:18, category:'Very cool', score:0 }),
      Object.freeze({ maximumInclusive:20, category:'Cool', score:20 }),
      Object.freeze({ maximumInclusive:23, category:'Mild', score:40 }),
      Object.freeze({ maximumInclusive:24, category:'Comfortably mild', score:70 }),
      Object.freeze({ maximumInclusive:25, category:'Comfortably warm', score:80 }),
      Object.freeze({ maximumInclusive:30, category:'Warm', score:100 }),
      Object.freeze({ maximumInclusive:Infinity, category:'Very warm', score:60 })
    ]),
    clarity:Object.freeze([
      Object.freeze({ maximumExclusive:2, category:'Very low', score:0 }),
      Object.freeze({ maximumExclusive:5, category:'Low', score:20 }),
      Object.freeze({ maximumExclusive:8, category:'Fair', score:40 }),
      Object.freeze({ maximumExclusive:12, category:'Moderate', score:60 }),
      Object.freeze({ maximumExclusive:15, category:'Good', score:80 }),
      Object.freeze({ maximumExclusive:20, category:'Very good', score:90 }),
      Object.freeze({ maximumExclusive:Infinity, category:'High', score:100 })
    ]),
    current:Object.freeze([
      Object.freeze({ maximumExclusive:0.1, category:'Very light', score:100 }),
      Object.freeze({ maximumExclusive:0.3, category:'Light', score:80 }),
      Object.freeze({ maximumExclusive:0.45, category:'Moderate', score:60 }),
      Object.freeze({ maximumExclusive:0.6, category:'Moderately strong', score:40 }),
      Object.freeze({ maximumExclusive:0.9, category:'Strong', score:30 }),
      Object.freeze({ maximumInclusive:1.2, category:'Very strong', score:20 }),
      Object.freeze({ maximumInclusive:Infinity, category:'Extreme', score:0 })
    ]),
    waves:Object.freeze([
      Object.freeze({ maximumExclusive:0.25, category:'Calm wave height', score:100 }),
      Object.freeze({ maximumExclusive:0.5, category:'Very low wave height', score:80 }),
      Object.freeze({ maximumExclusive:0.75, category:'Low wave height', score:60 }),
      Object.freeze({ maximumExclusive:1.25, category:'Moderate wave height', score:40 }),
      Object.freeze({ maximumExclusive:1.6, category:'Elevated wave height', score:30 }),
      Object.freeze({ maximumExclusive:2, category:'High wave height', score:20 }),
      Object.freeze({ maximumInclusive:Infinity, category:'Very high wave height', score:0 })
    ])
  });

  function scoreBand(metric, value) {
    const n = Number(value);
    const bands = SCORE_BANDS[metric];
    if (!bands || value == null || !Number.isFinite(n) || (metric !== 'temperature' && n < 0)) return null;
    return bands.find(band => band.maximumExclusive != null ? n < band.maximumExclusive : n <= band.maximumInclusive) || null;
  }

  function classify(metric, value) {
    return scoreBand(metric, value)?.category ?? null;
  }

  function metricScore(metric, value) {
    return scoreBand(metric, value)?.score ?? null;
  }

  function scoreSuitability(metrics) {
    if (!metrics || METRICS.some(key => metricScore(key, metrics[key]?.value) == null)) {
      return Object.freeze({ score: null, level: 'incomplete' });
    }
    // Equal-weighted category points make a compact summary without pretending
    // the unlike physical measurements share one raw unit or imply dive safety.
    const score = Math.round(METRICS.reduce((total, key) => total + metricScore(key, metrics[key].value), 0) / METRICS.length);
    const level = score >= 85 ? 'excellent' : score >= 65 ? 'good' : score >= 40 ? 'mixed' : 'challenging';
    return Object.freeze({ score, level });
  }

  // Compare a complete annual cycle only: missing months could hide a better season.
  // A five-point planning tolerance includes near-peak months without fixing season length.
  // This is a product heuristic, not a scientific or diving-safety threshold.
  function bestOverallWindows(results) {
    const scores = Array(12).fill(null);
    for (const result of results) {
      if (!Number.isInteger(result.month) || result.month < 1 || result.month > 12 ||
          scores[result.month - 1] !== null || !Number.isFinite(result.overallScore) ||
          result.overallScore < 0 || result.overallScore > 100) return null;
      scores[result.month - 1] = result.overallScore;
    }
    if (scores.some(score => score === null)) return null;
    const score = Math.max(...scores);
    const threshold = score - 5;
    const best = scores.map(value => value >= threshold);
    if (best.every(Boolean)) return { score, threshold, windows:[{ start:1, end:12 }], allYear:true };
    const windows = [];
    for (let index = 0; index < 12; index++) {
      if (!best[index] || best[(index + 11) % 12]) continue;
      let end = index;
      while (best[(end + 1) % 12]) end = (end + 1) % 12;
      windows.push({ start:index + 1, end:end + 1 });
    }
    return { score, threshold, windows, allYear:false };
  }

  // Suggested exposure protection by typical water temperature (°C), warmest first.
  // These follow the bands most dive shops and training agencies publish; personal
  // cold tolerance varies, so the page presents them as a starting point only.
  const EXPOSURE_SUITS = Object.freeze([
    Object.freeze({ key:'skin', minTemperature:29, label:'Rash guard or dive skin' }),
    Object.freeze({ key:'3mm', minTemperature:25, label:'3 mm wetsuit' }),
    Object.freeze({ key:'5mm', minTemperature:21, label:'5 mm wetsuit' }),
    Object.freeze({ key:'7mm', minTemperature:16, label:'7 mm wetsuit' }),
    Object.freeze({ key:'semidry', minTemperature:10, label:'Semi-dry suit or drysuit' }),
    Object.freeze({ key:'drysuit', minTemperature:-Infinity, label:'Drysuit' })
  ]);

  function exposureSuit(temperature) {
    if (temperature == null || temperature === '' || !Number.isFinite(Number(temperature))) return null;
    return EXPOSURE_SUITS.find(suit => Number(temperature) >= suit.minTemperature);
  }

  // A year whose water stays within this range is one season, whichever
  // thresholds it touches.
  const STEADY_RANGE_C = 2;
  // A blip of one or two months this close to a threshold is noise, not a season.
  const NEAR_THRESHOLD_C = 1;
  // Readings such as 29.9 - 27.9 miss these limits only by floating point error.
  const EPSILON = 1e-9;

  // Runs of consecutive months that share one suit, wrapping December into
  // January like bestOverallWindows. Months without a suit break runs.
  function suitRuns(suits) {
    if (suits.every(suit => suit && suit === suits[0])) return [{ start:1, end:12, suit:suits[0], months:suits.map((_, index) => index) }];
    const runs = [];
    for (let index = 0; index < 12; index++) {
      const suit = suits[index];
      if (!suit || suits[(index + 11) % 12] === suit) continue;
      const months = [index];
      for (let next = (index + 1) % 12; suits[next] === suit; next = (next + 1) % 12) months.push(next);
      runs.push({ start:index + 1, end:months[months.length - 1] + 1, suit, months });
    }
    return runs;
  }

  // Hands each short run that only strays just across one threshold back to the
  // suit on both sides of it, shortest run first, until nothing else qualifies.
  function absorbShortRuns(suits, temperatures) {
    for (;;) {
      const runs = suitRuns(suits);
      const target = runs.filter(run => run.months.length <= 2)
        .sort((a, b) => a.months.length - b.months.length || a.start - b.start)
        .find(run => {
          const before = suits[(run.months[0] + 11) % 12];
          const after = suits[(run.months[run.months.length - 1] + 1) % 12];
          if (!before || before !== after || before === run.suit) return false;
          const own = EXPOSURE_SUITS.indexOf(run.suit), other = EXPOSURE_SUITS.indexOf(before);
          if (Math.abs(own - other) !== 1) return false;
          const threshold = EXPOSURE_SUITS[Math.min(own, other)].minTemperature;
          return run.months.every(month => Math.abs(temperatures[month] - threshold) <= NEAR_THRESHOLD_C + EPSILON);
        });
      if (!target) return runs;
      const neighbour = suits[(target.months[0] + 11) % 12];
      for (const month of target.months) suits[month] = neighbour;
    }
  }

  // The year as runs of months to dress the same way, each with the suits to
  // bring (warmest first) and its coolest and warmest water. Months without a
  // temperature are left out; returns null when no month has one.
  function exposureSuitPlan(results) {
    const temperatures = Array(12).fill(null);
    for (const result of results || []) {
      const month = Number(result?.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) continue;
      const temperature = result.metrics?.temperature?.value ?? result.temperature;
      if (exposureSuit(temperature)) temperatures[month - 1] = Number(temperature);
    }
    const known = temperatures.filter(temperature => temperature !== null);
    if (!known.length) return null;
    const suits = temperatures.map(temperature => exposureSuit(temperature));
    const range = months => {
      const values = months.map(month => temperatures[month]);
      return { min:Math.min(...values), max:Math.max(...values) };
    };
    // Only a complete year can show that the water holds steady all year.
    if (known.length === 12 && Math.max(...known) - Math.min(...known) <= STEADY_RANGE_C + EPSILON) {
      return { allYear:true, runs:[{ start:1, end:12, suits:EXPOSURE_SUITS.filter(suit => suits.includes(suit)),
        ...range(temperatures.map((_, index) => index)) }] };
    }
    const runs = absorbShortRuns(suits, temperatures)
      .map(({ start, end, suit, months }) => ({ start, end, suits:[suit], ...range(months) }));
    // Read from January: a run that wraps the new year (e.g. Nov–Mar) leads.
    runs.sort((a, b) => (a.start > a.end ? 0 : a.start) - (b.start > b.end ? 0 : b.start));
    return { allYear:runs.length === 1 && runs[0].start === 1 && runs[0].end === 12, runs };
  }

  function confidence(availableCount) {
    return availableCount >= 4 ? 'High' : availableCount >= 2 ? 'Moderate' : availableCount === 1 ? 'Limited' : 'Unavailable';
  }

  function createResult({ location, month, samples }) {
    const metrics = {};
    for (const key of METRICS) {
      const sample = samples[key];
      const numericValue = sample?.value != null && Number.isFinite(Number(sample.value)) ? Number(sample.value) : null;
      const value = numericValue != null && (key === 'temperature' || numericValue >= 0) ? numericValue : null;
      metrics[key] = { value, unit: sample?.unit || null, interpretation: value == null ? null : classify(key, value),
        lookupStatus: sample?.lookupStatus || (value == null ? 'no_data' : 'available'), lookupError:sample?.lookupError || null,
        estimated:Boolean(sample?.estimated),
        provenance: sample?.provenance || null, sourceLocation: sample?.sourceLocation || null,
        sourceLatitude:sample?.sourceLatitude ?? null, sourceLongitude:sample?.sourceLongitude ?? null,
        sampleDistanceKm: sample?.sampleDistanceKm ?? null, resolution: sample?.resolution || null, period: sample?.period || null };
    }
    const availableCount = METRICS.filter(key => metrics[key].value != null).length;
    const confidenceReason = availableCount === 4
      ? 'All four measures are available; current and wave values are regional model estimates.'
      : availableCount === 0 ? 'No valid ocean samples are available at this location.'
      : `${METRICS.filter(key => metrics[key].value == null).map(key => `${key} data unavailable`).join('; ')}.`;
    return Object.freeze({ location: Object.freeze({ lat: Number(location.lat), lon: Number(location.lng ?? location.lon) }),
      month: Number(month), metrics: Object.freeze(metrics), dataConfidence: confidence(availableCount), availableCount,
      suitability: scoreSuitability(metrics),
      confidenceReason,
      caveat: 'Typical historical conditions — not a live forecast.' });
  }

  return Object.freeze({ METRICS, SCORE_BANDS, classify, scoreBand, metricScore, scoreSuitability, confidence, createResult, bestOverallWindows,
    EXPOSURE_SUITS, exposureSuit, exposureSuitPlan });
});
