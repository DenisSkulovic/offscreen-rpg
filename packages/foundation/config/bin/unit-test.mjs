// `node node_modules/@offscreen/config/bin/unit-test.mjs [options] <files>`: runs unit tests with
// `node --test` under the shared limit (CFG-12 to CFG-14, CFG-16). node's own timeout stops a case
// that waits; it cannot stop one that blocks the process, and a case can raise it, so a second
// reporter judges the time each case took and sets the exit status.
import { LIMIT_MS } from '../unit-test/limit.mjs';
import { allowedArguments, runGuarded } from '../unit-test/run.mjs';

const args = allowedArguments(
  'unit-test',
  /^--test-(?:name-pattern|reporter|reporter-destination)=/u,
);
const has = (option) => args.some((arg) => arg.startsWith(option));
const reporter = import.meta.resolve('@offscreen/config/unit-test/reporter');
runGuarded('unit-test', [
  '--test',
  '--test-isolation=process',
  // Several units are tested side by side, so one file for every core in each would slow every case.
  '--test-concurrency=2',
  `--test-timeout=${LIMIT_MS}`,
  // node pairs reporters with destinations by order, and needs one for each when there are two.
  `--test-reporter=${reporter}`,
  '--test-reporter-destination=stderr',
  ...(has('--test-reporter=') ? [] : ['--test-reporter=spec']),
  ...(has('--test-reporter-destination=')
    ? []
    : ['--test-reporter-destination=stdout']),
  ...args,
]);
