import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ackRefusal,
  checkPolicyPublish,
  policyDigest,
  releasedNoEffectDecision,
  resumeRefusal,
  SIBLING_SCAN_LIMIT,
  type StoredObservationFacts,
} from '../../src/admin.js';
import { parseDecimal } from '../../src/money.js';
import type { MoneyRule } from '../../src/schemas.js';
import {
  claimOf,
  holdKind,
  holdReasonOf,
  isOverrun,
  missingMetering,
  observationDigest,
  planFinal,
  planNonFinal,
  planSettledRepeat,
  type EffectTriplet,
  type FinalFacts,
} from '../../src/settlement.js';

const EFFECT: EffectTriplet = {
  issuer: 'issuer',
  billingNamespace: 'billing',
  providerEffectId: 'effect-1',
};
const sha = (c: string) => c.repeat(64);

const finalFacts = (over: Partial<FinalFacts> = {}): FinalFacts => ({
  state: 'dispatch_committed',
  final: true,
  amount: parseDecimal('0.0123'),
  source: 'guard',
  evidenceHasEffectId: true,
  claim: 'assign',
  zeroExceptionReady: false,
  routeAnomaly: false,
  missingMetering: false,
  ...over,
});

test('effect claim: assigned once, repeated exactly, never overwritten', () => {
  assert.equal(claimOf(null, null, false), 'none');
  assert.equal(claimOf(EFFECT, null, false), 'stored_only');
  assert.equal(claimOf(null, EFFECT, false), 'assign');
  assert.equal(claimOf(null, EFFECT, true), 'other_attempt');
  assert.equal(claimOf(EFFECT, { ...EFFECT }, false), 'same');
  assert.equal(
    claimOf(EFFECT, { ...EFFECT, providerEffectId: 'effect-2' }, false),
    'different_own',
  );
  assert.equal(
    claimOf(EFFECT, { ...EFFECT, billingNamespace: 'other' }, false),
    'different_own',
  );
});

test('attributable final receipt books and assigns the effect', () => {
  const plan = planFinal(finalFacts());
  assert.deepEqual(
    [plan.action, plan.assignEffect, plan.zeroException, plan.reasons],
    ['book', true, false, []],
  );
  assert.equal(planFinal(finalFacts({ claim: 'same' })).assignEffect, false);
  assert.equal(planFinal(finalFacts({ state: 'uncertain' })).action, 'book');
});

test('known final charge is booked regardless of anomalies, which only hold', () => {
  const plan = planFinal(
    finalFacts({ routeAnomaly: true, missingMetering: true }),
  );
  assert.equal(plan.action, 'book');
  assert.deepEqual(plan.reasons, ['route_anomaly', 'missing_metering']);
});

test('negative: not final, malformed or unattributable evidence is never booked', () => {
  const notFinal = planFinal(finalFacts({ final: false }));
  assert.deepEqual(
    [notFinal.action, notFinal.reasons],
    ['retain', ['not_final']],
  );
  const malformed = planFinal(finalFacts({ amount: undefined }));
  assert.deepEqual(
    [malformed.action, malformed.reasons],
    ['retain', ['malformed_evidence']],
  );
  const absent = planFinal(
    finalFacts({ evidenceHasEffectId: false, claim: 'none' }),
  );
  assert.deepEqual(
    [absent.action, absent.reasons],
    ['retain', ['missing_effect_id']],
  );
});

test('negative: a conflicting effect identity books nothing and holds', () => {
  for (const claim of ['other_attempt', 'different_own'] as const) {
    const plan = planFinal(finalFacts({ claim }));
    assert.deepEqual(
      [plan.action, plan.assignEffect, plan.reasons],
      ['conflict', false, ['effect_conflict']],
    );
  }
});

test('negative: evidence for an unsent attempt is a state mismatch, not a charge', () => {
  for (const state of ['reserved', 'released'] as const) {
    const plan = planFinal(finalFacts({ state }));
    assert.deepEqual(
      [plan.action, plan.reasons],
      ['conflict', ['state_mismatch']],
    );
  }
});

test('zero exception needs operator, fenced predicates and no effect ID at all', () => {
  const base = finalFacts({
    evidenceHasEffectId: false,
    claim: 'none',
    amount: parseDecimal('0.000'),
    source: 'operator',
    zeroExceptionReady: true,
  });
  const ok = planFinal(base);
  assert.deepEqual(
    [ok.action, ok.zeroException, ok.assignEffect],
    ['book', true, false],
  );
  for (const over of [
    { source: 'guard' as const },
    { zeroExceptionReady: false },
    { claim: 'stored_only' as const },
    { amount: parseDecimal('0.01') },
  ]) {
    const plan = planFinal({ ...base, ...over });
    assert.equal(plan.action, 'retain');
    assert.deepEqual(plan.reasons, ['missing_effect_id']);
  }
});

test('repeated receipt: compatible spelling is the same settlement, never a second debit', () => {
  assert.deepEqual(planSettledRepeat({ amountEqual: true, claim: 'same' }), {
    same: true,
  });
  assert.deepEqual(
    planSettledRepeat({ amountEqual: true, claim: 'stored_only' }),
    {
      same: true,
    },
  );
  assert.deepEqual(planSettledRepeat({ amountEqual: false, claim: 'same' }), {
    reason: 'amount_conflict',
  });
  assert.deepEqual(
    planSettledRepeat({ amountEqual: true, claim: 'different_own' }),
    { reason: 'effect_conflict' },
  );
  assert.deepEqual(
    planSettledRepeat({ amountEqual: undefined, claim: 'same' }),
    {
      reason: 'malformed_evidence',
    },
  );
});

test('equivalent decimal spellings have distinct digests but one value', () => {
  const evidence = (amountLexeme: string) => ({
    kind: 'final_charge' as const,
    evidence: {
      version: 1 as const,
      operationId: '22222222-2222-4222-8222-222222222222',
      physicalDispatchKey: 'p',
      logicalAttemptId: 'l',
      executionInvocationId: '55555555-5555-4555-8555-555555555555',
      routeId: 'r',
      issuer: 'i',
      billingNamespace: 'b',
      providerEffectId: 'e',
      amountLexeme,
      final: true,
      measurements: [],
      evidenceDigest: sha('a'),
    },
    actorId: 'actor',
    source: 'guard' as const,
    observedAt: '2030-01-01T00:00:00.000Z',
    requiresHold: false,
    holdLaneRevision: null,
  });
  assert.equal(
    observationDigest(evidence('0.5')),
    observationDigest(evidence('0.5')),
  );
  assert.notEqual(
    observationDigest(evidence('0.5')),
    observationDigest(evidence('0.50')),
  );
  const a = parseDecimal('0.5');
  const b = parseDecimal('0.50');
  assert.equal(a.coefficient, b.coefficient);
  assert.equal(a.exponent, b.exponent);
});

test('partial evidence keeps exposure: committed becomes uncertain, effect assigned once', () => {
  assert.deepEqual(
    planNonFinal({ state: 'dispatch_committed', claim: 'assign' }),
    {
      toUncertain: true,
      assignEffect: true,
      reasons: [],
    },
  );
  assert.deepEqual(planNonFinal({ state: 'uncertain', claim: 'same' }), {
    toUncertain: false,
    assignEffect: false,
    reasons: [],
  });
  assert.deepEqual(planNonFinal({ state: 'settled', claim: 'assign' }), {
    toUncertain: false,
    assignEffect: false,
    reasons: [],
  });
  assert.deepEqual(
    planNonFinal({ state: 'uncertain', claim: 'other_attempt' }).reasons,
    ['effect_conflict'],
  );
  assert.deepEqual(planNonFinal({ state: 'reserved', claim: 'none' }).reasons, [
    'state_mismatch',
  ]);
});

test('overrun: above the attempt bound or the operation cap, booked in full', () => {
  const base = {
    bookedMicrousd: 100n,
    reservedMicrousd: 100n,
    settledTotalMicrousd: 100n,
    capMicrousd: 100n,
  };
  assert.equal(isOverrun(base), false);
  assert.equal(isOverrun({ ...base, bookedMicrousd: 101n }), true);
  assert.equal(isOverrun({ ...base, settledTotalMicrousd: 101n }), true);
});

test('required metering is every known quoted unit reported as known', () => {
  const quoted = [
    { state: 'known', unit: 'tokens' },
    { state: 'unavailable', unit: 'seconds' },
  ];
  assert.deepEqual(
    missingMetering(quoted, [{ state: 'known', name: 'tokens', value: '9' }]),
    [],
  );
  assert.deepEqual(missingMetering(quoted, []), ['tokens']);
  assert.deepEqual(
    missingMetering(quoted, [{ state: 'unavailable', name: 'tokens' }]),
    ['tokens'],
  );
});

test('hold kinds and sanitized reason round trip', () => {
  assert.equal(holdKind('effect_conflict'), 'conflict');
  assert.equal(holdKind('overrun'), 'uncertain');
  const evidence = {
    version: 1,
    operationId: '22222222-2222-4222-8222-222222222222',
    physicalDispatchKey: 'p',
    logicalAttemptId: 'l',
    executionInvocationId: '55555555-5555-4555-8555-555555555555',
    routeId: 'r',
    issuer: 'i',
    billingNamespace: 'b',
    providerEffectId: null,
    amountLexeme: null,
    final: false,
    measurements: [{ state: 'known', name: 'hold_reason', value: 'overrun' }],
    evidenceDigest: sha('b'),
  };
  assert.equal(holdReasonOf(evidence), 'overrun');
  const unknown = {
    ...evidence,
    measurements: [
      { state: 'known', name: 'hold_reason', value: 'raw secret' },
    ],
  };
  assert.equal(holdReasonOf(unknown), undefined);
  assert.equal(holdReasonOf({ ...evidence, measurements: [] }), undefined);
});

const rule = (over: Partial<MoneyRule> = {}): MoneyRule => ({
  key: 'life',
  limitMicrousd: '1000',
  window: { kind: 'lifetime' },
  ...over,
});
const day = (): MoneyRule => ({
  key: 'day',
  limitMicrousd: '100',
  window: { kind: 'local_day', zone: 'Europe/Vilnius' },
});

test('policy digest is deterministic and binds rules, scope and revision', () => {
  const rules = [rule()];
  const digest = policyDigest('account', 'k', 1n, rules);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest, policyDigest('account', 'k', 1n, [rule()]));
  assert.notEqual(digest, policyDigest('account', 'k', 2n, rules));
  assert.notEqual(digest, policyDigest('story', 'k', 1n, rules));
  assert.notEqual(digest, policyDigest('account', 'x', 1n, rules));
  assert.notEqual(
    digest,
    policyDigest('account', 'k', 1n, [rule({ limitMicrousd: '1001' })]),
  );
});

test('policy publish keeps every key semantics, baseline caps, no silent reset', () => {
  assert.equal(checkPolicyPublish('story', undefined, []), undefined);
  assert.equal(
    checkPolicyPublish('platform', undefined, [rule(), day()]),
    undefined,
  );
  assert.equal(
    checkPolicyPublish('platform', undefined, [rule()]),
    'mandatory_rule_missing',
  );
  assert.equal(
    checkPolicyPublish('account', undefined, []),
    'mandatory_rule_missing',
  );
  const previous = [rule(), day()];
  // A cap may change; limit reduction is allowed (it blocks future admission only).
  assert.equal(
    checkPolicyPublish('platform', previous, [
      rule({ limitMicrousd: '1' }),
      day(),
    ]),
    undefined,
  );
  assert.equal(
    checkPolicyPublish('platform', previous, [rule()]),
    'rule_removed',
  );
  assert.equal(
    checkPolicyPublish('platform', previous, [
      rule({ selector: { routeId: 'x' } }),
      day(),
    ]),
    'selector_changed',
  );
  assert.equal(
    checkPolicyPublish('platform', previous, [
      rule({ window: { kind: 'rolling', durationSeconds: 60 } }),
      day(),
    ]),
    'window_changed',
  );
});

test('incident acknowledgement needs evidence of its own reason only', () => {
  const open = {
    settled: false,
    meteringVerified: false,
    custodyCompatible: true,
  };
  assert.equal(
    ackRefusal({ ...open, reason: 'not_final' }),
    'finality_unresolved',
  );
  assert.equal(
    ackRefusal({ ...open, reason: 'not_final', settled: true }),
    undefined,
  );
  assert.equal(
    ackRefusal({ ...open, reason: 'amount_conflict', settled: true }),
    'invoice_correction_unresolved',
  );
  assert.equal(
    ackRefusal({ ...open, reason: 'missing_metering', settled: true }),
    'metering_unverified',
  );
  assert.equal(
    ackRefusal({
      ...open,
      reason: 'missing_metering',
      settled: true,
      meteringVerified: true,
    }),
    undefined,
  );
  assert.equal(ackRefusal({ ...open, reason: 'overrun' }), 'overrun_unbooked');
  assert.equal(
    ackRefusal({ ...open, reason: 'overrun', settled: true }),
    undefined,
  );
  assert.equal(
    ackRefusal({
      ...open,
      reason: 'route_anomaly',
      settled: true,
      custodyCompatible: false,
    }),
    'custody_incompatible',
  );
  // Another incident's unresolved reason is not an input: an overrun ack does not
  // depend on metering or custody facts.
  assert.equal(
    ackRefusal({
      reason: 'overrun',
      settled: true,
      meteringVerified: false,
      custodyCompatible: false,
    }),
    undefined,
  );
});

test('resume only when every prerequisite is reconciled; acknowledgements alone are not enough', () => {
  const ready = {
    revision: 3n,
    unresolvedEffect: false,
    unacknowledgedHold: false,
    approvedRoutes: 1,
    platformPolicyComplete: true,
    headroomOk: true,
  };
  assert.equal(resumeRefusal(ready), undefined);
  assert.equal(
    resumeRefusal({ ...ready, unresolvedEffect: true }),
    'unresolved_effect',
  );
  assert.equal(
    resumeRefusal({ ...ready, unacknowledgedHold: true }),
    'unacknowledged_hold',
  );
  assert.equal(
    resumeRefusal({ ...ready, approvedRoutes: 0 }),
    'no_approved_route',
  );
  assert.equal(
    resumeRefusal({ ...ready, platformPolicyComplete: false }),
    'platform_policy_missing',
  );
  assert.equal(resumeRefusal({ ...ready, headroomOk: false }), 'rule_headroom');
  assert.equal(
    resumeRefusal({ ...ready, revision: 9223372036854775807n }),
    'revision_exhausted',
  );
});

/* ---------- released-hold recovery (USG-D01-02) ---------- */

const ackBase = {
  settled: false,
  meteringVerified: false,
  custodyCompatible: true,
};

test('state_mismatch is acknowledgeable on a released no-effect attempt only with compatible custody', () => {
  const reason = 'state_mismatch' as const;
  assert.equal(
    ackRefusal({ ...ackBase, reason, releasedNoEffect: true }),
    undefined,
  );
  assert.equal(
    ackRefusal({ ...ackBase, reason, releasedNoEffect: false }),
    'custody_incompatible',
  );
  assert.equal(ackRefusal({ ...ackBase, reason }), 'custody_incompatible');
  assert.equal(
    ackRefusal({
      ...ackBase,
      reason,
      releasedNoEffect: true,
      custodyCompatible: false,
    }),
    'custody_incompatible',
  );
  assert.equal(ackRefusal({ ...ackBase, reason, settled: true }), undefined);
  assert.equal(
    ackRefusal({
      ...ackBase,
      reason,
      settled: true,
      custodyCompatible: false,
    }),
    'custody_incompatible',
  );
});

test('releasedNoEffect changes no other reason', () => {
  const reasons = [
    'effect_conflict',
    'route_anomaly',
    'reported_conflict',
    'amount_conflict',
  ] as const;
  for (const reason of reasons) {
    for (const settled of [false, true]) {
      for (const custodyCompatible of [false, true]) {
        const facts = { ...ackBase, reason, settled, custodyCompatible };
        assert.equal(
          ackRefusal({ ...facts, releasedNoEffect: true }),
          ackRefusal(facts),
          `${reason} settled=${settled} custody=${custodyCompatible}`,
        );
      }
    }
  }
  assert.equal(
    ackRefusal({
      ...ackBase,
      reason: 'reported_conflict',
      releasedNoEffect: true,
    }),
    'custody_incompatible',
  );
  assert.equal(
    ackRefusal({
      ...ackBase,
      reason: 'amount_conflict',
      releasedNoEffect: true,
    }),
    'invoice_correction_unresolved',
  );
});

const rowEvidence = (over: Record<string, unknown> = {}) => ({
  version: 1,
  operationId: '22222222-2222-4222-8222-222222222222',
  physicalDispatchKey: 'p',
  logicalAttemptId: 'l',
  executionInvocationId: '55555555-5555-4555-8555-555555555555',
  routeId: 'r',
  issuer: 'i',
  billingNamespace: 'b',
  providerEffectId: null,
  amountLexeme: null,
  final: false,
  measurements: [],
  evidenceDigest: sha('a'),
  ...over,
});
const obs = (
  id: string,
  kind: string,
  over: Partial<StoredObservationFacts> & { ev?: Record<string, unknown> } = {},
): StoredObservationFacts => ({
  id,
  kind,
  requiresHold: false,
  evidence: rowEvidence(over.ev),
  ...(over.requiresHold === undefined
    ? {}
    : { requiresHold: over.requiresHold }),
  ...(over.evidence === undefined ? {} : { evidence: over.evidence }),
});
const release = obs('rel', 'release_reserved');
const decide = (
  siblings: StoredObservationFacts[],
  over: {
    attemptState?: string;
    release?: StoredObservationFacts | undefined;
  } = {},
) =>
  releasedNoEffectDecision({
    attemptState: over.attemptState ?? 'released',
    release: 'release' in over ? over.release : release,
    siblings,
  });

test('released no-effect decision accepts clean siblings, including strays of other state_mismatch incidents', () => {
  assert.equal(decide([]), true);
  for (const kind of [
    'partial',
    'uncertain',
    'known_noncharge',
    'verified_pre_send_abort',
  ]) {
    assert.equal(decide([obs('s1', kind)]), true, kind);
  }
  assert.equal(
    decide([
      obs('s1', 'partial', { ev: { evidenceDigest: sha('b') } }),
      obs('s2', 'known_noncharge', { ev: { evidenceDigest: sha('c') } }),
      obs('s3', 'uncertain', { ev: { evidenceDigest: sha('d') } }),
    ]),
    true,
  );
});

test('released no-effect decision refuses contradictory siblings', () => {
  const refused: [string, StoredObservationFacts][] = [
    ['amount', obs('s', 'partial', { ev: { amountLexeme: '1.00' } })],
    ['effect id', obs('s', 'uncertain', { ev: { providerEffectId: 'e1' } })],
    ['final_charge', obs('s', 'final_charge')],
    [
      'final_charge with amount',
      obs('s', 'final_charge', { ev: { amountLexeme: '1', final: true } }),
    ],
    ['conflict', obs('s', 'conflict')],
    ['unparsable', obs('s', 'partial', { evidence: { version: 2 } })],
    ['null evidence', obs('s', 'partial', { evidence: null })],
    ['extra key', obs('s', 'partial', { ev: { extra: 1 } })],
  ];
  for (const [name, row] of refused) {
    assert.equal(decide([row]), false, name);
    assert.equal(decide([obs('ok', 'partial'), row]), false, `mixed ${name}`);
  }
});

test('released no-effect decision fails closed at the scan limit', () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => obs(`s${i}`, 'partial'));
  assert.equal(decide(rows(SIBLING_SCAN_LIMIT - 1)), true);
  assert.equal(decide(rows(SIBLING_SCAN_LIMIT)), false);
  assert.equal(decide(rows(SIBLING_SCAN_LIMIT + 1)), false);
});

test('released no-effect decision requires a clean stored release row on a released attempt', () => {
  assert.equal(decide([], { release: undefined }), false);
  assert.equal(decide([], { release: obs('rel', 'partial') }), false);
  assert.equal(
    decide([], {
      release: obs('rel', 'release_reserved', { requiresHold: true }),
    }),
    false,
  );
  assert.equal(
    decide([], {
      release: obs('rel', 'release_reserved', { ev: { amountLexeme: '1' } }),
    }),
    false,
  );
  assert.equal(
    decide([], {
      release: obs('rel', 'release_reserved', {
        ev: { providerEffectId: 'e' },
      }),
    }),
    false,
  );
  assert.equal(
    decide([], {
      release: obs('rel', 'release_reserved', { evidence: {} }),
    }),
    false,
  );
  for (const attemptState of [
    'reserved',
    'settled',
    'dispatch_committed',
    'hold',
  ]) {
    assert.equal(decide([], { attemptState }), false, attemptState);
  }
});
