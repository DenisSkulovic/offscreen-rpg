import { relative } from 'node:path';
import process from 'node:process';

import { LIMIT_MS, overLimit } from './limit.mjs';

const measuredIn = (module) => {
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
};

/**
 * Vitest `test` settings of a unit test run; spread them into the root `test` of its configuration.
 * @public Only test configurations of other packages use it.
 */
export const unitTests = {
  testTimeout: LIMIT_MS,
  hookTimeout: LIMIT_MS,
  retry: 0,
  // Several units are tested side by side; a worker for every core in each would slow every case.
  maxWorkers: 2,
  // The timeouts can be raised by a case; the time each one took cannot.
  reporters: [
    'default',
    {
      onTestRunEnd(modules) {
        const report = overLimit(
          modules
            .filter((module) => !module.project.config.browser.enabled)
            .flatMap(measuredIn),
        );
        if (!report) return;
        process.stderr.write(report);
        process.exitCode = 1;
      },
    },
  ],
};
