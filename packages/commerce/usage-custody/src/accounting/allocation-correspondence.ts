import type {
  UsageAllocationPlanEntryV1,
  UsageAllocationPlanV1,
  UsageMetricNameV1,
} from '@offscreen/usage-policy/budget-policy';
import type { CustodyCode, Result } from '../contracts.js';
import { parseCanonicalUnsignedDecimal } from '../encoding.js';

export type CorrespondenceAllocationRow = Readonly<{
  attemptId: string;
  operationId: string;
  scope: UsageAllocationPlanEntryV1['scope'];
  scopeKey: string;
  budgetId: string;
  definitionRevision: number;
  metric: UsageAllocationPlanEntryV1['metric'];
  metricVersion: number;
  unit: UsageAllocationPlanEntryV1['unit'];
  reservedQuantity: bigint;
  state: 'reserved' | 'dispatched' | 'uncertain' | 'settled' | 'unsent';
  dispatchAt: Date | null;
}>;

export type CorrespondenceWindowRow = Readonly<{
  operationId: string;
  scope: UsageAllocationPlanEntryV1['scope'];
  scopeKey: string;
  budgetId: string;
  definitionRevision: number;
  metric: UsageAllocationPlanEntryV1['metric'];
  metricVersion: number;
  unit: UsageAllocationPlanEntryV1['unit'];
  envelopeQuantity: bigint;
  pendingQuantity: bigint;
}>;

export type CorrespondenceMode = 'dispatch' | 'settlement';

export type CorrespondenceAttemptReservation = Readonly<{
  requests: bigint;
  input_tokens: bigint;
  generated_tokens: bigint;
  background_jobs: bigint;
  microusd: bigint;
}>;

export type CorrespondenceOperationPending = Readonly<{
  requests: bigint;
  input_tokens: bigint;
  generated_tokens: bigint;
  background_jobs: bigint;
  microusd: bigint;
}>;

export function allocationPlanKey(
  scope: string,
  scopeKey: string,
  budgetId: string,
): string {
  return `${scope}\u0000${scopeKey}\u0000${budgetId}`;
}

export function correspondenceAttemptReservation(
  attempt: Readonly<{
    reservationRequests: bigint;
    reservationInputTokens: bigint;
    reservationGeneratedTokens: bigint;
    reservationBackgroundJobs: bigint;
    reservationMicrousd: bigint;
  }>,
): CorrespondenceAttemptReservation {
  return {
    requests: attempt.reservationRequests,
    input_tokens: attempt.reservationInputTokens,
    generated_tokens: attempt.reservationGeneratedTokens,
    background_jobs: attempt.reservationBackgroundJobs,
    microusd: attempt.reservationMicrousd,
  };
}

export function correspondenceOperationPending(
  operation: Readonly<{
    pendingRequests: bigint;
    pendingInputTokens: bigint;
    pendingGeneratedTokens: bigint;
    pendingBackgroundJobs: bigint;
    pendingMicrousd: bigint;
  }>,
): CorrespondenceOperationPending {
  return {
    requests: operation.pendingRequests,
    input_tokens: operation.pendingInputTokens,
    generated_tokens: operation.pendingGeneratedTokens,
    background_jobs: operation.pendingBackgroundJobs,
    microusd: operation.pendingMicrousd,
  };
}

function refused(): Result<void> {
  return { kind: 'refused', code: 'invalid-state' as CustodyCode };
}

function matchesPlanEntry(
  entry: UsageAllocationPlanEntryV1,
  row: Readonly<{
    scope: UsageAllocationPlanEntryV1['scope'];
    scopeKey: string;
    budgetId: string;
    metric: UsageAllocationPlanEntryV1['metric'];
    metricVersion: number;
    unit: UsageAllocationPlanEntryV1['unit'];
    definitionRevision: number;
  }>,
): boolean {
  return (
    row.scope === entry.scope &&
    row.scopeKey === entry.scopeKey &&
    row.budgetId === entry.budgetId &&
    row.metric === entry.metric &&
    row.metricVersion === entry.metricVersion &&
    row.unit === entry.unit &&
    row.definitionRevision === entry.definitionRevision
  );
}

function attemptHoldForMetric(
  reservation: CorrespondenceAttemptReservation,
  metric: UsageMetricNameV1,
): bigint {
  switch (metric) {
    case 'requests':
      return reservation.requests;
    case 'input_tokens':
      return reservation.input_tokens;
    case 'generated_tokens':
      return reservation.generated_tokens;
    case 'microusd':
      return reservation.microusd;
    case 'background_jobs':
      return reservation.background_jobs;
    default:
      throw new Error('metric_bounds');
  }
}

function operationPendingMatches(
  mode: CorrespondenceMode,
  reservation: CorrespondenceAttemptReservation,
  pending: CorrespondenceOperationPending,
): boolean {
  if (mode === 'dispatch') {
    return (
      pending.requests === reservation.requests &&
      pending.input_tokens === reservation.input_tokens &&
      pending.generated_tokens === reservation.generated_tokens &&
      pending.background_jobs === reservation.background_jobs &&
      pending.microusd === reservation.microusd
    );
  }
  return (
    pending.requests === 0n &&
    pending.input_tokens === reservation.input_tokens &&
    pending.generated_tokens === reservation.generated_tokens &&
    pending.background_jobs === reservation.background_jobs &&
    pending.microusd === reservation.microusd
  );
}

export function validateAllocationCorrespondence(input: {
  mode: CorrespondenceMode;
  plan: UsageAllocationPlanV1;
  operationId: string;
  attemptId: string;
  attemptDispatchAt: Date | null;
  attemptReservation: CorrespondenceAttemptReservation;
  operationPending: CorrespondenceOperationPending;
  windows: readonly CorrespondenceWindowRow[];
  allocations: readonly CorrespondenceAllocationRow[];
}): Result<void> {
  const {
    plan,
    operationId,
    attemptId,
    attemptDispatchAt,
    attemptReservation,
    operationPending,
    windows,
    allocations,
  } = input;

  if (!operationPendingMatches(input.mode, attemptReservation, operationPending)) {
    return refused();
  }

  const entryByKey = new Map<string, UsageAllocationPlanEntryV1>();
  for (const entry of plan.entries) {
    const key = allocationPlanKey(entry.scope, entry.scopeKey, entry.budgetId);
    if (entryByKey.has(key)) {
      return refused();
    }
    entryByKey.set(key, entry);
  }

  if (allocations.length !== plan.entries.length) {
    return refused();
  }
  if (windows.length !== plan.entries.length) {
    return refused();
  }

  const allocationByKey = new Map<string, CorrespondenceAllocationRow>();
  for (const allocation of allocations) {
    const key = allocationPlanKey(
      allocation.scope,
      allocation.scopeKey,
      allocation.budgetId,
    );
    if (allocationByKey.has(key) || !entryByKey.has(key)) {
      return refused();
    }
    allocationByKey.set(key, allocation);
  }

  const windowByKey = new Map<string, CorrespondenceWindowRow>();
  for (const window of windows) {
    const key = allocationPlanKey(window.scope, window.scopeKey, window.budgetId);
    if (windowByKey.has(key) || !entryByKey.has(key)) {
      return refused();
    }
    windowByKey.set(key, window);
  }

  if (allocationByKey.size !== entryByKey.size || windowByKey.size !== entryByKey.size) {
    return refused();
  }

  let attemptDispatchMs: number | null = null;
  if (input.mode === 'settlement') {
    if (attemptDispatchAt === null) {
      return refused();
    }
    const ms = attemptDispatchAt.getTime();
    if (!Number.isSafeInteger(ms)) {
      return refused();
    }
    attemptDispatchMs = ms;
  }

  for (const [key, entry] of entryByKey) {
    const allocation = allocationByKey.get(key)!;
    const window = windowByKey.get(key)!;

    if (allocation.attemptId !== attemptId || allocation.operationId !== operationId) {
      return refused();
    }
    if (window.operationId !== operationId) {
      return refused();
    }
    if (!matchesPlanEntry(entry, allocation) || !matchesPlanEntry(entry, window)) {
      return refused();
    }

    let expectedEnvelope: bigint;
    try {
      expectedEnvelope = parseCanonicalUnsignedDecimal(entry.reservedQuantity);
    } catch {
      return refused();
    }
    if (window.envelopeQuantity !== expectedEnvelope) {
      return refused();
    }

    const expectedHold = attemptHoldForMetric(attemptReservation, entry.metric);
    if (allocation.reservedQuantity !== expectedHold) {
      return refused();
    }
    if (window.pendingQuantity !== expectedHold) {
      return refused();
    }

    if (input.mode === 'dispatch') {
      if (allocation.state !== 'reserved') {
        return refused();
      }
      continue;
    }

    if (allocation.state !== 'dispatched' && allocation.state !== 'uncertain') {
      return refused();
    }
    if (allocation.dispatchAt === null) {
      return refused();
    }
    const allocMs = allocation.dispatchAt.getTime();
    if (!Number.isSafeInteger(allocMs) || allocMs !== attemptDispatchMs) {
      return refused();
    }
  }

  return { kind: 'ok', value: undefined };
}