import assert from 'node:assert/strict';
import test from 'node:test';
import { AffectedRowConflictError, expectOneAffected } from '@offscreen/db';
import type {
  UsageAllocationPlanEntryV1,
  UsageAllocationPlanV1,
} from '@offscreen/usage-policy/budget-policy';
import { parseCanonicalUnsignedDecimal } from '../../../src/encoding.js';
import {
  validateAllocationCorrespondence,
  type CorrespondenceAllocationRow,
  type CorrespondenceAttemptReservation,
  type CorrespondenceOperationPending,
  type CorrespondenceWindowRow,
} from '../../../src/accounting/allocation-correspondence.js';

const OPERATION_ID = '00000000-0000-4000-8000-000000000010';
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000020';
const ACCOUNT_SCOPE_KEY = '00000000-0000-4000-8000-000000000001';
const DISPATCH_AT = new Date('2026-01-15T12:00:00.000Z');

const planEntry: UsageAllocationPlanEntryV1 = {
  scope: 'account',
  scopeKey: ACCOUNT_SCOPE_KEY,
  budgetId: 'acct-requests',
  definitionRevision: 1,
  metric: 'requests',
  metricVersion: 1,
  unit: 'count',
  window: { kind: 'rolling', durationSeconds: 86_400 },
  limit: '10',
  reservedQuantity: '1',
  sources: ['primary'],
};

const ATTEMPT_RESERVATION: CorrespondenceAttemptReservation = {
  requests: 1n,
  input_tokens: 0n,
  generated_tokens: 0n,
  background_jobs: 0n,
  microusd: 0n,
};

const DISPATCH_OPERATION_PENDING: CorrespondenceOperationPending = {
  ...ATTEMPT_RESERVATION,
};

const SETTLEMENT_OPERATION_PENDING: CorrespondenceOperationPending = {
  requests: 0n,
  input_tokens: 0n,
  generated_tokens: 0n,
  background_jobs: 0n,
  microusd: 0n,
};

function planWith(entries: UsageAllocationPlanEntryV1[]): UsageAllocationPlanV1 {
  return { schemaVersion: 1, entries } as unknown as UsageAllocationPlanV1;
}

function windowRow(
  overrides: Partial<CorrespondenceWindowRow> = {},
): CorrespondenceWindowRow {
  return {
    operationId: OPERATION_ID,
    scope: planEntry.scope,
    scopeKey: planEntry.scopeKey,
    budgetId: planEntry.budgetId,
    definitionRevision: planEntry.definitionRevision,
    metric: planEntry.metric,
    metricVersion: 1,
    unit: planEntry.unit,
    envelopeQuantity: parseCanonicalUnsignedDecimal(planEntry.reservedQuantity),
    pendingQuantity: 1n,
    ...overrides,
  };
}

function allocationRow(
  overrides: Partial<CorrespondenceAllocationRow> = {},
): CorrespondenceAllocationRow {
  return {
    attemptId: ATTEMPT_ID,
    operationId: OPERATION_ID,
    scope: planEntry.scope,
    scopeKey: planEntry.scopeKey,
    budgetId: planEntry.budgetId,
    definitionRevision: planEntry.definitionRevision,
    metric: planEntry.metric,
    metricVersion: 1,
    unit: planEntry.unit,
    reservedQuantity: 1n,
    state: 'reserved',
    dispatchAt: null,
    ...overrides,
  };
}

function dispatchInput(
  windows: CorrespondenceWindowRow[],
  allocations: CorrespondenceAllocationRow[],
  overrides: {
    attemptReservation?: CorrespondenceAttemptReservation;
    operationPending?: CorrespondenceOperationPending;
  } = {},
) {
  return validateAllocationCorrespondence({
    mode: 'dispatch',
    plan: planWith([planEntry]),
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    attemptDispatchAt: null,
    attemptReservation: overrides.attemptReservation ?? ATTEMPT_RESERVATION,
    operationPending: overrides.operationPending ?? DISPATCH_OPERATION_PENDING,
    windows,
    allocations,
  });
}

function settlementInput(
  windows: CorrespondenceWindowRow[],
  allocations: CorrespondenceAllocationRow[],
  overrides: {
    attemptReservation?: CorrespondenceAttemptReservation;
    operationPending?: CorrespondenceOperationPending;
  } = {},
) {
  return validateAllocationCorrespondence({
    mode: 'settlement',
    plan: planWith([planEntry]),
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    attemptDispatchAt: DISPATCH_AT,
    attemptReservation: overrides.attemptReservation ?? ATTEMPT_RESERVATION,
    operationPending: overrides.operationPending ?? SETTLEMENT_OPERATION_PENDING,
    windows,
    allocations,
  });
}

test('coherent reserved allocation set passes dispatch correspondence', () => {
  const result = dispatchInput([windowRow()], [allocationRow()]);
  assert.equal(result.kind, 'ok');
});

test('extra allocation row fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow()],
    [allocationRow(), allocationRow({ budgetId: 'extra-budget' })],
  );
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'invalid-state');
  }
});

test('missing allocation row fails dispatch correspondence', () => {
  const result = dispatchInput([windowRow()], []);
  assert.equal(result.kind, 'refused');
});

test('metric mismatch fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow()],
    [allocationRow({ metric: 'microusd', unit: 'microusd' })],
  );
  assert.equal(result.kind, 'refused');
});

test('definitionRevision mismatch fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow({ definitionRevision: 2 })],
    [allocationRow()],
  );
  assert.equal(result.kind, 'refused');
});

test('allocation below attempt reservation fails even when jointly equal to pending', () => {
  const largePlan = planWith([{ ...planEntry, reservedQuantity: '10' }]);
  const result = validateAllocationCorrespondence({
    mode: 'dispatch',
    plan: largePlan,
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    attemptDispatchAt: null,
    attemptReservation: ATTEMPT_RESERVATION,
    operationPending: DISPATCH_OPERATION_PENDING,
    windows: [
      windowRow({
        envelopeQuantity: 10n,
        pendingQuantity: 5n,
      }),
    ],
    allocations: [allocationRow({ reservedQuantity: 5n })],
  });
  assert.equal(result.kind, 'refused');
});

test('corrupted window envelope fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow({ envelopeQuantity: 999n })],
    [allocationRow()],
  );
  assert.equal(result.kind, 'refused');
});

test('corrupted operation pending vector fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow()],
    [allocationRow()],
    {
      operationPending: { ...DISPATCH_OPERATION_PENDING, microusd: 1n },
    },
  );
  assert.equal(result.kind, 'refused');
});

test('non-reserved state fails dispatch correspondence', () => {
  const result = dispatchInput(
    [windowRow()],
    [allocationRow({ state: 'dispatched' })],
  );
  assert.equal(result.kind, 'refused');
});

test('pendingQuantity not equal to attempt reservation fails settlement correspondence', () => {
  const result = settlementInput(
    [windowRow({ pendingQuantity: 0n })],
    [
      allocationRow({
        state: 'dispatched',
        dispatchAt: DISPATCH_AT,
      }),
    ],
  );
  assert.equal(result.kind, 'refused');
});

test('coherent dispatched set with matching timestamps passes settlement correspondence', () => {
  const result = settlementInput(
    [windowRow({ pendingQuantity: 1n })],
    [
      allocationRow({
        state: 'dispatched',
        dispatchAt: DISPATCH_AT,
      }),
    ],
  );
  assert.equal(result.kind, 'ok');
});

test('settlement requires operation pending requests at zero while window keeps request hold', () => {
  const result = settlementInput(
    [windowRow({ pendingQuantity: 1n })],
    [
      allocationRow({
        state: 'dispatched',
        dispatchAt: DISPATCH_AT,
      }),
    ],
    {
      operationPending: { ...SETTLEMENT_OPERATION_PENDING, requests: 1n },
    },
  );
  assert.equal(result.kind, 'refused');
});

test('expectOneAffected throws AffectedRowConflictError when count is zero', () => {
  assert.throws(() => expectOneAffected(0), AffectedRowConflictError);
});