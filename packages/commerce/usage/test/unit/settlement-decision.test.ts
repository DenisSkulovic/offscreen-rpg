// Specification: what one report about a provider call does to its attempt (USG-22 to USG-28,
// USG-68), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideSettlement,
  type SettlementDecision,
  type SettlingAttempt,
} from '../../src/decisions/settlement.js';
import type { Outcome } from '../../src/inputs.js';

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

type Charged = Extract<Outcome, { kind: 'charged' }>;
const charged = (values: Partial<Charged> = {}): Charged => ({
  kind: 'charged',
  costUsd: '0.0002',
  effectId: 'gen-1',
  ...values,
});
const estimated = (values: Partial<Charged> = {}) =>
  charged({ basis: 'estimated', ...values });

const decide = (held: SettlingAttempt, outcome: Outcome, claimed = false) =>
  decideSettlement(held, outcome, claimed);
function booked(held: SettlingAttempt, outcome: Outcome, claimed = false) {
  const decided = decide(held, outcome, claimed);
  assert.ok(decided.kind === 'booked', decided.kind);
  return decided;
}
const refused = (reason: string) => ({ kind: 'refused', reason });
const unchanged: SettlementDecision = {
  kind: 'kept',
  learnedEffectId: null,
  recordReport: false,
  amountConflict: false,
};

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
    overrun: false,
  });
  assert.equal(booked(attempt(), estimated()).costBasis, 'estimated');
});

test('USG-22 a settlement without an identity keeps the one already reported, unless that was contradicted', () => {
  const held = attempt({ effectId: 'gen-0' });
  const effectOf = (values: Partial<Charged>) =>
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

test('USG-23 a call that was not charged settles at zero, and only with the provider’s identity', () => {
  const zero = booked(attempt(), { kind: 'not_charged', effectId: 'gen-1' });
  assert.deepEqual([zero.costUsd, zero.costMicrousd], ['0', 0n]);
  for (const held of [attempt(), settled('reported', 'gen-1')]) {
    assert.deepEqual(
      decide(held, { kind: 'not_charged', effectId: null }),
      refused('evidence_required'),
    );
  }
});

test('USG-24 an unknown outcome is held and may name the effect', () => {
  assert.deepEqual(decide(attempt(), { kind: 'unknown', effectId: 'gen-1' }), {
    kind: 'held',
    outcome: { kind: 'unknown', effectId: 'gen-1' },
    effectId: 'gen-1',
  });
  assert.deepEqual(decide(attempt(), { kind: 'unknown' }), {
    kind: 'held',
    outcome: { kind: 'unknown' },
    effectId: null,
  });
});

test('USG-25 a cost above the reservation is booked in full and is an overrun', () => {
  const cost = (costUsd: string) => {
    const { costMicrousd, overrun } = booked(attempt(), charged({ costUsd }));
    return [costMicrousd, overrun];
  };
  assert.deepEqual(cost('0.001'), [1_000n, false]);
  assert.deepEqual(cost('0.0010001'), [1_001n, true]);
  assert.deepEqual(cost('0.0015'), [1_500n, true]);
});

test('USG-26 an identity another attempt holds is left out of what is booked, held and recorded', () => {
  const settling = booked(attempt(), charged(), true);
  assert.equal(settling.effectId, null);
  assert.equal(settling.outcome.effectId, null);
  assert.deepEqual(
    decide(attempt(), { kind: 'unknown', effectId: 'gen-1' }, true),
    {
      kind: 'held',
      outcome: { kind: 'unknown', effectId: null },
      effectId: null,
    },
  );
});

test('USG-27 the same result again, an unknown one and an estimate change nothing on a reported attempt', () => {
  const held = settled('reported', 'gen-1');
  for (const outcome of [
    charged({ costUsd: '0.00020' }),
    charged({ effectId: null }),
    { kind: 'unknown', effectId: 'gen-2' } as const,
    estimated({ costUsd: '0.9', effectId: 'gen-2' }),
  ]) {
    assert.deepEqual(decide(held, outcome), unchanged, outcome.kind);
  }
});

test('USG-27 a different reported cost or identity on a reported attempt is recorded and conflicts', () => {
  const conflict = { ...unchanged, recordReport: true, amountConflict: true };
  const held = settled('reported', 'gen-1');
  assert.deepEqual(decide(held, charged({ costUsd: '0.0003' })), conflict);
  assert.deepEqual(decide(held, charged({ effectId: 'gen-2' })), conflict);
  assert.deepEqual(
    decide(held, { kind: 'not_charged', effectId: 'gen-1' }),
    conflict,
  );
});

test('USG-27 USG-68 an estimated attempt learns only the identity it lacks and another attempt does not hold', () => {
  const learned = { ...unchanged, learnedEffectId: 'gen-1' };
  const cheaper = estimated({ costUsd: '0.0001' });
  assert.deepEqual(decide(settled('estimated', null), cheaper), learned);
  assert.deepEqual(
    decide(settled('estimated', null), cheaper, true),
    unchanged,
  );
  assert.deepEqual(decide(settled('estimated', 'gen-0'), cheaper), unchanged);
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
  };
  for (const held of ['gen-1', null]) {
    assert.deepEqual(decide(settled('estimated', held), outcome), corrected);
  }
  const unnamed = { ...outcome, effectId: null };
  assert.deepEqual(decide(settled('estimated', 'gen-1'), unnamed), {
    ...corrected,
    outcome: unnamed,
  });
  const free = decide(settled('estimated', 'gen-1'), {
    kind: 'not_charged',
    effectId: 'gen-1',
  });
  assert.ok(free.kind === 'corrected', free.kind);
  assert.equal(free.deltaMicrousd, -200n);
});

test('USG-27 USG-26 a reported result whose identity was left out repeats without effect', () => {
  const held = settled('reported', null);
  assert.deepEqual(decide(held, charged(), true), unchanged);
  assert.deepEqual(decide(held, charged({ costUsd: '0.0009' }), true), {
    ...unchanged,
    recordReport: true,
    amountConflict: true,
  });
});

test('USG-27 a reported result of another effect than the estimate’s, or of one another attempt holds, is only recorded', () => {
  assert.deepEqual(
    decide(settled('estimated', null), charged({ costUsd: '0.0009' }), true),
    { ...unchanged, recordReport: true },
  );
  assert.deepEqual(
    decide(settled('estimated', 'gen-0'), charged({ costUsd: '0.0009' })),
    { ...unchanged, recordReport: true },
  );
});

test('USG-28 only an authorized attempt settles', () => {
  for (const state of ['reserved', 'released'] as const) {
    assert.deepEqual(
      decide(attempt({ state }), charged()),
      refused('not_authorized'),
    );
  }
  // The state is judged before the evidence.
  assert.deepEqual(
    decide(attempt({ state: 'reserved' }), {
      kind: 'not_charged',
      effectId: null,
    }),
    refused('not_authorized'),
  );
});

test('USG-46 a cost beyond the amounts Usage keeps is refused', () => {
  const most = '9223372036854.775807';
  assert.equal(
    booked(attempt(), charged({ costUsd: most })).costMicrousd,
    2n ** 63n - 1n,
  );
  assert.deepEqual(
    decide(attempt(), charged({ costUsd: '9223372036854.7758071' })),
    refused('invalid_input'),
  );
});
