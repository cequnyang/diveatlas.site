const test = require('node:test');
const assert = require('node:assert/strict');
const { localDayKey, localDayStart, utcOffsetLabel, turningPoints, tideDays, daySpans, chartScale, formatHeight, dayLabel, labelCentres } = require('../../js/site-tides.js');

const HOUR = 3600000;
const STEP = 600000;

// A semidiurnal tide: period 12.42 h, amplitude 0.5 m, high water at `peak`.
function series(start, hours, peak) {
  const points = [];
  for (let time = start; time <= start + hours * HOUR; time += STEP) {
    points.push({ time_utc: time, level_m: 0.5 * Math.cos(2 * Math.PI * (time - peak) / (12.42 * HOUR)) });
  }
  return points;
}

test('local days and midnight follow the time zone', () => {
  const instant = Date.UTC(2026, 11, 15, 23, 30); // 01:30 on the 16th in Cairo (UTC+2)
  assert.equal(localDayKey(instant, 'Africa/Cairo'), '2026-12-16');
  assert.equal(localDayKey(instant, 'America/Los_Angeles'), '2026-12-15');
  assert.equal(localDayStart(instant, 'Africa/Cairo'), Date.UTC(2026, 11, 15, 22));
  assert.equal(localDayStart(instant, 'Asia/Kathmandu'), Date.UTC(2026, 11, 15, 18, 15));
  assert.equal(utcOffsetLabel(instant, 'Africa/Cairo'), 'UTC+02:00');
  assert.equal(utcOffsetLabel(instant, 'America/Los_Angeles'), 'UTC−08:00');
});

test('turning points are the highs and lows of the series', () => {
  const start = Date.UTC(2026, 0, 1);
  const points = turningPoints(series(start, 24, start + 3 * HOUR));
  assert.deepEqual(points.map(point => point.kind), ['high', 'low', 'high', 'low']);
  assert.ok(Math.abs(points[0].time_utc - (start + 3 * HOUR)) <= STEP);
  assert.ok(Math.abs(points[0].level_m - 0.5) < 0.01);
  assert.ok(Math.abs(points[1].level_m + 0.5) < 0.01);
});

test('tideDays groups highs and lows into three local days', () => {
  const timezone = 'Africa/Cairo';
  const now = Date.UTC(2026, 11, 15, 12); // 14:00 local
  const start = localDayStart(now, timezone) - STEP;
  const days = tideDays(series(start, 74, start + 2 * HOUR), timezone, now);
  assert.deepEqual(days.map(day => day.key), ['2026-12-15', '2026-12-16', '2026-12-17']);
  for (const day of days) {
    assert.ok(day.turns.length >= 3 && day.turns.length <= 4, `${day.key}: ${day.turns.length} turns`);
    assert.ok(day.turns.every(turn => localDayKey(turn.time_utc, timezone) === day.key));
    assert.equal(localDayKey(day.noon_utc, timezone), day.key);
  }
  // The past part of today is still listed: the whole local day is planned around.
  assert.ok(days[0].turns[0].time_utc < now);
});

test('tideDays crosses a daylight-saving change without skipping a day', () => {
  const timezone = 'Europe/Malta';
  const now = Date.UTC(2026, 2, 28, 10); // the day before clocks go forward
  const start = localDayStart(now, timezone) - STEP;
  const days = tideDays(series(start, 74, start), timezone, now);
  assert.deepEqual(days.map(day => day.key), ['2026-03-28', '2026-03-29', '2026-03-30']);
});

test('each day is charted midnight to midnight at the same pixels per metre', () => {
  const timezone = 'Europe/Malta';
  const now = Date.UTC(2026, 2, 28, 10);
  const spans = daySpans(series(localDayStart(now, timezone) - STEP, 74, now), timezone, now);
  assert.deepEqual(spans.map(span => (span.end - span.start) / HOUR), [24, 23, 24]);
  assert.ok(spans.every(span => span.series[0].time_utc === span.start && span.series.at(-1).time_utc === span.end));
  const flat = level => ({ series: [{ level_m: level }, { level_m: -level }] });
  const today = flat(0.5);
  const turns = range => [{ kind: 'high', level_m: range }, { kind: 'low', level_m: -range }];
  const first = chartScale(today, turns(0.5), today.series);
  const wider = chartScale(flat(1), turns(1), today.series);
  const narrower = chartScale(flat(0.25), turns(0.25), today.series);
  assert.equal(first.height, 156);
  assert.equal(wider.perMetre, first.perMetre);
  assert.equal(wider.height - first.height, first.perMetre);
  assert.equal(first.height - narrower.height, first.perMetre / 2);
});

test('tideDays ignores duplicate and missing samples', () => {
  const timezone = 'UTC';
  const now = Date.UTC(2026, 5, 1, 6);
  const start = localDayStart(now, timezone) - STEP;
  const base = series(start, 74, start + HOUR);
  const noisy = [...base, ...base.slice(10, 20), { time_utc: start + 5, level_m: NaN }];
  assert.deepEqual(tideDays(noisy, timezone, now), tideDays(base, timezone, now));
});

test('heights are signed and follow the length unit', () => {
  assert.equal(formatHeight(0.27, 'm', 'en'), '+0.27 m');
  assert.equal(formatHeight(-0.153, 'm', 'en'), '-0.15 m');
  assert.equal(formatHeight(1, 'ft', 'en'), '+3.3 ft');
  assert.equal(formatHeight(0, 'm', 'en'), '0.00 m');
});

test('day labels say today and tomorrow, then the weekday', () => {
  const noon = Date.UTC(2026, 11, 17, 10);
  assert.equal(dayLabel(0, noon, 'Africa/Cairo', 'en'), 'Today');
  assert.equal(dayLabel(1, noon, 'Africa/Cairo', 'en'), 'Tomorrow');
  assert.equal(dayLabel(2, noon, 'Africa/Cairo', 'en'), 'Thursday');
  assert.equal(dayLabel(1, noon, 'Africa/Cairo', 'de'), 'Morgen');
});

test('tide labels stay inside the chart and apart', () => {
  assert.deepEqual(labelCentres([100, 200], [50, 50], 300), [100, 200]);
  // Near an edge they are anchored inward, each by its own width.
  assert.deepEqual(labelCentres([2, 298], [50, 70], 300), [25, 265]);
  const sizes = [60, 80, 60];
  const close = labelCentres([140, 150, 160], sizes, 300);
  for (let index = 1; index < close.length; index += 1) {
    assert.ok(close[index] - close[index - 1] >= (sizes[index] + sizes[index - 1]) / 2 + 6);
  }
  assert.ok(close[0] >= 30 && close[2] <= 270);
});
