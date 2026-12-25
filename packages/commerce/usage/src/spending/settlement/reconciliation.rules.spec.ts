import { expect, test } from 'vitest';
import { decidePostponement } from './reconciliation.rules.js';

const HOUR_MS = 3_600_000;
const ENDED_AT = '2026-06-01T00:00:00.000Z';
/** An estimate whose record is due one hour after its attempt ended. */
const DUE = {
  state: 'settled',
  endedAt: ENDED_AT,
  reconcileAfter: '2026-06-01T01:00:00.000Z',
} as const;

/** The time `sinceMs` after the attempt ended. */
function makeFacts(sinceMs: number) {
  return { now: Date.parse(ENDED_AT) + sinceMs, otherIdentity: false };
}

test.each([
  { since: '1 second', sinceMs: 1000, readAfter: '2026-06-01T00:00:02.000Z' },
  { since: '1 hour', sinceMs: HOUR_MS, readAfter: '2026-06-01T02:00:00.000Z' },
  {
    since: '3 hours',
    sinceMs: 3 * HOUR_MS,
    readAfter: '2026-06-01T06:00:00.000Z',
  },
  {
    since: '12 hours',
    sinceMs: 12 * HOUR_MS,
    readAfter: '2026-06-02T00:00:00.000Z',
  },
  {
    since: '20 hours',
    sinceMs: 20 * HOUR_MS,
    readAfter: '2026-06-02T00:00:00.000Z',
  },
  {
    since: '1 ms less than 24 hours',
    sinceMs: 24 * HOUR_MS - 1,
    readAfter: '2026-06-02T00:00:00.000Z',
  },
])(
  'USG-75 a read postponed $since after the end is due at $readAfter, twice that time and at most 24 hours after the end',
  ({ sinceMs, readAfter }) => {
    const decided = decidePostponement(DUE, makeFacts(sinceMs));

    expect(decided).toStrictEqual({
      answer: { kind: 'postponed', readAfter },
      write: true,
    });
  },
);

test.each([{ hours: 24 }, { hours: 72 }])(
  'USG-186 no read is due any more $hours hours after the end',
  ({ hours }) => {
    const decided = decidePostponement(DUE, makeFacts(hours * HOUR_MS));

    expect(decided).toStrictEqual({ answer: { kind: 'ended' }, write: true });
  },
);

test('USG-187 a record of another model or host ends the reads at once', () => {
  const facts = { ...makeFacts(HOUR_MS), otherIdentity: true };

  const decided = decidePostponement(DUE, facts);

  expect(decided).toStrictEqual({ answer: { kind: 'ended' }, write: true });
});

test('USG-188 a settled attempt without a read due gets none, and is not written', () => {
  const attempt = { ...DUE, reconcileAfter: null };

  const decided = decidePostponement(attempt, makeFacts(HOUR_MS));

  expect(decided).toStrictEqual({ answer: { kind: 'ended' }, write: false });
});

test.each([
  { state: 'reserved' },
  { state: 'authorized' },
  { state: 'released' },
] as const)(
  'USG-189 a read of an attempt that is $state is refused, and not written',
  ({ state }) => {
    const attempt = { ...DUE, state };

    const decided = decidePostponement(attempt, makeFacts(HOUR_MS));

    expect(decided).toStrictEqual({
      answer: { kind: 'refused', code: 'not_settled' },
      write: false,
    });
  },
);
