'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { reportFlaky } = require('../../tools/interaction_test_reporter.js');

function flakyTest(file, line, title, project) {
  return { title, location:{ file, line }, parent:{ project:() => ({ name:project }) } };
}

test('flaky tests are listed and annotated on GitHub without failing the run', () => {
  const written = [];
  const logs = [];
  const original = { warn:console.warn, log:console.log };
  console.warn = message => logs.push(message);
  console.log = message => logs.push(message);
  try {
    const lines = reportFlaky(
      [flakyTest('/home/runner/work/site/site/tests/e2e/saved-trips.spec.js', 171, 'save chooser toggles', 'desktop-chromium')],
      { GITHUB_ACTIONS:'true', GITHUB_STEP_SUMMARY:'summary.md' },
      (file, text) => written.push([file, text])
    );
    assert.deepEqual(lines, [{ where:'tests/e2e/saved-trips.spec.js:171', title:'[desktop-chromium] save chooser toggles' }]);
  } finally {
    Object.assign(console, original);
  }
  assert.ok(logs.includes('::warning title=Flaky test::tests/e2e/saved-trips.spec.js:171 [desktop-chromium] save chooser toggles'));
  assert.equal(written.length, 1);
  assert.equal(written[0][0], 'summary.md');
  assert.match(written[0][1], /- `tests\/e2e\/saved-trips\.spec\.js:171` \[desktop-chromium\] save chooser toggles/);
});

test('no flaky tests writes nothing', () => {
  assert.deepEqual(reportFlaky([], { GITHUB_ACTIONS:'true', GITHUB_STEP_SUMMARY:'x' }, () => assert.fail('wrote')), []);
});
