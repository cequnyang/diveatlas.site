const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, confidence, createResult } = require('../../js/dive-conditions-model.js');

test('condition interpretation stays metric-specific and transparent', () => {
  assert.equal(classify('temperature', 27), 'Warm');
  assert.equal(classify('clarity', 20), 'High');
  assert.equal(classify('current', 0.3), 'Moderate');
  assert.equal(classify('waves', 0.7), 'Low wave height');
  assert.equal(classify('temperature', 18), 'Very cool');
  assert.equal(classify('temperature', 20), 'Cool');
  assert.equal(classify('temperature', 23), 'Mild');
  assert.equal(classify('temperature', 25), 'Comfortably warm');
  assert.equal(classify('clarity', 2), 'Low');
  assert.equal(classify('clarity', 5), 'Fair');
  assert.equal(classify('clarity', 8), 'Moderate');
  assert.equal(classify('clarity', 12), 'Good');
  assert.equal(classify('current', 0.1), 'Light');
  assert.equal(classify('current', 0.45), 'Moderately strong');
  assert.equal(classify('current', 0.6), 'Strong');
  assert.equal(classify('waves', 0.25), 'Very low wave height');
  assert.equal(classify('waves', 0.5), 'Low wave height');
  assert.equal(classify('waves', 1.25), 'Elevated wave height');
  assert.equal(classify('waves', 1.6), 'High wave height');
  assert.equal(confidence(4), 'High');
  assert.equal(confidence(2), 'Moderate');
  assert.equal(confidence(0), 'Unavailable');
});

test('result retains provenance, location and explicit unavailable observations', () => {
  const result = createResult({ location: { lat: -5, lng: 130 }, month: 9, samples: {
    temperature: { value: 28, unit: '°C', provenance: 'WOA23', resolution: '0.25°', period: '1991-2020' },
    clarity: { value: null }, current: { value: 0.3 }, waves: { value: 0.6 }
  } });
  assert.equal(result.metrics.temperature.value, 28);
  assert.equal(result.metrics.temperature.provenance, 'WOA23');
  assert.equal(result.metrics.clarity.value, null);
  assert.equal(result.availableCount, 3);
  assert.equal(result.dataConfidence, 'Moderate');
  assert.equal(result.caveat, 'Typical historical conditions — not a live forecast.');
});

test('exposure suits follow typical water temperature bands', () => {
  const { exposureSuit } = require('../../js/dive-conditions-model.js');
  assert.equal(exposureSuit(30).key, 'skin');
  assert.equal(exposureSuit(29).key, 'skin');
  assert.equal(exposureSuit(28.9).key, '3mm');
  assert.equal(exposureSuit(25).key, '3mm');
  assert.equal(exposureSuit(22).key, '5mm');
  assert.equal(exposureSuit(18).key, '7mm');
  assert.equal(exposureSuit(12).key, 'semidry');
  assert.equal(exposureSuit(4).key, 'drysuit');
  assert.equal(exposureSuit(-1.5).key, 'drysuit');
  assert.equal(exposureSuit(null), null);
  assert.equal(exposureSuit(''), null);
  assert.equal(exposureSuit(Number.NaN), null);
});

test('exposure suit plan groups months and wraps December into January', () => {
  const { exposureSuitPlan } = require('../../js/dive-conditions-model.js');
  const months = temperatures => temperatures.map((temperature, index) => ({ month:index + 1, temperature }));
  // Southern-hemisphere style year: warm Dec–Mar, cooler mid-year.
  const plan = exposureSuitPlan(months([26, 27, 26, 24, 22, 20, 19, 19, 20, 22, 24, 25]));
  assert.equal(plan.allYear, false);
  assert.deepEqual(plan.runs.map(({ start, end, suit }) => [start, end, suit.key]), [
    [12, 3, '3mm'], [4, 5, '5mm'], [6, 9, '7mm'], [10, 11, '5mm']
  ]);

  const tropical = exposureSuitPlan(months(Array(12).fill(29.5)));
  assert.deepEqual(tropical, { allYear:true, runs:[{ start:1, end:12, suit:tropical.runs[0].suit }] });
  assert.equal(tropical.runs[0].suit.key, 'skin');

  // A missing month breaks a run instead of guessing; a fully empty year has no plan.
  const gap = exposureSuitPlan(months([23, 23, null, 23, 23, 23, 23, 23, 23, 23, 23, 23]));
  assert.deepEqual(gap.runs.map(({ start, end }) => [start, end]), [[4, 2]]);
  const split = exposureSuitPlan(months([18, 18, 22, 22, 22, 18, 18, 18, 18, 18, 18, 18]));
  assert.deepEqual(split.runs.map(({ start, end, suit }) => [start, end, suit.key]), [[6, 2, '7mm'], [3, 5, '5mm']]);
  assert.equal(exposureSuitPlan(months(Array(12).fill(null))), null);
  assert.equal(exposureSuitPlan([]), null);

  // Chart results carry temperature under metrics.
  const fromMetrics = exposureSuitPlan([{ month:7, metrics:{ temperature:{ value:8 } } }]);
  assert.deepEqual(fromMetrics.runs.map(({ start, end, suit }) => [start, end, suit.key]), [[7, 7, 'drysuit']]);
});
