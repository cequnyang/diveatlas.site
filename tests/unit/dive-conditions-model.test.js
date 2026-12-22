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
  const shape = plan => plan.runs.map(({ start, end, suits, min, max }) =>
    [start, end, suits.map(suit => suit.key).join('+'), min, max]);
  // Southern-hemisphere style year: warm Dec–Mar, cooler mid-year. A temperate
  // site keeps its distinct seasons.
  const plan = exposureSuitPlan(months([26, 27, 26, 24, 22, 20, 19, 19, 20, 22, 24, 25]));
  assert.equal(plan.allYear, false);
  assert.deepEqual(shape(plan), [
    [12, 3, '3mm', 25, 27], [4, 5, '5mm', 22, 24], [6, 9, '7mm', 19, 20], [10, 11, '5mm', 22, 24]
  ]);

  const tropical = exposureSuitPlan(months(Array(12).fill(29.5)));
  assert.equal(tropical.allYear, true);
  assert.deepEqual(shape(tropical), [[1, 12, 'skin', 29.5, 29.5]]);

  // A missing month breaks a run instead of guessing; a fully empty year has no plan.
  const gap = exposureSuitPlan(months([23, 23, null, 23, 23, 23, 23, 23, 23, 23, 23, 23]));
  assert.deepEqual(shape(gap), [[4, 2, '5mm', 23, 23]]);
  assert.equal(exposureSuitPlan(months(Array(12).fill(null))), null);
  assert.equal(exposureSuitPlan([]), null);

  // Chart results carry temperature under metrics.
  const fromMetrics = exposureSuitPlan([{ month:7, metrics:{ temperature:{ value:8 } } }]);
  assert.deepEqual(shape(fromMetrics), [[7, 7, 'drysuit', 8, 8]]);
});

test('a year within 2 °C is one all-year row holding every suit it touches', () => {
  const { exposureSuitPlan } = require('../../js/dive-conditions-model.js');
  const months = temperatures => temperatures.map((temperature, index) => ({ month:index + 1, temperature }));
  // South Kri-like: the water sits at the 29 °C threshold all year.
  const plan = exposureSuitPlan(months([29.3, 29.2, 29.4, 29.5, 29.4, 28.8, 28.2, 27.9, 28.4, 29.1, 29.6, 29.5]));
  assert.equal(plan.allYear, true);
  assert.equal(plan.runs.length, 1);
  assert.deepEqual(plan.runs[0].suits.map(suit => suit.key), ['skin', '3mm']);
  assert.deepEqual([plan.runs[0].min, plan.runs[0].max], [27.9, 29.6]);
  // Exactly 2.0 °C apart still counts, floating point error aside.
  assert.equal(exposureSuitPlan(months([...Array(11).fill(29.9), 27.9])).allYear, true);
  // A year with a gap cannot show that it holds steady.
  assert.equal(exposureSuitPlan(months([29.3, null, ...Array(10).fill(28.5)])).allYear, false);
});

test('short runs just across a threshold join the suit around them', () => {
  const { exposureSuitPlan } = require('../../js/dive-conditions-model.js');
  const months = temperatures => temperatures.map((temperature, index) => ({ month:index + 1, temperature }));
  const keys = temperatures => exposureSuitPlan(months(temperatures)).runs
    .map(({ start, end, suits }) => [start, end, suits[0].key]);
  // Two months at 29 °C (exactly on the threshold) and 29.5 °C inside a 3 mm year.
  assert.deepEqual(keys([26, 26, 29, 29.5, 26, 26, 26, 26, 26, 26, 26, 26]), [[1, 12, '3mm']]);
  // Exactly 1.0 °C from the threshold is still absorbed; further is a season.
  assert.deepEqual(keys([26, 26, 30, 26, 26, 26, 26, 26, 26, 26, 26, 26]), [[1, 12, '3mm']]);
  assert.deepEqual(keys([26, 26, 30.1, 26, 26, 26, 26, 26, 26, 26, 26, 26]), [[4, 2, '3mm'], [3, 3, 'skin']]);
  // Three months are a season.
  assert.deepEqual(keys([26, 26, 29, 29, 29, 26, 26, 26, 26, 26, 26, 26]), [[6, 2, '3mm'], [3, 5, 'skin']]);
  // Neighbours in different suits leave the short run alone.
  assert.deepEqual(keys([22, 22, 22, 25, 29, 29, 29, 29, 29, 29, 29, 29]), [[1, 3, '5mm'], [4, 4, '3mm'], [5, 12, 'skin']]);
  // Wraps the new year.
  assert.deepEqual(keys([24.5, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 24.5]), [[1, 12, '3mm']]);
});
