// `node node_modules/@offscreen/config/bin/unit-test.ts [options] <files>`: runs unit tests with
// `node --test` under the shared limit (CFG-12 to CFG-14, CFG-16). node's own timeout stops a case
// that waits; it cannot stop one that blocks the process, and a case can raise it, so a second
// reporter judges the time each case took and sets the exit status.
import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { LIMIT_MS } from '../unit-test/limit.ts';

const own = (name: string): string =>
  import.meta.resolve(`@offscreen/config/unit-test/${name}`);
const { status } = spawnSync(
  process.execPath,
  [
    '--test',
    `--import=${own('guard')}`,
    // Several units are tested side by side; a file for every core in each would slow every case.
    '--test-concurrency=2',
    `--test-timeout=${String(LIMIT_MS)}`,
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${own('reporter')}`,
    '--test-reporter-destination=stderr',
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
);
process.exitCode = status ?? 1;
