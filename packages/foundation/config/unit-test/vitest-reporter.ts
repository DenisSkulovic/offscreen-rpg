import { relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import type { Reporter, TestModule, Vitest } from 'vitest/node';

import { OWN_PROCESS } from '../vitest/server.ts';
import { overLimit, type Measured } from './limit.ts';
import { groupedByEnvironment } from './vitest-file-order.ts';

const FILE_END = fileURLToPath(
  new URL('./vitest-file-end.ts', import.meta.url),
);

function measuredIn(module: TestModule): Measured[] {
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
 * A Vitest reporter that gives every project the command's guard, what its files share and their
 * order, names the cases over the limit and fails the run for them.
 * @public Vitest loads it by address.
 */
// eslint-disable-next-line import-x/no-default-export -- Vitest loads a reporter from its default export
export default class UnitTestLimit implements Reporter {
  onInit({ config, projects }: Vitest): void {
    config.sequence.sequencer = groupedByEnvironment(config.sequence.sequencer);
    // The projects of a configuration do not take these two from the command line.
    for (const project of projects) {
      project.config.pool = config.pool;
      project.config.execArgv = config.execArgv;
      project.config.isolate = project.name === OWN_PROCESS;
      // Vitest runs the hooks of the first file last.
      project.config.setupFiles.unshift(FILE_END);
    }
  }

  onTestRunEnd(modules: readonly TestModule[]): void {
    const report = overLimit(modules.flatMap(measuredIn));
    if (!report) {
      return;
    }
    process.stderr.write(report);
    process.exitCode = 1;
  }
}
