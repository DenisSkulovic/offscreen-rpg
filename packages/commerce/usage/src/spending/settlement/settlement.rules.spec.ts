import { expect, test } from 'vitest';
import { MAX_BIGINT } from '../../money/money.rules.js';
import {
  decideCorrection,
  decideEffect,
  decideSettlement,
} from './settlement.rules.js';
import type { SettlingAttempt } from './settlement.rules.js';
import type { Outcome } from './settlement.schema.js';

/** The largest amount Usage keeps, in USD, and a ten-millionth more. */
const MOST_USD = '9223372036854.775807';
const TOO_MUCH_USD = '9223372036854.7758071';
const KEPT = { kind: 'kept', learnedEffectId: null, warnings: [] };
const IGNORED = { ...KEPT, warnings: ['report_ignored'] };

/** An authorized attempt that reserved 1,000 micro-USD. */
function makeAttempt(changes: Partial<SettlingAttempt> = {}): SettlingAttempt {
  return {
    state: 'authorized',
    amountMicrousd: 1000n,
    effectId: null,
    costUsd: null,
    costMicrousd: null,
    costBasis: null,
    ...changes,
  };
}

/** An attempt settled at 0.0002 USD. */
function makeSettled(
  costBasis: 'reported' | 'estimated',
  effectId: string | null,
): SettlingAttempt {
  return makeAttempt({
    state: 'settled',
    costUsd: '0.0002',
    costMicrousd: 200n,
    costBasis,
    effectId,
  });
}

/** The provider's report of 0.0002 USD for the effect `gen-1`. */
function makeReport(changes: Partial<Outcome> = {}): Outcome {
  return { costUsd: '0.0002', effectId: 'gen-1', ...changes };
}

function makeEstimate(changes: Partial<Outcome> = {}): Outcome {
  return makeReport({ basis: 'estimated', ...changes });
}

test('USG-22 USG-41 USG-147 USG-150 USG-253 a report books its exact cost, rounded up once, as reported, with its identity', () => {
  const outcome = makeReport({ costUsd: '0.00012300010' });

  const decided = decideSettlement(makeAttempt(), outcome, false);

  expect(decided).toStrictEqual({
    kind: 'booked',
    outcome,
    effectId: 'gen-1',
    costUsd: '0.0001230001',
    costMicrousd: 124n,
    costBasis: 'reported',
    readAgain: false,
    warnings: [],
  });
});

test.each([
  { which: 'with the identity gen-1', effectId: 'gen-1', readAgain: true },
  { which: 'without an identity', effectId: null, readAgain: false },
])(
  'USG-68 USG-147 an estimate $which is booked as one, and its record read again: $readAgain',
  ({ effectId, readAgain }) => {
    const outcome = makeEstimate({ effectId });

    const decided = decideSettlement(makeAttempt(), outcome, false);

    expect(decided).toStrictEqual({
      kind: 'booked',
      outcome,
      effectId,
      costUsd: '0.0002',
      costMicrousd: 200n,
      costBasis: 'estimated',
      readAgain,
      warnings: [],
    });
  },
);

test.each([
  { says: 'none', changes: { effectId: null }, kept: 'gen-0', again: true },
  {
    says: 'another',
    changes: { effectId: 'gen-1' },
    kept: 'gen-1',
    again: true,
  },
  {
    says: 'contradicting ones',
    changes: { effectId: null, contradictoryEffect: true },
    kept: null,
    again: false,
  },
] as const)(
  'USG-68 USG-151 USG-152 of the identities gen-0 recorded before and $says settled, the attempt has $kept',
  ({ changes, kept, again }) => {
    const attempt = makeAttempt({ effectId: 'gen-0' });

    const decided = decideSettlement(attempt, makeEstimate(changes), false);

    expect(decided).toMatchObject({ effectId: kept, readAgain: again });
  },
);

test.each([{ effectId: 'gen-1' }, { effectId: null }])(
  'USG-22 a cost of zero is booked as zero with the identity $effectId',
  ({ effectId }) => {
    const outcome = makeReport({ costUsd: '0', effectId });

    const decided = decideSettlement(makeAttempt(), outcome, false);

    expect(decided).toMatchObject({
      kind: 'booked',
      costUsd: '0',
      costMicrousd: 0n,
      effectId,
    });
  },
);

test.each([
  { taken: false, answer: 'recorded', write: true },
  { taken: true, answer: 'claimed', write: false },
])(
  'USG-24 USG-26 USG-158 an identity that another attempt holds ($taken) answers $answer',
  ({ taken, answer, write }) => {
    const decided = decideEffect(makeAttempt(), taken);

    expect(decided).toStrictEqual({ answer: { kind: answer }, write });
  },
);

test.each([
  { state: 'reserved' },
  { state: 'released' },
  { state: 'settled' },
] as const)(
  'USG-159 an attempt that is $state takes no identity',
  ({ state }) => {
    const decided = decideEffect(makeAttempt({ state }), false);

    expect(decided).toStrictEqual({
      answer: { kind: 'refused', code: 'not_authorized' },
      write: false,
    });
  },
);

test.each([
  { costUsd: '0.001', costMicrousd: 1000n, warnings: [] },
  { costUsd: '0.0010001', costMicrousd: 1001n, warnings: ['overrun'] },
  { costUsd: '0.0015', costMicrousd: 1500n, warnings: ['overrun'] },
  { costUsd: MOST_USD, costMicrousd: MAX_BIGINT, warnings: ['overrun'] },
])(
  'USG-25 USG-149 USG-265 a cost of $costUsd USD against 1,000 micro-USD reserved is booked in full, with the warnings $warnings',
  ({ costUsd, costMicrousd, warnings }) => {
    const outcome = makeReport({ costUsd });

    const decided = decideSettlement(makeAttempt(), outcome, false);

    expect(decided).toMatchObject({ kind: 'booked', costMicrousd });
    expect(decided).toHaveProperty('warnings', warnings);
  },
);

test('USG-26 USG-149 USG-161 an identity another attempt holds is left out of what is booked, with a warning', () => {
  const outcome = makeReport({ costUsd: '0.0015' });

  const decided = decideSettlement(makeAttempt(), outcome, true);

  expect(decided).toStrictEqual({
    kind: 'booked',
    outcome: { costUsd: '0.0015', effectId: null },
    effectId: null,
    costUsd: '0.0015',
    costMicrousd: 1500n,
    costBasis: 'reported',
    readAgain: false,
    warnings: ['effect_claimed', 'overrun'],
  });
});

test.each([
  {
    repeat: 'the same cost, spelled otherwise',
    outcome: makeReport({ costUsd: '0.00020' }),
  },
  {
    repeat: 'the same cost without an identity',
    outcome: makeReport({ effectId: null }),
  },
  {
    repeat: 'an estimate of another cost and identity',
    outcome: makeEstimate({ costUsd: '0.9', effectId: 'gen-2' }),
  },
])(
  'USG-27 USG-162 USG-163 a reported attempt keeps its cost under $repeat',
  ({ outcome }) => {
    const attempt = makeSettled('reported', 'gen-1');

    const decided = decideSettlement(attempt, outcome, false);

    expect(decided).toStrictEqual(KEPT);
  },
);

test.each([
  { which: 'another cost', outcome: makeReport({ costUsd: '0.0003' }) },
  { which: 'a cost of zero', outcome: makeReport({ costUsd: '0' }) },
  { which: 'another identity', outcome: makeReport({ effectId: 'gen-2' }) },
])(
  'USG-149 USG-167 a report of $which changes nothing of a reported attempt and is warned about',
  ({ outcome }) => {
    const attempt = makeSettled('reported', 'gen-1');

    const decided = decideSettlement(attempt, outcome, false);

    expect(decided).toStrictEqual(IGNORED);
  },
);

test.each([
  { costUsd: '0.0002', expected: KEPT, as: 'the same result' },
  { costUsd: '0.0009', expected: IGNORED, as: 'another one' },
])(
  'USG-162 USG-167 a report of $costUsd USD under the identity left out before is $as',
  ({ costUsd, expected }) => {
    const attempt = makeSettled('reported', null);

    const decided = decideSettlement(attempt, makeReport({ costUsd }), true);

    expect(decided).toStrictEqual(expected);
  },
);

test.each([
  { has: null, taken: false, learned: 'gen-1' },
  { has: null, taken: true, learned: null },
  { has: 'gen-0', taken: false, learned: null },
])(
  'USG-163 USG-164 an estimate with the identity $has, offered gen-1 that another holds ($taken), learns $learned and keeps its cost',
  ({ has, taken, learned }) => {
    const attempt = makeSettled('estimated', has);
    const outcome = makeEstimate({ costUsd: '0.0001' });

    const decided = decideSettlement(attempt, outcome, taken);

    expect(decided).toStrictEqual({ ...KEPT, learnedEffectId: learned });
  },
);

test.each([
  { has: 'gen-1', named: 'gen-1' },
  { has: 'gen-1', named: null },
  { has: null, named: 'gen-1' },
])(
  'USG-165 USG-166 a report under $named corrects an estimate under $has, which is gen-1 from then on',
  ({ has, named }) => {
    const attempt = makeSettled('estimated', has);
    const outcome = makeReport({ costUsd: '0.00090', effectId: named });

    const decided = decideSettlement(attempt, outcome, false);

    expect(decided).toStrictEqual({
      kind: 'corrected',
      outcome,
      effectId: 'gen-1',
      costUsd: '0.0009',
      costMicrousd: 900n,
      deltaMicrousd: 700n,
      warnings: [],
    });
  },
);

test.each([
  { costUsd: '0', costMicrousd: 0n, deltaMicrousd: -200n, warnings: [] },
  {
    costUsd: '0.0015',
    costMicrousd: 1500n,
    deltaMicrousd: 1300n,
    warnings: ['overrun'],
  },
])(
  'USG-25 USG-165 a report of $costUsd USD moves an estimate of 0.0002 by $deltaMicrousd, with the warnings $warnings',
  ({ costUsd, costMicrousd, deltaMicrousd, warnings }) => {
    const attempt = makeSettled('estimated', 'gen-1');

    const decided = decideSettlement(attempt, makeReport({ costUsd }), false);

    expect(decided).toMatchObject({ costMicrousd, deltaMicrousd });
    expect(decided).toHaveProperty('warnings', warnings);
  },
);

test.each([
  { which: 'another attempt holds', has: null, taken: true },
  { which: 'is not the estimate’s', has: 'gen-0', taken: false },
])(
  'USG-167 a report under an identity that $which changes nothing of an estimate and is warned about',
  ({ has, taken }) => {
    const attempt = makeSettled('estimated', has);
    const outcome = makeReport({ costUsd: '0.0009' });

    const decided = decideSettlement(attempt, outcome, taken);

    expect(decided).toStrictEqual(IGNORED);
  },
);

test.each([{ state: 'reserved' }, { state: 'released' }] as const)(
  'USG-28 USG-146 an attempt that is $state does not settle',
  ({ state }) => {
    const attempt = makeAttempt({ state });

    const decided = decideSettlement(attempt, makeReport(), false);

    expect(decided).toStrictEqual({ kind: 'refused', code: 'not_authorized' });
  },
);

test.each([
  { of: 'a call', attempt: makeAttempt() },
  { of: 'an estimate', attempt: makeSettled('estimated', 'gen-1') },
])('USG-265 USG-269 a larger cost of $of is refused', ({ attempt }) => {
  const outcome = makeReport({ costUsd: TOO_MUCH_USD });

  const decided = decideSettlement(attempt, outcome, false);

  expect(decided).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
});

test.each([
  { costUsd: '0.0003501', stored: '0.0003501', micro: 351n, delta: 151n },
  { costUsd: '0.00005', stored: '0.00005', micro: 50n, delta: -150n },
  { costUsd: '0', stored: '0', micro: 0n, delta: -200n },
  { costUsd: '0.000200', stored: '0.0002', micro: 200n, delta: 0n },
])(
  'USG-41 USG-74 USG-253 a correction to $costUsd USD moves an estimate of 200 micro-USD by $delta, rounded up once',
  ({ costUsd, stored, micro, delta }) => {
    const decided = decideCorrection(makeSettled('estimated', null), costUsd);

    expect(decided).toStrictEqual({
      kind: 'corrected',
      costUsd: stored,
      costMicrousd: micro,
      deltaMicrousd: delta,
    });
  },
);

test.each([
  { held: '0.0002', costUsd: '0.00020', kind: 'existing' },
  { held: '0.00020', costUsd: '0.0002', kind: 'existing' },
  { held: '0.0002', costUsd: '0.0003', kind: 'conflict' },
])(
  'USG-183 USG-184 a cost of $costUsd USD for an attempt reported at $held answers $kind',
  ({ held, costUsd, kind }) => {
    const attempt = { ...makeSettled('reported', null), costUsd: held };
    const decided = decideCorrection(attempt, costUsd);

    expect(decided).toStrictEqual({ kind });
  },
);

test.each([
  { state: 'reserved' },
  { state: 'authorized' },
  { state: 'released' },
] as const)(
  'USG-185 an attempt that is $state is not corrected',
  ({ state }) => {
    const decided = decideCorrection(makeAttempt({ state }), '0.0003');

    expect(decided).toStrictEqual({ kind: 'refused', code: 'not_settled' });
  },
);

test('USG-269 USG-279 a correction is taken at one billion USD and refused above, also reported', () => {
  const estimate = makeSettled('estimated', null);
  const report = makeReport({ costUsd: '1000000000.000001' });
  const taken = decideCorrection(estimate, '1000000000');
  const stated = decideCorrection(estimate, report.costUsd);
  const reported = decideSettlement(estimate, report, false);
  expect(taken).toMatchObject({ costMicrousd: 10n ** 15n });
  expect([stated.kind, reported.kind]).toStrictEqual(['refused', 'refused']);
});
