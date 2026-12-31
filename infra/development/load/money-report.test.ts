import { expect, test } from 'vitest';

import { countBusy, toReport } from './money-report.ts';
import type { Round } from './money-report.ts';

const ROUND: Round = {
  name: '1 ms delay',
  seconds: 10,
  changes: 600,
  steps: 40,
  timesMs: [30, 10, 20, 40],
  refusals: { busy: 3 },
  roundTripMs: 1.4,
};
const QUIET = { loadBefore: 0.5, processors: 12 };

test('DEV-75 prints a round as figures a second, its times, its refusals and its round trip', () => {
  const report = toReport([ROUND], QUIET);

  expect(report).toMatch(
    /1 ms delay +60 +4\.0 +30\.0 +40\.0 +1\.40 +busy 3\n/u,
  );
});

test('DEV-75 names the objective also when the last round is below it', () => {
  const report = toReport([ROUND], QUIET);

  expect(report).toContain(
    'Objective: 1250 changes/s with the 1 ms delay (issue #630): the last round made 60.',
  );
});

test('DEV-78 says that the figures of a busy computer may be too low', () => {
  const report = toReport([ROUND], { loadBefore: 7.2, processors: 12 });

  expect(report).toContain(
    'Load average before the run: 7.2 on 12 processors. The computer was busy: the figures may be too low.',
  );
});

test('DEV-78 does not warn of a quiet computer', () => {
  const report = toReport([ROUND], QUIET);

  expect(report).toMatch(
    /Load average before the run: 0\.5 on 12 processors\.\n/u,
  );
});

test('DEV-79 counts a change that was refused as busy', () => {
  const refusals: Record<string, number> = { busy: 1 };

  countBusy(refusals, { kind: 'refused', code: 'busy' });

  expect(refusals).toEqual({ busy: 2 });
});

test.each([
  [{ kind: 'refused', code: 'transaction_failed' }, 'transaction_failed'],
  [{ kind: 'conflict' }, 'conflict'],
  [{ kind: 'commit_unknown' }, 'commit_unknown'],
])('DEV-79 ends the measurement on %o', (answer, named) => {
  expect(() => {
    countBusy({}, answer);
  }).toThrow(named);
});
