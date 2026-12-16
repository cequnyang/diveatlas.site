const test = require('node:test');
const assert = require('node:assert/strict');
const months = require('../../js/destination-rating-months.js');

test('monthly medians take the middle site and skip missing scores', () => {
  const scores = [
    [70, 72, null, 80, 81, 60, 60, 60, 60, 60, 60, 60],
    [74, 70, 90, 82, 79, 62, 61, 60, 59, 58, 57, 56],
    [72, null, 88, 84, 83, 64, 62, 60, 58, 56, 54, 52],
  ];
  assert.deepEqual(months.monthlyMedians(scores), [72, 71, 89, 82, 81, 62, 61, 60, 59, 58, 57, 56]);
  assert.equal(months.median([]), null);
});

test('best months are those within three points of the peak', () => {
  const best = months.bestMonths([60, 61, 80, 82, 81, 70, 60, 60, 60, 60, 60, 79]);
  assert.deepEqual(best, {peak:82, months:[2, 3, 4, 11], flat:false});
  assert.equal(months.bestMonths([null, null, null, null, 70, 70, 70, 70, 70, 70, 70, 70]), null);
  assert.equal(months.bestMonths(Array(12).fill(75)).flat, true);
});

test('month ranges join neighbours and wrap over the new year', () => {
  const label = month => ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][month];
  assert.equal(months.monthRanges([2, 3, 4], label), 'Mar–May');
  assert.equal(months.monthRanges([0, 1, 4, 11], label), 'May, Dec–Feb');
  assert.equal(months.monthRanges([6], label), 'Jul');
  assert.equal(months.monthRanges([], label), '');
});
