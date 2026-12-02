import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AccountingError,
  accountReservedDeltaForChildReserve,
  addMetricVectors,
  applyCommittedDispatch,
  assertReservationHeadroom,
  closeWindowProjection,
  initializeWindowProjection,
  metricVectorBigintFromV1,
  openEnvelopeIdentityHolds,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  reserveWindowFromUnallocated,
  settleKnownConsumption,
  settleWindowProjection,
  windowEnvelopeIdentityHolds,
  zeroMetricVectorBigint,
} from '../../../src/accounting/accounting.js';
import {
  MAX_SAFE_JS_INTEGER,
  parseCanonicalUnsignedDecimal,
} from '../../../src/encoding.js';

const ENVELOPE_MICROUSD = '10000';

function microusdOnly(amount: string) {
  return {
    requests: '0',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: amount,
    background_jobs: '0',
  };
}

function microusdVector(amount: bigint) {
  const base = zeroMetricVectorBigint();
  return { ...base, microusd: amount };
}

function requestEnvelope(requests: string) {
  return {
    requests,
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '0',
    background_jobs: '0',
  };
}

test('two child reserves and settlements end at actual 5500 and unallocated 4500', () => {
  let state = openOperationEnvelope(microusdOnly(ENVELOPE_MICROUSD));
  const child1 = microusdVector(3_000n);
  state = reserveChildFromUnallocated(state, child1);
  let outcome = settleKnownConsumption(state, child1);
  state = outcome.next;

  const child2 = microusdVector(2_500n);
  state = reserveChildFromUnallocated(state, child2);
  outcome = settleKnownConsumption(state, child2);
  state = outcome.next;

  const { partition } = state;
  assert.equal(partition.actual.microusd, 5_500n);
  assert.equal(partition.unallocated.microusd, 4_500n);
  assert.equal(partition.pending.microusd, 0n);
  assert.equal(partition.envelope.microusd, 10_000n);
  assert.ok(openEnvelopeIdentityHolds(partition));
});

test('overlapping money, token, and request window projections stay independent', () => {
  const quantity = 10_000n;
  let money = reserveWindowFromUnallocated(
    {
      envelopeQuantity: quantity,
      actualQuantity: 0n,
      unallocatedQuantity: quantity,
      pendingQuantity: 0n,
      releasedQuantity: 0n,
    },
    3_000n,
  );
  let tokens = reserveWindowFromUnallocated(
    {
      envelopeQuantity: quantity,
      actualQuantity: 0n,
      unallocatedQuantity: quantity,
      pendingQuantity: 0n,
      releasedQuantity: 0n,
    },
    4_000n,
  );
  let requests = reserveWindowFromUnallocated(
    {
      envelopeQuantity: quantity,
      actualQuantity: 0n,
      unallocatedQuantity: quantity,
      pendingQuantity: 0n,
      releasedQuantity: 0n,
    },
    1n,
  );

  assert.equal(money.unallocatedQuantity, 7_000n);
  assert.equal(money.pendingQuantity, 3_000n);
  assert.equal(tokens.unallocatedQuantity, 6_000n);
  assert.equal(tokens.pendingQuantity, 4_000n);
  assert.equal(requests.unallocatedQuantity, 9_999n);
  assert.equal(requests.pendingQuantity, 1n);

  const moneySettle = settleWindowProjection(money, 3_000n);
  money = moneySettle.next;
  const tokenSettle = settleWindowProjection(tokens, 2_500n);
  tokens = tokenSettle.next;

  assert.equal(money.unallocatedQuantity, 7_000n);
  assert.equal(tokens.unallocatedQuantity, 7_500n);

  money = closeWindowProjection(money);
  tokens = closeWindowProjection(tokens);
  assert.equal(money.releasedQuantity, 7_000n);
  assert.equal(tokens.releasedQuantity, 7_500n);
});

test('rejected headroom leaves partition unchanged', () => {
  const state = openOperationEnvelope(microusdOnly(ENVELOPE_MICROUSD));
  const before = state.partition;
  const need = microusdVector(12_000n);
  assert.throws(
    () => assertReservationHeadroom(before.unallocated, need),
    (error: unknown) => {
      assert.ok(error instanceof AccountingError);
      assert.match((error as AccountingError).message, /insufficient headroom/);
      return true;
    },
  );
  const after = openOperationEnvelope(microusdOnly(ENVELOPE_MICROUSD));
  assert.deepEqual(after.partition, before);
  assert.throws(
    () => reserveChildFromUnallocated(state, need),
    (error: unknown) => {
      assert.ok(error instanceof AccountingError);
      return true;
    },
  );
  assert.deepEqual(state.partition, before);
});

test('values above 2^53 compare exactly as bigint', () => {
  const above = String(MAX_SAFE_JS_INTEGER + 1);
  const parsed = parseCanonicalUnsignedDecimal(above);
  assert.equal(parsed, 9_007_199_254_740_992n);
  assert.equal(parsed > BigInt(MAX_SAFE_JS_INTEGER), true);
  const envelope = openOperationEnvelope(microusdOnly(above));
  assert.equal(envelope.partition.envelope.microusd, parsed);
});

test('known overrun is reported and is not clipped from consumption', () => {
  let state = openOperationEnvelope(microusdOnly('1000'));
  const reserve = microusdVector(400n);
  state = reserveChildFromUnallocated(state, reserve);
  const consumption = microusdVector(900n);
  const outcome = settleKnownConsumption(state, consumption);
  assert.equal(outcome.overrun.microusd, 500n);
  assert.equal(outcome.consumption.microusd, 900n);
  assert.equal(outcome.next.partition.actual.microusd, 900n);
});

test('second child reserve does not replenish or double-charge the envelope', () => {
  let state = openOperationEnvelope(microusdOnly(ENVELOPE_MICROUSD));
  const envelopeBefore = state.partition.envelope;
  const first = microusdVector(1_000n);
  const second = microusdVector(1_000n);
  state = reserveChildFromUnallocated(state, first);
  state = reserveChildFromUnallocated(state, second);
  assert.deepEqual(state.partition.envelope, envelopeBefore);
  assert.ok(openEnvelopeIdentityHolds(state.partition));
  assert.equal(
    addMetricVectors(
      addMetricVectors(state.partition.actual, state.partition.unallocated),
      state.partition.pending,
    ).microusd,
    envelopeBefore.microusd,
  );
});

test('child reserve does not add account money and dispatch counts a request once', () => {
  assert.deepEqual(
    accountReservedDeltaForChildReserve(),
    zeroMetricVectorBigint(),
  );

  const routePerAttempt = metricVectorBigintFromV1(requestEnvelope('1'));
  let state = openOperationEnvelope(requestEnvelope('2'));
  state = reserveChildFromUnallocated(state, routePerAttempt);
  state = applyCommittedDispatch(state);
  assert.equal(state.partition.actual.requests, 1n);
  assert.equal(state.partition.pending.requests, 0n);
  assert.equal(state.dispatchedRounds, 1);
  assert.throws(() => applyCommittedDispatch(state));
});

test('request window settleWindowProjection(1n) consumes one pending request', () => {
  const unallocatedBefore = 9n;
  let window = initializeWindowProjection(10n);
  window = reserveWindowFromUnallocated(window, 1n);
  assert.equal(window.envelopeQuantity, 10n);
  assert.equal(window.actualQuantity, 0n);
  assert.equal(window.pendingQuantity, 1n);
  assert.equal(window.unallocatedQuantity, unallocatedBefore);

  const outcome = settleWindowProjection(window, 1n);
  assert.equal(outcome.next.actualQuantity, 1n);
  assert.equal(outcome.next.pendingQuantity, 0n);
  assert.equal(outcome.next.unallocatedQuantity, unallocatedBefore);
  assert.ok(windowEnvelopeIdentityHolds(outcome.next));
});
