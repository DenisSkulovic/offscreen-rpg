import type {
  UsageAllocationPlanEntryV1,
  UsageAllocationPlanV1,
} from '@offscreen/usage-policy/budget-policy';
import type { CustodyCode, Result } from './contracts.js';
import { parseCanonicalUnsignedDecimal } from './encoding.js';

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
  pendingQuantity: bigint;
}>;

export type CorrespondenceMode = 'dispatch' | 'settlement';

export function allocationPlanKey(
  scope: string,
  scopeKey: string,
  budgetId: string,
): string {
  return `${scope}\u0000${scopeKey}\u0000${budgetId}`;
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

export function validateAllocationCorrespondence(input: {
  mode: CorrespondenceMode;
  plan: UsageAllocationPlanV1;
  operationId: string;
  attemptId: string;
  attemptDispatchAt: Date | null;
  windows: readonly CorrespondenceWindowRow[];
  allocations: readonly CorrespondenceAllocationRow[];
}): Result<void> {
  const { plan, operationId, attemptId, attemptDispatchAt, windows, allocations } =
    input;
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

    let expectedReserved: bigint;
    try {
      expectedReserved = parseCanonicalUnsignedDecimal(entry.reservedQuantity);
    } catch {
      return refused();
    }
    if (
      allocation.reservedQuantity < 0n ||
      allocation.reservedQuantity > expectedReserved
    ) {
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
    if (window.pendingQuantity !== allocation.reservedQuantity) {
      return refused();
    }
  }

  return { kind: 'ok', value: undefined };
}