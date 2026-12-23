// Specification: what one report about a provider call does to its attempt (USG-22 to USG-28,
// USG-68) and how an estimated cost is corrected (USG-74), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Outcome } from './settlement.schema.js';
import {
  decideCorrection,
  decideEffect,
  decideSettlement,
  type EstimatedAttempt,
  type SettlementDecision,
  type SettlingAttempt,
} from './settlement.rules.js';

const attempt = (values: Partial<SettlingAttempt> = {}): SettlingAttempt => ({
  state: 'authorized',
  amountMicrousd: 1_000n,
  effectId: null,
  costUsd: null,
  costMicrousd: null,
  costBasis: null,
  ...values,
});

/** An attempt settled at 0.0002 USD. */
const settled = (
  costBasis: 'reported' | 'estimated',
  effectId: string | null,
): SettlingAttempt =>
  attempt({
    ...{ state: 'settled', costUsd: '0.0002', costMicrousd: 200n },
    ...{ costBasis, effectId },
  });

const charged = (values: Partial<Outcome> = {}): Outcome => ({
  costUsd: '0.0002',
  effectId: 'gen-1',
  ...values,
});

const estimated = (values: Partial<Outcome> = {}) =>
  charged({ basis: 'estimated', ...values });

const decide = (held: SettlingAttempt, outcome: Outcome, claimed = false) =>
  decideSettlement(held, outcome, claimed);

function booked(held: SettlingAttempt, outcome: Outcome, claimed = false) {
  const decided = decide(held, outcome, claimed);
  assert.ok(decided.kind === 'booked', decided.kind);
  return decided;
}

const refused = (reason: string) => ({ kind: 'refused', reason });

const kept: SettlementDecision = {
  kind: 'kept',
  learnedEffectId: null,
  warnings: [],
};

const ignored = { ...kept, warnings: ['report_ignored'] };

test('USG-22 USG-41 a charge books its exact cost, rounded up once to whole micro-USD, and its basis', () => {
  const outcome = charged({ costUsd: '0.00012300010' });
  assert.deepEqual(booked(attempt(), outcome), {
    kind: 'booked',
    outcome,
    effectId: 'gen-1',
    costUsd: '0.0001230001',
    costMicrousd: 124n,
    costBasis: 'reported',
    readAgain: false,
    warnings: [],
  });
  assert.equal(booked(attempt(), estimated()).costBasis, 'estimated');
});

test('USG-22 a settlement without an identity keeps the one already reported, unless that was contradicted', () => {
  const held = attempt({ effectId: 'gen-0' });
  const effectOf = (values: Partial<Outcome>) =>
    booked(held, charged(values)).effectId;
  assert.equal(effectOf({ effectId: null }), 'gen-0');
  assert.equal(effectOf({ effectId: 'gen-1' }), 'gen-1');
  assert.equal(effectOf({ effectId: null, contradictoryEffect: true }), null);
});

test('USG-68 only an estimate that has the provider’s identity is read again', () => {
  const again = (held: SettlingAttempt, outcome: Outcome) =>
    booked(held, outcome).readAgain;
  assert.equal(again(attempt(), estimated()), true);
  assert.equal(again(attempt(), charged()), false);
  assert.equal(again(attempt(), estimated({ effectId: null })), false);
  const named = attempt({ effectId: 'gen-0' });
  assert.equal(again(named, estimated({ effectId: null })), true);
  assert.equal(
    again(named, estimated({ effectId: null, contradictoryEffect: true })),
    false,
  );
});

test('USG-22 a cost of zero books zero, with or without the provider’s identity', () => {
  for (const effectId of ['gen-1', null]) {
    const zero = booked(attempt(), charged({ costUsd: '0', effectId }));
    assert.deepEqual([zero.costUsd, zero.costMicrousd], ['0', 0n]);
  }
});

test('USG-24 only an authorized attempt takes an identity, and only one no other attempt holds', () => {
  assert.deepEqual(decideEffect(attempt(), false), {
    answer: { status: 'recorded' },
    write: true,
  });
  assert.deepEqual(decideEffect(attempt(), true), {
    answer: { status: 'claimed' },
    write: false,
  });
  for (const state of ['reserved', 'released', 'settled'] as const) {
    assert.deepEqual(decideEffect(attempt({ state }), false), {
      answer: { status: 'denied', reason: 'not_authorized' },
      write: false,
    });
  }
});

test('USG-25 a cost above the reservation is booked in full and warned about', () => {
  for (const [costUsd, costMicrousd, warnings] of [
    ['0.001', 1_000n, []],
    ['0.0010001', 1_001n, ['overrun']],
    ['0.0015', 1_500n, ['overrun']],
  ] as const) {
    const decided = booked(attempt(), charged({ costUsd }));
    assert.deepEqual(decided, { ...decided, costMicrousd, warnings });
  }
});

test('USG-26 an identity another attempt holds is left out of what is booked and warned about', () => {
  const settling = booked(attempt(), charged(), true);
  assert.equal(settling.effectId, null);
  assert.equal(settling.outcome.effectId, null);
  assert.deepEqual(settling.warnings, ['effect_claimed']);
});

test('USG-27 the same result again and an estimate change nothing on a reported attempt', () => {
  const held = settled('reported', 'gen-1');
  for (const outcome of [
    charged({ costUsd: '0.00020' }),
    charged({ effectId: null }),
    estimated({ costUsd: '0.9', effectId: 'gen-2' }),
  ]) {
    assert.deepEqual(decide(held, outcome), kept);
  }
});

test('USG-27 a different reported cost or identity on a reported attempt changes nothing and is warned about', () => {
  const held = settled('reported', 'gen-1');
  for (const late of [
    charged({ costUsd: '0.0003' }),
    charged({ costUsd: '0' }),
    charged({ effectId: 'gen-2' }),
  ]) {
    assert.deepEqual(decide(held, late), ignored);
  }
});

test('USG-27 USG-68 an estimated attempt learns only the identity it lacks and another attempt does not hold', () => {
  const learned = { ...kept, learnedEffectId: 'gen-1' };
  const cheaper = estimated({ costUsd: '0.0001' });
  assert.deepEqual(decide(settled('estimated', null), cheaper), learned);
  assert.deepEqual(decide(settled('estimated', null), cheaper, true), kept);
  assert.deepEqual(decide(settled('estimated', 'gen-0'), cheaper), kept);
});

test('USG-27 USG-74 a reported result for an estimated attempt is its correction, and names the effect it lacks', () => {
  const outcome = charged({ costUsd: '0.00090' });
  const corrected = {
    kind: 'corrected',
    outcome,
    effectId: 'gen-1',
    costUsd: '0.0009',
    costMicrousd: 900n,
    deltaMicrousd: 700n,
    warnings: [],
  };
  for (const held of ['gen-1', null]) {
    assert.deepEqual(decide(settled('estimated', held), outcome), corrected);
  }
  const unnamed = { ...outcome, effectId: null };
  assert.deepEqual(decide(settled('estimated', 'gen-1'), unnamed), {
    ...corrected,
    outcome: unnamed,
  });
  const free = decide(settled('estimated', 'gen-1'), charged({ costUsd: '0' }));
  assert.ok(free.kind === 'corrected', free.kind);
  assert.equal(free.deltaMicrousd, -200n);
  const dearer = decide(
    settled('estimated', 'gen-1'),
    charged({ costUsd: '0.0015' }),
  );
  assert.ok(dearer.kind === 'corrected', dearer.kind);
  assert.deepEqual(dearer.warnings, ['overrun']);
});

test('USG-27 USG-26 a reported result whose identity was left out repeats without effect', () => {
  const held = settled('reported', null);
  assert.deepEqual(decide(held, charged(), true), kept);
  assert.deepEqual(decide(held, charged({ costUsd: '0.0009' }), true), ignored);
});

test('USG-27 a reported result of another effect than the estimate’s, or of one another attempt holds, changes nothing and is warned about', () => {
  assert.deepEqual(
    decide(settled('estimated', null), charged({ costUsd: '0.0009' }), true),
    ignored,
  );
  assert.deepEqual(
    decide(settled('estimated', 'gen-0'), charged({ costUsd: '0.0009' })),
    ignored,
  );
});

test('USG-28 only an authorized attempt settles', () => {
  for (const state of ['reserved', 'released'] as const) {
    assert.deepEqual(
      decide(attempt({ state }), charged()),
      refused('not_authorized'),
    );
  }
});

test('USG-46 a cost beyond the amounts Usage keeps is refused', () => {
  const most = '9223372036854.775807';
  assert.equal(
    booked(attempt(), charged({ costUsd: most })).costMicrousd,
    2n ** 63n - 1n,
  );
  for (const held of [attempt(), settled('estimated', 'gen-1')]) {
    assert.deepEqual(
      decide(held, charged({ costUsd: '9223372036854.7758071' })),
      refused('invalid_input'),
    );
  }
});

/** An attempt settled at an estimate of 0.0002 USD. */
const estimate = (values: Partial<EstimatedAttempt> = {}) => ({
  state: 'settled' as const,
  costUsd: '0.0002',
  costMicrousd: 200n,
  costBasis: 'estimated' as const,
  ...values,
});

test('USG-74 USG-41 a correction moves the cost by the difference, up or down, rounded up once', () => {
  for (const [costUsd, stored, costMicrousd, deltaMicrousd] of [
    ['0.0003501', '0.0003501', 351n, 151n],
    ['0.00005', '0.00005', 50n, -150n],
    ['0', '0', 0n, -200n],
    ['0.000200', '0.0002', 200n, 0n],
  ] as const) {
    assert.deepEqual(
      decideCorrection(estimate(), costUsd),
      { kind: 'corrected', costUsd: stored, costMicrousd, deltaMicrousd },
      costUsd,
    );
  }
});

test('USG-74 a reported cost never changes: the same one is there already, another conflicts', () => {
  const reported = estimate({ costBasis: 'reported' });
  assert.deepEqual(decideCorrection(reported, '0.00020'), { kind: 'existing' });
  assert.deepEqual(decideCorrection(reported, '0.0003'), { kind: 'conflict' });
});

test('USG-74 only a settled attempt is corrected, and only by a cost Usage can hold', () => {
  for (const state of ['reserved', 'authorized', 'released'] as const) {
    const attempt = estimate({
      state,
      costUsd: null,
      costMicrousd: null,
      costBasis: null,
    });
    assert.deepEqual(decideCorrection(attempt, '0.0003'), {
      kind: 'refused',
      reason: 'not_settled',
    });
  }
  assert.deepEqual(decideCorrection(estimate(), '1e13'), {
    kind: 'refused',
    reason: 'invalid_input',
  });
});
