// `node node_modules/@offscreen/config/bin/unit-test-vitest.mjs [options] [files]`: runs a
// workspace's Vitest unit tests once under the shared limit (CFG-12, CFG-13, CFG-15, CFG-16). Options
// given to Vitest here win over the workspace's configuration; what they cannot decide, the reporter
// judges when the run ends.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { LIMIT_MS } from '../unit-test/limit.mjs';
import { allowedArguments, runGuarded } from '../unit-test/run.mjs';

/** The workspace's own Vitest, found from its folder as node would. */
function vitest() {
  for (let at = process.cwd(); ; at = dirname(at)) {
    const file = join(at, 'node_modules/vitest/vitest.mjs');
    if (existsSync(file)) return file;
    if (at === dirname(at)) throw new Error('unit-test-vitest: no vitest here');
  }
}

const args = allowedArguments(
  'unit-test-vitest',
  /^--(?:testNamePattern=|project=|coverage\.)/u,
);
runGuarded('unit-test-vitest', [
  vitest(),
  'run',
  '--pool=forks',
  '--maxWorkers=2',
  '--retry=0',
  `--testTimeout=${LIMIT_MS}`,
  `--hookTimeout=${LIMIT_MS}`,
  '--dangerouslyIgnoreUnhandledErrors=false',
  '--reporter=default',
  `--reporter=${fileURLToPath(import.meta.resolve('@offscreen/config/unit-test/vitest-reporter'))}`,
  ...args,
]);
