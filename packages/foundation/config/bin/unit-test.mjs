// `node node_modules/@offscreen/config/bin/unit-test.mjs [node --test options] <files>`: runs unit
// tests with `node --test` under the shared limit (CFG-12 to CFG-14, CFG-16). node's own timeout stops a case
// that waits; it cannot stop one that blocks the process, and a case can raise it, so a second
// reporter judges the time each case took and sets the exit status. The guard refuses what only an
// integration test may do (CFG-16).
import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { LIMIT_MS } from '../unit-test/limit.mjs';

const args = process.argv.slice(2);
const has = (option) => args.some((arg) => arg.startsWith(option));
const reporter = import.meta.resolve('@offscreen/config/unit-test/reporter');
const guard = import.meta.resolve('@offscreen/config/unit-test/guard');
const { status, error } = spawnSync(
  process.execPath,
  [
    `--import=${guard}`,
    '--test',
    `--test-timeout=${LIMIT_MS}`,
    // node pairs reporters with destinations by order, and needs one for each when there are two.
    `--test-reporter=${reporter}`,
    '--test-reporter-destination=stderr',
    ...(has('--test-reporter=') ? [] : ['--test-reporter=spec']),
    ...(has('--test-reporter-destination=')
      ? []
      : ['--test-reporter-destination=stdout']),
    ...args,
  ],
  { stdio: 'inherit' },
);
if (error) console.error(`unit-test: cannot run node: ${error.message}`);
process.exitCode = status ?? 1;
