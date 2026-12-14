'use strict';

const fs = require('fs');

// Project filters exclude inapplicable viewports before execution. Any skipped
// browser test left in the selected suite is therefore a coverage failure,
// including exclusions introduced through aliases or runtime annotations.
class InteractionTestReporter {
  onBegin(config, suite) {
    this.suite = suite;
  }

  onEnd() {
    reportFlaky(this.suite.allTests().filter(test => test.outcome() === 'flaky'));
    const skipped = this.suite.allTests().filter(test => test.outcome() === 'skipped');
    if (skipped.length) {
      console.error('Selected interaction tests did not run:\n' + skipped.map(test => test.titlePath().join(' > ')).join('\n'));
      return { status:'failed' };
    }
  }
}

// Tests that passed only on their retry. They do not fail the run, so they are
// listed here and, on GitHub Actions, raised as warnings on the run and in the
// job summary, where they stay visible for fixing.
function reportFlaky(tests, env = process.env, write = (file, text) => fs.appendFileSync(file, text)) {
  if (!tests.length) return [];
  const lines = tests.map(test => {
    const project = test.parent?.project?.()?.name;
    const where = `${test.location.file.replace(/\\/g, '/').replace(/^.*?(tests\/e2e\/)/, '$1')}:${test.location.line}`;
    return {where, title:`${project ? `[${project}] ` : ''}${test.title}`};
  });
  console.warn(`Flaky tests (failed first, passed on retry; not blocking):\n${lines.map(item => `  ${item.where} ${item.title}`).join('\n')}`);
  if (env.GITHUB_ACTIONS) {
    for (const item of lines) console.log(`::warning title=Flaky test::${item.where} ${item.title}`);
    if (env.GITHUB_STEP_SUMMARY) {
      write(env.GITHUB_STEP_SUMMARY, `### Flaky tests\n\nThese failed first and passed on retry. They did not block this run.\n\n${lines.map(item => `- \`${item.where}\` ${item.title}`).join('\n')}\n`);
    }
  }
  return lines;
}

module.exports = InteractionTestReporter;
module.exports.reportFlaky = reportFlaky;
