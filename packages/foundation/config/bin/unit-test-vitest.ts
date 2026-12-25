// `node node_modules/@offscreen/config/bin/unit-test-vitest.ts [options] [files]`: runs a
// workspace's Vitest unit tests once under the shared limit (CFG-12, CFG-13, CFG-15, CFG-16, CFG-46, CFG-47). Options
// given to Vitest here win over the workspace's configuration; the reporter judges what a case sets.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { LIMIT_MS } from '../unit-test/limit.ts';
import { OWN_PROCESS } from '../vitest/server.ts';

const own = (name: string): string =>
  import.meta.resolve(`@offscreen/config/unit-test/${name}`);
const given = process.argv.slice(2);
// The workspace's own Vitest.
const { resolve } = createRequire(join(process.cwd(), 'package.json'));
const { status } = spawnSync(
  process.execPath,
  [
    join(resolve('vitest/package.json'), '../vitest.mjs'),
    'run',
    '--pool=forks',
    `--execArgv=--import=${own('guard')}`,
    '--maxWorkers=2',
    ...(process.env.CI ? ['--sequence.shuffle.files'] : []),
    '--retry=0',
    '--allowOnly=false',
    `--testTimeout=${String(LIMIT_MS)}`,
    `--hookTimeout=${String(LIMIT_MS)}`,
    '--reporter=default',
    `--reporter=${fileURLToPath(own('vitest-reporter'))}`,
    ...given,
    // Files that need a process of their own are unit tests too (CFG-46).
    ...(/(?:^| )--project[= ]unit(?: |$)/u.test(given.join(' '))
      ? [`--project=${OWN_PROCESS}`]
      : []),
  ],
  { stdio: 'inherit' },
);
process.exitCode = status ?? 1;
