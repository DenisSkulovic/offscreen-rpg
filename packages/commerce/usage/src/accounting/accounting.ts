import type {
  MetricVectorV1,
  UsageMetricNameV1,
} from '@offscreen/usage-policy/budget-policy';
import type { MetricVectorV1 as ContractMetricVectorV1 } from '../contracts.js';
import {
  canonicalUnsignedDecimal,
  checkedAddBigint,
  checkedSubBigint,
  EncodingError,
  parseCanonicalUnsignedDecimal,
  PG_BIGINT_MAX,
} from '../encoding.js';

export const USAGE_METRIC_NAMES = [
  'requests',
  'input_tokens',
  'generated_tokens',
  'microusd',
  'background_jobs',
] as const satisfies readonly UsageMetricNameV1[];

export type UsageMetricField = (typeof USAGE_METRIC_NAMES)[number];

export type MetricVectorBigint = Readonly<Record<UsageMetricField, bigint>>;

export class AccountingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountingError';
  }
}

function fail(message: string): never {
  throw new AccountingError(message);
}

function assertNonNegative(value: bigint, field: string): void {
  if (value < 0n) {
    fail(`negative ${field}`);
  }
}

function maxBigint(left: bigint, right: bigint): bigint {
  return left >= right ? left : right;
}

export function zeroMetricVectorBigint(): MetricVectorBigint {
  return {
    requests: 0n,
    input_tokens: 0n,
    generated_tokens: 0n,
    microusd: 0n,
    background_jobs: 0n,
  };
}

export function metricVectorBigintFromV1(
  vector: MetricVectorV1 | ContractMetricVectorV1,
): MetricVectorBigint {
  const output = {} as Record<UsageMetricField, bigint>;
  for (const metric of USAGE_METRIC_NAMES) {
    output[metric] = parseCanonicalUnsignedDecimal(vector[metric]);
  }
  return output;
}

export function metricVectorV1FromBigint(vector: MetricVectorBigint): MetricVectorV1 {
  const output = {} as Record<UsageMetricField, string>;
  for (const metric of USAGE_METRIC_NAMES) {
    output[metric] = canonicalUnsignedDecimal(vector[metric]);
  }
  return output;
}

export function mapMetricVector(
  vector: MetricVectorBigint,
  map: (metric: UsageMetricField, value: bigint) => bigint,
): MetricVectorBigint {
  const output = {} as Record<UsageMetricField, bigint>;
  for (const metric of USAGE_METRIC_NAMES) {
    output[metric] = map(metric, vector[metric]);
  }
  return output;
}

export function addMetricVectors(
  left: MetricVectorBigint,
  right: MetricVectorBigint,
): MetricVectorBigint {
  return mapMetricVector(left, (metric, value) =>
    checkedAddBigint(value, right[metric], metric),
  );
}

export function subMetricVectors(
  left: MetricVectorBigint,
  right: MetricVectorBigint,
): MetricVectorBigint {
  return mapMetricVector(left, (metric, value) =>
    checkedSubBigint(value, right[metric], metric),
  );
}

export function assertNonNegativeMetricVector(
  vector: MetricVectorBigint,
  label: string,
): void {
  for (const metric of USAGE_METRIC_NAMES) {
    assertNonNegative(vector[metric], `${label}.${metric}`);
  }
}

export function metricVectorFitsUnallocated(
  unallocated: MetricVectorBigint,
  need: MetricVectorBigint,
): boolean {
  for (const metric of USAGE_METRIC_NAMES) {
    if (unallocated[metric] < need[metric]) {
      return false;
    }
  }
  return true;
}

export function assertReservationHeadroom(
  unallocated: MetricVectorBigint,
  reservation: MetricVectorBigint,
  additional: MetricVectorBigint = zeroMetricVectorBigint(),
): void {
  const required = addMetricVectors(reservation, additional);
  if (!metricVectorFitsUnallocated(unallocated, required)) {
    fail('insufficient headroom');
  }
}

/** Operation envelope partition: envelope = actual + unallocated + pending (E = A + U + P) per metric. */
export type EnvelopePartition = Readonly<{
  envelope: MetricVectorBigint;
  actual: MetricVectorBigint;
  unallocated: MetricVectorBigint;
  pending: MetricVectorBigint;
}>;

export type OperationAccountingState = Readonly<{
  partition: EnvelopePartition;
  dispatchedRounds: number;
}>;

/** Per-budget window scalar: same E = A + U + P identity as the operation envelope, tracked independently. */
export type WindowProjectionQuantity = Readonly<{
  envelopeQuantity: bigint;
  actualQuantity: bigint;
  unallocatedQuantity: bigint;
  pendingQuantity: bigint;
  releasedQuantity: bigint;
}>;

export type AccountCounterDelta = Readonly<{
  reservedMicrousdDelta: bigint;
  settledMicrousdDelta: bigint;
}>;

export type SettlementOutcome = Readonly<{
  next: OperationAccountingState;
  consumption: MetricVectorBigint;
  overrun: MetricVectorBigint;
  account: AccountCounterDelta;
}>;

export type CloseReleaseOutcome = Readonly<{
  released: MetricVectorBigint;
  partition: EnvelopePartition;
}>;

export function assertEnvelopeBounds(partition: EnvelopePartition): void {
  assertNonNegativeMetricVector(partition.envelope, 'envelope');
  assertNonNegativeMetricVector(partition.actual, 'actual');
  assertNonNegativeMetricVector(partition.unallocated, 'unallocated');
  assertNonNegativeMetricVector(partition.pending, 'pending');
}

export function openEnvelopeIdentityHolds(partition: EnvelopePartition): boolean {
  const sum = addMetricVectors(
    addMetricVectors(partition.actual, partition.unallocated),
    partition.pending,
  );
  for (const metric of USAGE_METRIC_NAMES) {
    if (sum[metric] !== partition.envelope[metric]) {
      return false;
    }
  }
  return true;
}

export function assertEnvelopePartition(partition: EnvelopePartition): void {
  assertEnvelopeBounds(partition);
  if (!openEnvelopeIdentityHolds(partition)) {
    fail('envelope identity violated');
  }
}

export function openOperationEnvelope(
  envelope: MetricVectorV1 | ContractMetricVectorV1,
): OperationAccountingState {
  const envelopeBigint = metricVectorBigintFromV1(envelope);
  assertNonNegativeMetricVector(envelopeBigint, 'open.envelope');
  const partition: EnvelopePartition = {
    envelope: envelopeBigint,
    actual: zeroMetricVectorBigint(),
    unallocated: envelopeBigint,
    pending: zeroMetricVectorBigint(),
  };
  assertEnvelopePartition(partition);
  return { partition, dispatchedRounds: 0 };
}

export function sumUnallocatedPending(
  partition: EnvelopePartition,
): MetricVectorBigint {
  return addMetricVectors(partition.unallocated, partition.pending);
}

/** Child attempt reserve moves envelope quantity from unallocated to pending only; storyteller funding counters are unchanged. */
export function accountReservedDeltaForChildReserve(): MetricVectorBigint {
  return zeroMetricVectorBigint();
}

/** Phase: child reservation — peel a per-attempt vector off unallocated into pending while E stays fixed. */
export function reserveChildFromUnallocated(
  state: OperationAccountingState,
  reservation: MetricVectorBigint,
): OperationAccountingState {
  assertEnvelopePartition(state.partition);
  assertNonNegativeMetricVector(reservation, 'reservation');
  if (!metricVectorFitsUnallocated(state.partition.unallocated, reservation)) {
    fail('insufficient unallocated for child reservation');
  }
  const partition: EnvelopePartition = {
    envelope: state.partition.envelope,
    actual: state.partition.actual,
    unallocated: subMetricVectors(state.partition.unallocated, reservation),
    pending: addMetricVectors(state.partition.pending, reservation),
  };
  assertEnvelopePartition(partition);
  assertNonNegativeMetricVector(partition.unallocated, 'post-reserve.unallocated');
  assertNonNegativeMetricVector(partition.pending, 'post-reserve.pending');
  return { partition, dispatchedRounds: state.dispatchedRounds };
}

export function releaseChildPendingToUnallocated(
  state: OperationAccountingState,
  reservation: MetricVectorBigint,
): OperationAccountingState {
  assertEnvelopePartition(state.partition);
  assertNonNegativeMetricVector(reservation, 'release.reservation');
  if (!metricVectorFitsUnallocated(state.partition.pending, reservation)) {
    fail('insufficient pending to release');
  }
  const partition: EnvelopePartition = {
    envelope: state.partition.envelope,
    actual: state.partition.actual,
    unallocated: addMetricVectors(state.partition.unallocated, reservation),
    pending: subMetricVectors(state.partition.pending, reservation),
  };
  assertEnvelopePartition(partition);
  return { partition, dispatchedRounds: state.dispatchedRounds };
}

/** Phase: committed dispatch — consume one pending request into actual and advance dispatchedRounds. */
export function applyCommittedDispatch(
  state: OperationAccountingState,
): OperationAccountingState {
  assertEnvelopePartition(state.partition);
  if (state.partition.pending.requests < 1n) {
    fail('dispatch requires pending request reservation');
  }
  const partition: EnvelopePartition = {
    envelope: state.partition.envelope,
    actual: mapMetricVector(state.partition.actual, (metric, value) =>
      metric === 'requests'
        ? checkedAddBigint(value, 1n, 'actual.requests')
        : value,
    ),
    unallocated: state.partition.unallocated,
    pending: mapMetricVector(state.partition.pending, (metric, value) =>
      metric === 'requests'
        ? checkedSubBigint(value, 1n, 'pending.requests')
        : value,
    ),
  };
  assertEnvelopePartition(partition);
  if (partition.actual.requests !== BigInt(state.dispatchedRounds + 1)) {
    fail('request dispatch must align with dispatched rounds');
  }
  return {
    partition,
    dispatchedRounds: state.dispatchedRounds + 1,
  };
}

function settleScalarQuantity(
  envelope: bigint,
  actual: bigint,
  unallocated: bigint,
  pending: bigint,
  consumed: bigint,
  preserveRequestActual: boolean,
): { actual: bigint; unallocated: bigint; pending: bigint; overrun: bigint } {
  assertNonNegative(envelope, 'envelope');
  assertNonNegative(actual, 'actual');
  assertNonNegative(unallocated, 'unallocated');
  assertNonNegative(pending, 'pending');
  assertNonNegative(consumed, 'consumed');
  const combined = checkedAddBigint(unallocated, pending, 'unallocated+pending');
  const remainder = checkedSubBigint(combined, consumed, 'settle.remainder');
  const nextUnallocated = maxBigint(0n, remainder);
  const overrun = maxBigint(0n, checkedSubBigint(consumed, pending, 'overrun.base')); // over pending caps record liability, not envelope
  const nextActual = preserveRequestActual
    ? actual
    : checkedAddBigint(actual, consumed, 'settle.actual');
  return {
    actual: nextActual,
    unallocated: nextUnallocated,
    pending: 0n,
    overrun,
  };
}

/** Phase: known settlement — apply provider consumption across metrics; release reserved microusd up to consumption. */
export function settleKnownConsumption(
  state: OperationAccountingState,
  consumption: MetricVectorBigint,
): SettlementOutcome {
  assertEnvelopePartition(state.partition);
  assertNonNegativeMetricVector(consumption, 'consumption');
  const oldReservedMoney = checkedAddBigint(
    state.partition.unallocated.microusd,
    state.partition.pending.microusd,
    'oldReservedMoney',
  );
  const actual = {} as Record<UsageMetricField, bigint>;
  const unallocated = {} as Record<UsageMetricField, bigint>;
  const pending = {} as Record<UsageMetricField, bigint>;
  const overrun = {} as Record<UsageMetricField, bigint>;
  for (const metric of USAGE_METRIC_NAMES) {
    const settled = settleScalarQuantity(
      state.partition.envelope[metric],
      state.partition.actual[metric],
      state.partition.unallocated[metric],
      state.partition.pending[metric],
      consumption[metric],
      metric === 'requests',
    );
    actual[metric] = settled.actual;
    unallocated[metric] = settled.unallocated;
    pending[metric] = settled.pending;
    overrun[metric] = settled.overrun;
  }
  const partition: EnvelopePartition = {
    envelope: state.partition.envelope,
    actual,
    unallocated,
    pending,
  };
  assertEnvelopeBounds(partition);
  const reservedRelease = minBigint(consumption.microusd, oldReservedMoney);
  return {
    next: { partition, dispatchedRounds: state.dispatchedRounds },
    consumption,
    overrun,
    account: {
      reservedMicrousdDelta: checkedSubBigint(0n, reservedRelease, 'reserved.delta'),
      settledMicrousdDelta: consumption.microusd,
    },
  };
}

export type KnownSettlementPrecompute =
  | { kind: 'ok'; settlement: SettlementOutcome }
  | { kind: 'cumulative-overflow' }
  | { kind: 'invalid-state' };

export function precomputeKnownSettlement(
  state: OperationAccountingState,
  consumption: MetricVectorBigint,
): KnownSettlementPrecompute {
  try {
    return { kind: 'ok', settlement: settleKnownConsumption(state, consumption) };
  } catch (error) {
    if (!(error instanceof AccountingError) && !(error instanceof EncodingError)) {
      throw error;
    }
    try {
      assertNonNegativeMetricVector(consumption, 'consumption');
    } catch {
      return { kind: 'invalid-state' };
    }
    for (const metric of USAGE_METRIC_NAMES) {
      if (metric === 'requests') {
        continue;
      }
      const actual = state.partition.actual[metric];
      const consumed = consumption[metric];
      const sum = actual + consumed;
      if (sum < actual || sum > PG_BIGINT_MAX) {
        return { kind: 'cumulative-overflow' };
      }
    }
    return { kind: 'invalid-state' };
  }
}

function minBigint(left: bigint, right: bigint): bigint {
  return left <= right ? left : right;
}

/** Phase: closure — zero remaining unallocated and pending; surfaced as releasable return to funding. */
export function computeCloseRelease(
  partition: EnvelopePartition,
): CloseReleaseOutcome {
  assertEnvelopePartition(partition);
  const releasable = sumUnallocatedPending(partition);
  const closed: EnvelopePartition = {
    envelope: partition.envelope,
    actual: partition.actual,
    unallocated: zeroMetricVectorBigint(),
    pending: zeroMetricVectorBigint(),
  };
  assertEnvelopeBounds(closed);
  return { released: releasable, partition: closed };
}

export function initializeWindowProjection(
  envelopeQuantity: bigint,
): WindowProjectionQuantity {
  assertNonNegative(envelopeQuantity, 'window.envelope');
  return {
    envelopeQuantity,
    actualQuantity: 0n,
    unallocatedQuantity: envelopeQuantity,
    pendingQuantity: 0n,
    releasedQuantity: 0n,
  };
}

export function assertWindowBounds(window: WindowProjectionQuantity): void {
  assertNonNegative(window.envelopeQuantity, 'window.envelope');
  assertNonNegative(window.actualQuantity, 'window.actual');
  assertNonNegative(window.unallocatedQuantity, 'window.unallocated');
  assertNonNegative(window.pendingQuantity, 'window.pending');
  assertNonNegative(window.releasedQuantity, 'window.released');
}

export function windowEnvelopeIdentityHolds(
  window: WindowProjectionQuantity,
): boolean {
  const sum = checkedAddBigint(
    checkedAddBigint(window.actualQuantity, window.unallocatedQuantity, 'w.actual'),
    window.pendingQuantity,
    'w.pending',
  );
  return sum === window.envelopeQuantity;
}

export function assertWindowEnvelopeIdentity(
  window: WindowProjectionQuantity,
): void {
  assertWindowBounds(window);
  if (!windowEnvelopeIdentityHolds(window)) {
    fail('window envelope identity violated');
  }
}

export function reserveWindowFromUnallocated(
  window: WindowProjectionQuantity,
  quantity: bigint,
): WindowProjectionQuantity {
  assertWindowEnvelopeIdentity(window);
  assertNonNegative(quantity, 'window.reserve');
  if (window.unallocatedQuantity < quantity) {
    fail('insufficient window unallocated');
  }
  const next: WindowProjectionQuantity = {
    envelopeQuantity: window.envelopeQuantity,
    actualQuantity: window.actualQuantity,
    unallocatedQuantity: checkedSubBigint(
      window.unallocatedQuantity,
      quantity,
      'window.unallocated',
    ),
    pendingQuantity: checkedAddBigint(
      window.pendingQuantity,
      quantity,
      'window.pending',
    ),
    releasedQuantity: window.releasedQuantity,
  };
  assertWindowEnvelopeIdentity(next);
  return next;
}

export function releaseWindowPendingToUnallocated(
  window: WindowProjectionQuantity,
  quantity: bigint,
): WindowProjectionQuantity {
  assertWindowEnvelopeIdentity(window);
  assertNonNegative(quantity, 'window.release');
  if (window.pendingQuantity < quantity) {
    fail('insufficient window pending');
  }
  const next: WindowProjectionQuantity = {
    envelopeQuantity: window.envelopeQuantity,
    actualQuantity: window.actualQuantity,
    unallocatedQuantity: checkedAddBigint(
      window.unallocatedQuantity,
      quantity,
      'window.unallocated',
    ),
    pendingQuantity: checkedSubBigint(
      window.pendingQuantity,
      quantity,
      'window.pending',
    ),
    releasedQuantity: window.releasedQuantity,
  };
  assertWindowEnvelopeIdentity(next);
  return next;
}

export function settleWindowProjection(
  window: WindowProjectionQuantity,
  consumed: bigint,
  preserveRequestActual = false,
): Readonly<{
  next: WindowProjectionQuantity;
  overrun: bigint;
}> {
  assertWindowEnvelopeIdentity(window);
  assertNonNegative(consumed, 'window.consumed');
  const settled = settleScalarQuantity(
    window.envelopeQuantity,
    window.actualQuantity,
    window.unallocatedQuantity,
    window.pendingQuantity,
    consumed,
    preserveRequestActual,
  );
  const next: WindowProjectionQuantity = {
    envelopeQuantity: window.envelopeQuantity,
    actualQuantity: settled.actual,
    unallocatedQuantity: settled.unallocated,
    pendingQuantity: settled.pending,
    releasedQuantity: window.releasedQuantity,
  };
  assertWindowBounds(next);
  return { next, overrun: settled.overrun };
}

export function closeWindowProjection(
  window: WindowProjectionQuantity,
): WindowProjectionQuantity {
  assertWindowEnvelopeIdentity(window);
  const released = checkedAddBigint(
    window.unallocatedQuantity,
    window.pendingQuantity,
    'window.release',
  );
  const next: WindowProjectionQuantity = {
    envelopeQuantity: window.envelopeQuantity,
    actualQuantity: window.actualQuantity,
    unallocatedQuantity: 0n,
    pendingQuantity: 0n,
    releasedQuantity: checkedAddBigint(
      window.releasedQuantity,
      released,
      'window.releasedQuantity',
    ),
  };
  assertWindowBounds(next);
  return next;
}
