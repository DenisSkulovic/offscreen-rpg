import { expect, test } from 'vitest';
import {
  countFailure,
  countLeft,
  countTaken,
  failureCode,
  hasTime,
  startReport,
} from './sweep.rules.js';

const STARTED = new Date('2026-12-22T12:00:00Z');

test("BIL-118 an event that failed has the error's code", () => {
  const code = failureCode({ kind: 'failed', code: 'no_such' });

  expect(code).toBe('no_such');
});

test('BIL-119 an event given up failed with event_given_up', () => {
  const code = failureCode({ kind: 'processed', outcome: 'failed' });

  expect(code).toBe('event_given_up');
});

test.each([
  { answer: { kind: 'skipped' } as const },
  { answer: { kind: 'processed', outcome: 'synced' } as const },
])('BIL-117 an event that answered $answer has not failed', ({ answer }) => {
  const code = failureCode(answer);

  expect(code).toBeUndefined();
});

test('BIL-117 failures are counted by their code', () => {
  const failures = countFailure(
    countFailure(countFailure({}, 'api_error'), 'x'),
    'api_error',
  );

  expect(failures).toStrictEqual({ api_error: 2, x: 1 });
});

test('BIL-117 a sweep starts with nothing listed, nothing taken and both running', () => {
  const report = startReport();

  expect(report).toStrictEqual({
    listed: 0,
    stored: 0,
    listing: 'running',
    due: 0,
    taken: 0,
    failures: {},
    sweep: 'running',
    orders: { taken: 0, unfinished: 0, failures: {} },
  });
});

test('BIL-228 each order taken is counted, and one that failed by its code', () => {
  const report = countTaken(countTaken(startReport(), 'api_error'), undefined);

  expect(report.orders).toStrictEqual({
    taken: 2,
    unfinished: 0,
    failures: { api_error: 1 },
  });
});

test.each([
  { overdue: 0, failures: {} },
  { overdue: 2, failures: { membership_not_ended: 2 } },
])(
  'BIL-228 BIL-229 with $overdue orders unfinished for over an hour the sweep has failed with $failures',
  ({ overdue, failures }) => {
    const report = countLeft(startReport(), { unfinished: 3, overdue });

    expect([report.orders.unfinished, report.failures]).toStrictEqual([
      3,
      failures,
    ]);
  },
);

test.each([
  { after: 119_999, has: true },
  { after: 120_000, has: false },
])(
  'BIL-162 BIL-163 $after ms after its start a sweep limited to 2 minutes has time left: $has',
  ({ after, has }) => {
    const left = hasTime(STARTED, new Date(STARTED.getTime() + after), 120_000);

    expect(left).toBe(has);
  },
);
