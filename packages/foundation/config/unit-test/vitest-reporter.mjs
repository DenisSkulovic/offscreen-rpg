import { relative } from 'node:path';
import process from 'node:process';

import { overLimit } from './limit.mjs';

function measuredIn(module) {
  const file = relative(process.cwd(), module.moduleId);
  const cases = [...module.children.allTests()].map((test) => ({
    file,
    name: test.fullName,
    ms: test.diagnostic()?.duration ?? 0,
  }));
  // What is left of a file's run is its once-only hooks.
  const inCases = cases.reduce((sum, { ms }) => sum + ms, 0);
  const outside = module.diagnostic().duration - inCases;
  return [...cases, { file, name: 'outside its cases', ms: outside }];
}

/**
 * A Vitest reporter that names the cases over the limit and fails the run for them.
 * @public Vitest loads it by address.
 */
// eslint-disable-next-line import-x/no-default-export -- Vitest loads a reporter from its default export
export default class UnitTestLimit {
  onTestRunEnd(modules) {
    const report = overLimit(modules.flatMap(measuredIn));
    if (!report) return;
    process.stderr.write(report);
    process.exitCode = 1;
  }
}
