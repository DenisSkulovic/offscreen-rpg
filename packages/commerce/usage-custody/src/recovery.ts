import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { expectOneAffected } from '@offscreen/db';
import type { Transaction } from '@offscreen/db';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import {
  AccountingError,
  closeWindowProjection,
  computeCloseRelease,
  metricVectorV1FromBigint,
  releaseChildPendingToUnallocated,
  releaseWindowPendingToUnallocated,
  type EnvelopePartition,
  type MetricVectorBigint,
  type OperationAccountingState,
  type WindowProjectionQuantity,
} from './accounting.js';
import type {
  CloseRequest,
  CustodyCode,
  MetricVectorV1,
  NativeAttemptBinding,
  NativeRunBinding,
  ObservationEvidence,
  PartialFacts,
  ProviderObservation,
  Result,
  TerminalEvidence,
  TrustedAuthority,
  TrustedAuthorityRole,
  WireBinding,
} from './contracts.js';
import {
  assertJsonEncodable,
  checkedSubBigint,
  sha256CanonicalJson,
} from './encoding.js';
import { dispatchPermitIdentityMatches } from './dispatch-identity.js';
import {
  emptyPartialFacts,
  externalGenerationIdFromRow,
  mergeCompatiblePartialFacts,
  parseStoredPartialFacts,
} from './generation-claims.js';
import type { DispatchReceipt } from './permits.js';
import {
  finishClaimedAttemptLocked,
  type FinishAttemptOutcome,
} from './settlement.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';
import type { CustodyStore } from './storage.js';

const INVOKE_MODEL_ACTIVITY_TYPE = 'invokeModel';

export type ClaimedLookupRequest = Readonly<{
  operationId: string;
  attemptId: string;
  issuer: string;
  externalGenerationId: string;
  expectedModel: string;
  expectedProvider: string;
  wireHash: string;
  partial: PartialFacts;
}>;

type ReconcileSnapshot = Readonly<{
  operationId: string;
  attemptId: string;
  issuer: string;
  externalGenerationId: string;
  attemptRevision: number;
  lookupRequest: ClaimedLookupRequest;
  dispatchReceipt: DispatchReceipt;
}>;

const REFUSED_UNSENT_RECEIPT = Object.freeze({
  schemaVersion: 1 as const,
  kind: 'refused-unsent' as const,
  reason: 'operation-close' as const,
});

const REFUSED_UNSENT_RECEIPT_HASH = sha256CanonicalJson(REFUSED_UNSENT_RECEIPT);

export type OperationInspectionView = Readonly<{
  operationId: string;
  accountId: string;
  runId: string;
  ownerId: string;
  storyId: string | null;
  native: NativeRunBinding;
  state: 'open' | 'held' | 'uncertain' | 'closed';
  revision: number;
  pendingExposure: MetricVectorV1;
  hasExclusiveGenerationClaim: boolean;
  safeNextAction: string;
}>;

export type OperationCloseReceiptV1 = Readonly<{
  schemaVersion: 1;
  operationId: string;
  native: NativeRunBinding;
  actorRole: TrustedAuthorityRole;
  reason: 'terminal' | 'deadline';
  evidenceDigest: string | null;
  requestHash: string;
  closedAt: number;
  released: MetricVectorV1;
  priorRevision: number;
}>;

export type RecoveryPort = Readonly<{
  inspectOperation: (operationId: string) => Promise<Result<OperationInspectionView>>;
  closeOperation: (request: CloseRequest) => Promise<Result<OperationCloseReceiptV1>>;
  closeAbandonedOperation: (
    request: CloseRequest,
  ) => Promise<Result<OperationCloseReceiptV1>>;
  reconcileClaimedAttempt: (
    operationId: string,
    attemptId: string,
    lookup: (input: ClaimedLookupRequest) => Promise<ProviderObservation>,
  ) => Promise<Result<FinishAttemptOutcome>>;
}>;

function computeObservationDigest(
  observation: ProviderObservation,
  evidence: Omit<ObservationEvidence, 'observationDigest'>,
): string {
  return sha256CanonicalJson({
    observation,
    attemptId: evidence.attemptId,
    wireHash: evidence.wireHash,
    transport: evidence.transport,
  });
}

type CloseEligibility =
  | Readonly<{ kind: 'terminal'; evidence: TerminalEvidence; reason: 'terminal' }>
  | Readonly<{ kind: 'deadline'; reason: 'deadline' }>;

type IdempotentPeek =
  | Readonly<{ kind: 'idempotent'; receipt: OperationCloseReceiptV1 }>
  | Readonly<{ kind: 'refused'; code: CustodyCode }>
  | Readonly<{ kind: 'continue' }>;

function refused<T = never>(code: CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

function encodeOpaqueUtf8(value: string): Buffer {
  const buffer = Buffer.from(value, 'utf8');
  if (buffer.length === 0 || buffer.length > 256) {
    throw new Error('opaque_bounds');
  }
  return buffer;
}

function bufferToUtf8(value: Buffer): string {
  return value.toString('utf8');
}

function nativeRunFromRow(
  row: typeof inferenceOperation.$inferSelect,
): NativeRunBinding {
  return {
    namespaceId: row.namespaceId,
    namespaceName: bufferToUtf8(row.namespaceName),
    workflowId: bufferToUtf8(row.workflowId),
    runNativeId: bufferToUtf8(row.runNativeId),
    workflowType: bufferToUtf8(row.workflowType),
    taskQueue: bufferToUtf8(row.taskQueue),
  };
}

function nativeBindingMatches(
  stored: typeof inferenceOperation.$inferSelect,
  native: NativeRunBinding,
): boolean {
  return (
    stored.namespaceId === native.namespaceId &&
    stored.namespaceName.equals(encodeOpaqueUtf8(native.namespaceName)) &&
    stored.workflowId.equals(encodeOpaqueUtf8(native.workflowId)) &&
    stored.runNativeId.equals(encodeOpaqueUtf8(native.runNativeId)) &&
    stored.workflowType.equals(encodeOpaqueUtf8(native.workflowType)) &&
    stored.taskQueue.equals(encodeOpaqueUtf8(native.taskQueue))
  );
}

function nativeRunBindingMatches(
  left: NativeRunBinding,
  right: NativeRunBinding,
): boolean {
  return (
    left.namespaceId === right.namespaceId &&
    left.namespaceName === right.namespaceName &&
    left.workflowId === right.workflowId &&
    left.runNativeId === right.runNativeId &&
    left.workflowType === right.workflowType &&
    left.taskQueue === right.taskQueue
  );
}

function pendingVectorFromOperation(
  row: typeof inferenceOperation.$inferSelect,
): MetricVectorV1 {
  return metricVectorV1FromBigint({
    requests: row.pendingRequests,
    input_tokens: row.pendingInputTokens,
    generated_tokens: row.pendingGeneratedTokens,
    microusd: row.pendingMicrousd,
    background_jobs: row.pendingBackgroundJobs,
  });
}

function partitionFromOperation(
  row: typeof inferenceOperation.$inferSelect,
): EnvelopePartition {
  return {
    envelope: {
      requests: row.envelopeRequests,
      input_tokens: row.envelopeInputTokens,
      generated_tokens: row.envelopeGeneratedTokens,
      microusd: row.envelopeMicrousd,
      background_jobs: row.envelopeBackgroundJobs,
    },
    actual: {
      requests: row.actualRequests,
      input_tokens: row.actualInputTokens,
      generated_tokens: row.actualGeneratedTokens,
      microusd: row.actualMicrousd,
      background_jobs: row.actualBackgroundJobs,
    },
    unallocated: {
      requests: row.unallocatedRequests,
      input_tokens: row.unallocatedInputTokens,
      generated_tokens: row.unallocatedGeneratedTokens,
      microusd: row.unallocatedMicrousd,
      background_jobs: row.unallocatedBackgroundJobs,
    },
    pending: {
      requests: row.pendingRequests,
      input_tokens: row.pendingInputTokens,
      generated_tokens: row.pendingGeneratedTokens,
      microusd: row.pendingMicrousd,
      background_jobs: row.pendingBackgroundJobs,
    },
  };
}

function accountingFromOperation(
  row: typeof inferenceOperation.$inferSelect,
): OperationAccountingState {
  return {
    partition: partitionFromOperation(row),
    dispatchedRounds: row.dispatchedRounds,
  };
}

function windowFromRow(
  row: typeof inferenceOperationWindow.$inferSelect,
): WindowProjectionQuantity {
  return {
    envelopeQuantity: row.envelopeQuantity,
    actualQuantity: row.actualQuantity,
    unallocatedQuantity: row.unallocatedQuantity,
    pendingQuantity: row.pendingQuantity,
    releasedQuantity: row.releasedQuantity,
  };
}

function reservationVectorFromAttempt(
  attempt: typeof inferenceAttempt.$inferSelect,
): MetricVectorBigint {
  return {
    requests: attempt.reservationRequests,
    input_tokens: attempt.reservationInputTokens,
    generated_tokens: attempt.reservationGeneratedTokens,
    microusd: attempt.reservationMicrousd,
    background_jobs: attempt.reservationBackgroundJobs,
  };
}

async function readDbNowMs(tx: Transaction): Promise<number | null> {
  const [clock] = await tx
    .select({ now: sql<Date>`clock_timestamp()` })
    .from(inferenceOperation)
    .limit(1);
  if (!clock) {
    return Date.now();
  }
  const ms = clock.now.getTime();
  return Number.isSafeInteger(ms) ? ms : null;
}

function computeCloseRequestHash(request: CloseRequest): string {
  return sha256CanonicalJson(request);
}

function parseOperationCloseReceiptV1(
  value: unknown,
): OperationCloseReceiptV1 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (row.schemaVersion !== 1 || typeof row.operationId !== 'string') {
    return null;
  }
  if (typeof row.requestHash !== 'string' || typeof row.closedAt !== 'number') {
    return null;
  }
  if (row.reason !== 'terminal' && row.reason !== 'deadline') {
    return null;
  }
  if (row.actorRole !== 'runtime' && row.actorRole !== 'operator') {
    return null;
  }
  if (
    row.evidenceDigest !== null &&
    typeof row.evidenceDigest !== 'string'
  ) {
    return null;
  }
  if (typeof row.priorRevision !== 'number' || typeof row.released !== 'object') {
    return null;
  }
  if (typeof row.native !== 'object' || row.native === null) {
    return null;
  }
  const native = row.native as Record<string, unknown>;
  if (
    typeof native.namespaceId !== 'string' ||
    typeof native.namespaceName !== 'string' ||
    typeof native.workflowId !== 'string' ||
    typeof native.runNativeId !== 'string' ||
    typeof native.workflowType !== 'string' ||
    typeof native.taskQueue !== 'string'
  ) {
    return null;
  }
  const released = row.released as Record<string, unknown>;
  if (
    typeof released.requests !== 'string' ||
    typeof released.input_tokens !== 'string' ||
    typeof released.generated_tokens !== 'string' ||
    typeof released.microusd !== 'string' ||
    typeof released.background_jobs !== 'string'
  ) {
    return null;
  }
  return Object.freeze({
    schemaVersion: 1,
    operationId: row.operationId,
    native: Object.freeze({
      namespaceId: native.namespaceId,
      namespaceName: native.namespaceName,
      workflowId: native.workflowId,
      runNativeId: native.runNativeId,
      workflowType: native.workflowType,
      taskQueue: native.taskQueue,
    }),
    actorRole: row.actorRole,
    reason: row.reason,
    evidenceDigest:
      row.evidenceDigest === null ? null : (row.evidenceDigest as string),
    requestHash: row.requestHash,
    closedAt: row.closedAt,
    released: Object.freeze({
      requests: released.requests,
      input_tokens: released.input_tokens,
      generated_tokens: released.generated_tokens,
      microusd: released.microusd,
      background_jobs: released.background_jobs,
    }),
    priorRevision: row.priorRevision,
  });
}

function deriveSafeNextAction(
  operationState: OperationInspectionView['state'],
  attemptStates: readonly string[],
  hasExclusiveGenerationClaim: boolean,
): string {
  if (operationState === 'closed') {
    return 'closed';
  }
  if (
    attemptStates.some(
      (state) => state === 'dispatched' || state === 'uncertain',
    ) ||
    operationState === 'uncertain'
  ) {
    return hasExclusiveGenerationClaim
      ? 'reconcile-claimed-attempt'
      : 'reconcile-unresolved-attempt';
  }
  if (operationState === 'held') {
    return 'close-on-terminal-or-deadline';
  }
  if (attemptStates.some((state) => state === 'reserved')) {
    return 'close-or-dispatch';
  }
  return 'close-operation';
}

async function loadAttemptsForOperation(
  tx: Transaction,
  operationId: string,
): Promise<ReadonlyArray<typeof inferenceAttempt.$inferSelect>> {
  return tx
    .select()
    .from(inferenceAttempt)
    .where(eq(inferenceAttempt.operationId, operationId))
    .orderBy(asc(inferenceAttempt.ordinal), asc(inferenceAttempt.id))
    .for('update');
}

async function operationHasExclusiveGenerationClaim(
  tx: Transaction,
  attemptIds: readonly string[],
): Promise<boolean> {
  if (attemptIds.length === 0) {
    return false;
  }
  const claims = await tx
    .select({ attemptId: inferenceGenerationClaim.attemptId })
    .from(inferenceGenerationClaim)
    .where(inArray(inferenceGenerationClaim.attemptId, [...attemptIds]))
    .limit(1);
  return claims.length > 0;
}

function verifyRequestBinding(
  operation: typeof inferenceOperation.$inferSelect,
  request: CloseRequest,
): Result<void> {
  if (operation.id !== request.operationId) {
    return refused('invalid-binding');
  }
  if (
    operation.accountId !== request.accountId ||
    operation.runId !== request.runId
  ) {
    return refused('invalid-binding');
  }
  if (!nativeBindingMatches(operation, request.native)) {
    return refused('invalid-binding');
  }
  return ok(undefined);
}

function idempotentCloseReceipt(
  operation: typeof inferenceOperation.$inferSelect,
  request: CloseRequest,
  requestHash: string,
): Result<OperationCloseReceiptV1> {
  if (operation.state !== 'closed') {
    return refused('invalid-state');
  }
  if (operation.closeReceipt === null || operation.closeHash === null) {
    return refused('invalid-receipt');
  }
  const parsed = parseOperationCloseReceiptV1(operation.closeReceipt);
  if (parsed === null) {
    return refused('invalid-receipt');
  }
  if (
    parsed.requestHash !== requestHash ||
    parsed.operationId !== request.operationId ||
    !nativeRunBindingMatches(parsed.native, request.native)
  ) {
    return refused('receipt-conflict');
  }
  try {
    if (sha256CanonicalJson(parsed) !== operation.closeHash) {
      return refused('invalid-receipt');
    }
  } catch {
    return refused('invalid-receipt');
  }
  return ok(parsed);
}

async function peekIdempotentClose(
  tx: Transaction,
  request: CloseRequest,
  requestHash: string,
): Promise<IdempotentPeek> {
  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, request.operationId))
    .for('update')
    .limit(1);
  if (!operation) {
    return { kind: 'refused', code: 'invalid-binding' };
  }
  const binding = verifyRequestBinding(operation, request);
  if (binding.kind !== 'ok') {
    return { kind: 'refused', code: binding.code };
  }
  if (operation.state === 'closed') {
    const receipt = idempotentCloseReceipt(operation, request, requestHash);
    if (receipt.kind !== 'ok') {
      return { kind: 'refused', code: receipt.code };
    }
    return { kind: 'idempotent', receipt: receipt.value };
  }
  return { kind: 'continue' };
}

async function releaseReservedAttempts(
  tx: Transaction,
  operation: typeof inferenceOperation.$inferSelect,
  attempts: readonly (typeof inferenceAttempt.$inferSelect)[],
  settledAt: Date,
  windowRows: readonly (typeof inferenceOperationWindow.$inferSelect)[],
  windowState: Map<string, WindowProjectionQuantity>,
): Promise<Result<OperationAccountingState>> {
  let accounting = accountingFromOperation(operation);
  const reservedAttempts = attempts.filter((row) => row.state === 'reserved');
  for (const attempt of reservedAttempts) {
    const reservation = reservationVectorFromAttempt(attempt);
    try {
      accounting = releaseChildPendingToUnallocated(accounting, reservation);
    } catch (error) {
      if (error instanceof AccountingError) {
        return refused('invalid-state');
      }
      throw error;
    }

    const allocations = await tx
      .select()
      .from(inferenceUsageAllocation)
      .where(
        and(
          eq(inferenceUsageAllocation.attemptId, attempt.id),
          eq(inferenceUsageAllocation.operationId, operation.id),
        ),
      )
      .for('update');

    for (const allocation of allocations) {
      if (allocation.state !== 'reserved') {
        return refused('invalid-state');
      }
      const windowKey = `${allocation.scope}\u0000${allocation.scopeKey}\u0000${allocation.budgetId}`;
      const projected = windowState.get(windowKey);
      if (projected === undefined) {
        return refused('invalid-state');
      }
      try {
        windowState.set(
          windowKey,
          releaseWindowPendingToUnallocated(
            projected,
            allocation.reservedQuantity,
          ),
        );
      } catch (error) {
        if (error instanceof AccountingError) {
          return refused('invalid-state');
        }
        throw error;
      }

      const updatedAllocation = await tx
        .update(inferenceUsageAllocation)
        .set({
          state: 'unsent',
          actualQuantity: 0n,
          settledAt,
        })
        .where(
          and(
            eq(inferenceUsageAllocation.attemptId, allocation.attemptId),
            eq(inferenceUsageAllocation.scope, allocation.scope),
            eq(inferenceUsageAllocation.scopeKey, allocation.scopeKey),
            eq(inferenceUsageAllocation.budgetId, allocation.budgetId),
            eq(inferenceUsageAllocation.state, 'reserved'),
          ),
        )
        .returning({ attemptId: inferenceUsageAllocation.attemptId });
      expectOneAffected(updatedAllocation.length);
    }

    const updatedAttempt = await tx
      .update(inferenceAttempt)
      .set({
        state: 'unsent',
        revision: attempt.revision + 1,
        settledAt,
        updatedAt: settledAt,
        actualRequests: 0n,
        actualInputTokens: 0n,
        actualGeneratedTokens: 0n,
        actualBackgroundJobs: 0n,
        actualMicrousd: 0n,
        receipt: REFUSED_UNSENT_RECEIPT,
        receiptHash: REFUSED_UNSENT_RECEIPT_HASH,
        outcome: 'refused-unsent',
        failureCode: null,
      })
      .where(
        and(
          eq(inferenceAttempt.id, attempt.id),
          eq(inferenceAttempt.revision, attempt.revision),
          eq(inferenceAttempt.state, 'reserved'),
        ),
      )
      .returning({ id: inferenceAttempt.id });
    expectOneAffected(updatedAttempt.length);
  }

  for (const windowRow of windowRows) {
    const windowKey = `${windowRow.scope}\u0000${windowRow.scopeKey}\u0000${windowRow.budgetId}`;
    const projected = windowState.get(windowKey);
    if (projected === undefined) {
      return refused('invalid-state');
    }
    const initial = windowFromRow(windowRow);
    if (
      projected.unallocatedQuantity === initial.unallocatedQuantity &&
      projected.pendingQuantity === initial.pendingQuantity
    ) {
      continue;
    }
    const updatedWindow = await tx
      .update(inferenceOperationWindow)
      .set({
        unallocatedQuantity: projected.unallocatedQuantity,
        pendingQuantity: projected.pendingQuantity,
        revision: windowRow.revision + 1,
      })
      .where(
        and(
          eq(inferenceOperationWindow.operationId, windowRow.operationId),
          eq(inferenceOperationWindow.scope, windowRow.scope),
          eq(inferenceOperationWindow.scopeKey, windowRow.scopeKey),
          eq(inferenceOperationWindow.budgetId, windowRow.budgetId),
          eq(inferenceOperationWindow.revision, windowRow.revision),
        ),
      )
      .returning({ operationId: inferenceOperationWindow.operationId });
    expectOneAffected(updatedWindow.length);
  }

  return ok(accounting);
}

async function executeCloseLocked(
  tx: Transaction,
  request: CloseRequest,
  requestHash: string,
  eligibility: CloseEligibility,
  actorRole: TrustedAuthorityRole,
): Promise<Result<OperationCloseReceiptV1>> {
  const dbNowMs = await readDbNowMs(tx);
  if (dbNowMs === null) {
    return refused('invalid-state');
  }
  const closedAt = new Date(dbNowMs);

  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, request.operationId))
    .for('update')
    .limit(1);
  if (!operation) {
    return refused('invalid-binding');
  }

  const binding = verifyRequestBinding(operation, request);
  if (binding.kind !== 'ok') {
    return binding;
  }

  if (operation.state === 'closed') {
    return idempotentCloseReceipt(operation, request, requestHash);
  }

  if (operation.revision !== request.expectedRevision) {
    return refused('conflict');
  }

  if (eligibility.kind === 'deadline') {
    if (operation.deadline.getTime() >= dbNowMs) {
      return refused('deadline');
    }
  }

  const attempts = await loadAttemptsForOperation(tx, operation.id);
  if (
    attempts.some(
      (attempt) =>
        attempt.state === 'dispatched' || attempt.state === 'uncertain',
    )
  ) {
    return refused('unresolved-liability');
  }

  const [account] = await tx
    .select()
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, operation.accountId))
    .for('update')
    .limit(1);
  if (!account) {
    return refused('invalid-binding');
  }

  const [run] = await tx
    .select()
    .from(storytellerRun)
    .where(
      and(
        eq(storytellerRun.id, operation.runId),
        eq(storytellerRun.accountId, operation.accountId),
      ),
    )
    .for('update')
    .limit(1);
  if (!run) {
    return refused('invalid-binding');
  }

  const windowRows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id))
    .orderBy(
      asc(inferenceOperationWindow.scope),
      asc(inferenceOperationWindow.scopeKey),
      asc(inferenceOperationWindow.budgetId),
    )
    .for('update');

  const windowState = new Map<string, WindowProjectionQuantity>();
  for (const row of windowRows) {
    windowState.set(
      `${row.scope}\u0000${row.scopeKey}\u0000${row.budgetId}`,
      windowFromRow(row),
    );
  }

  const releasedReserved = await releaseReservedAttempts(
    tx,
    operation,
    attempts,
    closedAt,
    windowRows,
    windowState,
  );
  if (releasedReserved.kind !== 'ok') {
    return releasedReserved;
  }

  const freshWindowRows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id))
    .orderBy(
      asc(inferenceOperationWindow.scope),
      asc(inferenceOperationWindow.scopeKey),
      asc(inferenceOperationWindow.budgetId),
    )
    .for('update');

  for (const row of freshWindowRows) {
    const key = `${row.scope}\u0000${row.scopeKey}\u0000${row.budgetId}`;
    const projected = windowState.get(key);
    if (projected === undefined) {
      windowState.set(key, windowFromRow(row));
      continue;
    }
    windowState.set(key, {
      ...projected,
      unallocatedQuantity: row.unallocatedQuantity,
      pendingQuantity: row.pendingQuantity,
    });
  }

  let closeAccounting = releasedReserved.value;
  let closeRelease;
  try {
    closeRelease = computeCloseRelease(closeAccounting.partition);
    closeAccounting = {
      partition: closeRelease.partition,
      dispatchedRounds: closeAccounting.dispatchedRounds,
    };
  } catch (error) {
    if (error instanceof AccountingError) {
      return refused('invalid-state');
    }
    throw error;
  }

  const released = metricVectorV1FromBigint(closeRelease.released);
  const releasedMicrousd = closeRelease.released.microusd;

  const updatedAccount = await tx
    .update(storytellerFunding)
    .set({
      reservedMicrousd: checkedSubBigint(
        account.reservedMicrousd,
        releasedMicrousd,
        'account.reserved',
      ),
    })
    .where(eq(storytellerFunding.id, account.id))
    .returning({ id: storytellerFunding.id });
  expectOneAffected(updatedAccount.length);

  const updatedRun = await tx
    .update(storytellerRun)
    .set({
      reservedMicrousd: checkedSubBigint(
        run.reservedMicrousd,
        releasedMicrousd,
        'run.reserved',
      ),
    })
    .where(
      and(
        eq(storytellerRun.id, run.id),
        eq(storytellerRun.accountId, run.accountId),
      ),
    )
    .returning({ id: storytellerRun.id });
  expectOneAffected(updatedRun.length);

  for (const windowRow of freshWindowRows) {
    const windowKey = `${windowRow.scope}\u0000${windowRow.scopeKey}\u0000${windowRow.budgetId}`;
    let projected = windowState.get(windowKey);
    if (projected === undefined) {
      return refused('invalid-state');
    }
    try {
      projected = closeWindowProjection(projected);
    } catch (error) {
      if (error instanceof AccountingError) {
        return refused('invalid-state');
      }
      throw error;
    }
    const updatedWindow = await tx
      .update(inferenceOperationWindow)
      .set({
        unallocatedQuantity: projected.unallocatedQuantity,
        pendingQuantity: projected.pendingQuantity,
        releasedQuantity: projected.releasedQuantity,
        revision: windowRow.revision + 1,
      })
      .where(
        and(
          eq(inferenceOperationWindow.operationId, windowRow.operationId),
          eq(inferenceOperationWindow.scope, windowRow.scope),
          eq(inferenceOperationWindow.scopeKey, windowRow.scopeKey),
          eq(inferenceOperationWindow.budgetId, windowRow.budgetId),
          eq(inferenceOperationWindow.revision, windowRow.revision),
        ),
      )
      .returning({ operationId: inferenceOperationWindow.operationId });
    expectOneAffected(updatedWindow.length);
  }

  const priorRevision = operation.revision;
  const nextRevision = priorRevision + 1;
  const closeReceipt: OperationCloseReceiptV1 = Object.freeze({
    schemaVersion: 1,
    operationId: request.operationId,
    native: request.native,
    actorRole,
    reason: eligibility.reason,
    evidenceDigest:
      eligibility.kind === 'terminal'
        ? eligibility.evidence.evidenceDigest
        : null,
    requestHash,
    closedAt: dbNowMs,
    released,
    priorRevision,
  });
  assertJsonEncodable(closeReceipt);
  const closeHash = sha256CanonicalJson(closeReceipt);
  const partition = closeAccounting.partition;

  const updatedOperation = await tx
    .update(inferenceOperation)
    .set({
      state: 'closed',
      revision: nextRevision,
      updatedAt: closedAt,
      closedAt,
      closeReceipt,
      closeHash,
      unallocatedRequests: partition.unallocated.requests,
      pendingRequests: partition.pending.requests,
      unallocatedInputTokens: partition.unallocated.input_tokens,
      pendingInputTokens: partition.pending.input_tokens,
      unallocatedGeneratedTokens: partition.unallocated.generated_tokens,
      pendingGeneratedTokens: partition.pending.generated_tokens,
      unallocatedBackgroundJobs: partition.unallocated.background_jobs,
      pendingBackgroundJobs: partition.pending.background_jobs,
      unallocatedMicrousd: partition.unallocated.microusd,
      pendingMicrousd: partition.pending.microusd,
    })
    .where(
      and(
        eq(inferenceOperation.id, operation.id),
        eq(inferenceOperation.revision, operation.revision),
      ),
    )
    .returning({ id: inferenceOperation.id });
  expectOneAffected(updatedOperation.length);

  return ok(closeReceipt);
}

function nativeAttemptFromRow(
  operation: typeof inferenceOperation.$inferSelect,
  attempt: typeof inferenceAttempt.$inferSelect,
): NativeAttemptBinding | null {
  try {
    return Object.freeze({
      ...nativeRunFromRow(operation),
      activityId: bufferToUtf8(attempt.activityId),
      nativeAttempt: attempt.nativeAttempt,
      activityType: INVOKE_MODEL_ACTIVITY_TYPE,
      isLocal: false,
      inWorkflow: true,
    });
  } catch {
    return null;
  }
}

type StoredPartialRead =
  | Readonly<{ kind: 'absent' }>
  | Readonly<{ kind: 'malformed' }>
  | Readonly<{ kind: 'present'; partial: PartialFacts }>;

const ABSENT_PARTIAL: StoredPartialRead = Object.freeze({ kind: 'absent' });
const MALFORMED_PARTIAL: StoredPartialRead = Object.freeze({ kind: 'malformed' });

function partialFromClaimProvenance(provenance: unknown): StoredPartialRead {
  if (provenance === null || provenance === undefined) {
    return ABSENT_PARTIAL;
  }
  if (typeof provenance !== 'object' || Array.isArray(provenance)) {
    return MALFORMED_PARTIAL;
  }
  const row = provenance as Record<string, unknown>;
  if (row.schemaVersion !== 1) {
    return MALFORMED_PARTIAL;
  }
  const partial = parseStoredPartialFacts(row.partial);
  return partial === null
    ? MALFORMED_PARTIAL
    : Object.freeze({ kind: 'present' as const, partial });
}

function partialFromAttemptEvidence(value: unknown): StoredPartialRead {
  if (value === null || value === undefined) {
    return ABSENT_PARTIAL;
  }
  const partial = parseStoredPartialFacts(value);
  return partial === null
    ? MALFORMED_PARTIAL
    : Object.freeze({ kind: 'present' as const, partial });
}

/** Registered route provider -> provider string returned by the gateway. */
function returnedProviderForRoute(routeProvider: string): string {
  return routeProvider === 'openai' ? 'OpenAI' : routeProvider;
}

function loadDispatchReceiptFromAttempt(
  operation: typeof inferenceOperation.$inferSelect,
  attempt: typeof inferenceAttempt.$inferSelect,
): DispatchReceipt | null {
  if (
    attempt.dispatchHash === null ||
    attempt.dispatchAt === null ||
    typeof attempt.dispatchReceipt !== 'object' ||
    attempt.dispatchReceipt === null
  ) {
    return null;
  }
  const stored = attempt.dispatchReceipt as Record<string, unknown>;
  const platformRevision = stored.platformRevision;
  const grantRevision = stored.grantRevision;
  const planHash = stored.planHash;
  if (
    typeof platformRevision !== 'number' ||
    typeof grantRevision !== 'number' ||
    typeof planHash !== 'string' ||
    !Number.isSafeInteger(platformRevision) ||
    !Number.isSafeInteger(grantRevision)
  ) {
    return null;
  }
  const native = nativeAttemptFromRow(operation, attempt);
  if (native === null) {
    return null;
  }
  const wire: WireBinding = {
    wireHash: attempt.wireHash,
    wireBytes: attempt.wireBytes,
    phase: attempt.phase,
    routeHash: attempt.routeHash,
  };
  return Object.freeze({
    operationId: operation.id,
    attemptId: attempt.id,
    native,
    wire: Object.freeze({ ...wire }),
    ordinal: attempt.ordinal,
    dispatchAtMs: attempt.dispatchAt.getTime(),
    dispatchHash: attempt.dispatchHash,
    platformRevision,
    grantRevision,
    planHash,
  });
}

function observationMatchesLookup(
  observation: Extract<ProviderObservation, { kind: 'known-invalid' }>,
  request: ClaimedLookupRequest,
): boolean {
  return (
    observation.facts.issuer === request.issuer &&
    observation.facts.externalGenerationId === request.externalGenerationId &&
    observation.facts.reportedModel === request.expectedModel &&
    observation.facts.reportedProvider === request.expectedProvider
  );
}

async function prepareReconcileClaimedAttemptLocked(
  tx: Transaction,
  authority: TrustedAuthority,
  operationId: string,
  attemptId: string,
): Promise<Result<ReconcileSnapshot>> {
  const [attempt] = await tx
    .select()
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.id, attemptId),
        eq(inferenceAttempt.operationId, operationId),
      ),
    )
    .for('update')
    .limit(1);
  if (!attempt) {
    return refused('unresolved-liability');
  }

  const [claim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.attemptId, attemptId))
    .limit(1);
  if (
    !claim ||
    claim.legacyAttemptId !== null ||
    claim.attemptId !== attemptId
  ) {
    return refused('unresolved-liability');
  }

  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, operationId))
    .limit(1);
  if (!operation) {
    return refused('unresolved-liability');
  }

  if (attempt.state !== 'dispatched' && attempt.state !== 'uncertain') {
    return refused('unresolved-liability');
  }
  if (
    claim.issuerNamespace !== authority.route.issuer ||
    attempt.routeHash !== authority.route.routeHash ||
    operation.routeHash !== authority.route.routeHash
  ) {
    return refused('unresolved-liability');
  }

  const dispatchReceipt = loadDispatchReceiptFromAttempt(operation, attempt);
  if (
    dispatchReceipt === null ||
    !dispatchPermitIdentityMatches(dispatchReceipt, attempt, operation)
  ) {
    return refused('unresolved-liability');
  }

  const externalGenerationId = externalGenerationIdFromRow(claim);
  const expectedProvider = returnedProviderForRoute(authority.route.provider);

  const fromClaim = partialFromClaimProvenance(claim.provenance);
  const fromAttempt = partialFromAttemptEvidence(attempt.partialEvidence);
  if (fromClaim.kind === 'malformed' || fromAttempt.kind === 'malformed') {
    return refused('unresolved-liability');
  }
  const merged = mergeCompatiblePartialFacts(
    fromClaim.kind === 'present' ? fromClaim.partial : null,
    fromAttempt.kind === 'present' ? fromAttempt.partial : emptyPartialFacts(),
  );
  if (merged.kind !== 'ok') {
    return refused('unresolved-liability');
  }
  const partial = merged.merged;
  if (
    (partial.issuer !== null && partial.issuer !== claim.issuerNamespace) ||
    (partial.externalGenerationId !== null &&
      partial.externalGenerationId !== externalGenerationId) ||
    (partial.reportedModel !== null &&
      partial.reportedModel !== authority.route.model) ||
    (partial.reportedProvider !== null &&
      partial.reportedProvider !== expectedProvider)
  ) {
    return refused('unresolved-liability');
  }

  const lookupRequest: ClaimedLookupRequest = Object.freeze({
    operationId,
    attemptId,
    issuer: claim.issuerNamespace,
    externalGenerationId,
    expectedModel: authority.route.model,
    expectedProvider,
    wireHash: attempt.wireHash,
    partial,
  });

  return ok(
    Object.freeze({
      operationId,
      attemptId,
      issuer: claim.issuerNamespace,
      externalGenerationId,
      attemptRevision: attempt.revision,
      lookupRequest,
      dispatchReceipt,
    }),
  );
}

async function finishReconcileClaimedAttemptLocked(
  tx: Transaction,
  snapshot: ReconcileSnapshot,
  observation: Extract<ProviderObservation, { kind: 'known-invalid' }>,
  evidence: ObservationEvidence,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<FinishAttemptOutcome>> {
  const [attempt] = await tx
    .select()
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.id, snapshot.attemptId),
        eq(inferenceAttempt.operationId, snapshot.operationId),
      ),
    )
    .for('update')
    .limit(1);
  if (!attempt) {
    return refused('unresolved-liability');
  }
  if (attempt.revision !== snapshot.attemptRevision) {
    return refused('unresolved-liability');
  }

  const [claim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.attemptId, snapshot.attemptId))
    .limit(1);
  if (
    !claim ||
    claim.legacyAttemptId !== null ||
    claim.attemptId !== snapshot.attemptId ||
    claim.issuerNamespace !== snapshot.issuer ||
    externalGenerationIdFromRow(claim) !== snapshot.externalGenerationId
  ) {
    return refused('unresolved-liability');
  }

  if (!observationMatchesLookup(observation, snapshot.lookupRequest)) {
    return refused('unresolved-liability');
  }

  return finishClaimedAttemptLocked(
    tx,
    snapshot.dispatchReceipt,
    observation,
    evidence,
    authority,
    dbNowMs,
  );
}

async function inspectOperationLocked(
  tx: Transaction,
  operationId: string,
): Promise<Result<OperationInspectionView>> {
  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, operationId))
    .limit(1);
  if (!operation) {
    return refused('invalid-binding');
  }

  const attempts = await tx
    .select({ id: inferenceAttempt.id, state: inferenceAttempt.state })
    .from(inferenceAttempt)
    .where(eq(inferenceAttempt.operationId, operationId))
    .orderBy(asc(inferenceAttempt.ordinal), asc(inferenceAttempt.id));

  const hasExclusiveGenerationClaim = await operationHasExclusiveGenerationClaim(
    tx,
    attempts.map((row) => row.id),
  );

  const view: OperationInspectionView = Object.freeze({
    operationId: operation.id,
    accountId: operation.accountId,
    runId: operation.runId,
    ownerId: operation.ownerId,
    storyId: operation.storyId,
    native: nativeRunFromRow(operation),
    state: operation.state,
    revision: operation.revision,
    pendingExposure: pendingVectorFromOperation(operation),
    hasExclusiveGenerationClaim,
    safeNextAction: deriveSafeNextAction(
      operation.state,
      attempts.map((row) => row.state),
      hasExclusiveGenerationClaim,
    ),
  });
  return ok(view);
}

export function createRecoveryPort(store: CustodyStore): RecoveryPort {
  const { authority, runLocked } = store;

  return Object.freeze({
    async inspectOperation(
      operationId: string,
    ): Promise<Result<OperationInspectionView>> {
      if (typeof operationId !== 'string' || operationId.length === 0) {
        return refused('invalid-binding');
      }
      const locked = await runLocked('inspectOperation', 'inspection', (tx) =>
        inspectOperationLocked(tx, operationId),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },

    async closeOperation(
      request: CloseRequest,
    ): Promise<Result<OperationCloseReceiptV1>> {
      const requestHash = computeCloseRequestHash(request);

      const peek = await runLocked('closeOperation', 'close', (tx) =>
        peekIdempotentClose(tx, request, requestHash),
      );
      if (peek.kind !== 'ok') {
        return peek;
      }
      if (peek.value.kind === 'refused') {
        return refused(peek.value.code);
      }
      if (peek.value.kind === 'idempotent') {
        return ok(peek.value.receipt);
      }

      const terminal = await authority.verifyTerminal(request.native);
      if (
        terminal === null ||
        !nativeRunBindingMatches(terminal.native, request.native)
      ) {
        return refused('not-terminal');
      }

      const eligibility: CloseEligibility = {
        kind: 'terminal',
        evidence: terminal,
        reason: 'terminal',
      };

      const locked = await runLocked('closeOperation', 'close', (tx) =>
        executeCloseLocked(tx, request, requestHash, eligibility, authority.role),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },

    async closeAbandonedOperation(
      request: CloseRequest,
    ): Promise<Result<OperationCloseReceiptV1>> {
      const requestHash = computeCloseRequestHash(request);

      const peek = await runLocked(
        'closeAbandonedOperation',
        'close',
        (tx) => peekIdempotentClose(tx, request, requestHash),
      );
      if (peek.kind !== 'ok') {
        return peek;
      }
      if (peek.value.kind === 'refused') {
        return refused(peek.value.code);
      }
      if (peek.value.kind === 'idempotent') {
        return ok(peek.value.receipt);
      }

      const terminal = await authority.verifyTerminal(request.native);
      let eligibility: CloseEligibility;
      if (terminal !== null) {
        if (!nativeRunBindingMatches(terminal.native, request.native)) {
          return refused('not-terminal');
        }
        eligibility = {
          kind: 'terminal',
          evidence: terminal,
          reason: 'terminal',
        };
      } else if (request.reason === 'deadline') {
        eligibility = { kind: 'deadline', reason: 'deadline' };
      } else {
        return refused('not-terminal');
      }

      const locked = await runLocked(
        'closeAbandonedOperation',
        'close',
        (tx) =>
          executeCloseLocked(tx, request, requestHash, eligibility, authority.role),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },

    async reconcileClaimedAttempt(
      operationId: string,
      attemptId: string,
      lookup: (input: ClaimedLookupRequest) => Promise<ProviderObservation>,
    ): Promise<Result<FinishAttemptOutcome>> {
      if (
        typeof operationId !== 'string' ||
        operationId.length === 0 ||
        typeof attemptId !== 'string' ||
        attemptId.length === 0 ||
        typeof lookup !== 'function'
      ) {
        return refused('invalid-binding');
      }

      const prepared = await runLocked(
        'reconcileClaimedAttempt',
        'recovery',
        (tx) =>
          prepareReconcileClaimedAttemptLocked(
            tx,
            authority,
            operationId,
            attemptId,
          ),
      );
      if (prepared.kind !== 'ok') {
        return prepared;
      }
      const preparedResult = prepared.value;
      if (preparedResult.kind !== 'ok') {
        return preparedResult;
      }
      const snapshot = preparedResult.value;

      let observation: ProviderObservation;
      try {
        observation = await lookup(snapshot.lookupRequest);
      } catch {
        return refused('unresolved-liability');
      }

      if (observation.kind !== 'known-invalid') {
        return refused('unresolved-liability');
      }
      if (!observationMatchesLookup(observation, snapshot.lookupRequest)) {
        return refused('unresolved-liability');
      }

      const evidence: ObservationEvidence = Object.freeze({
        transport: 'lookup',
        wireHash: snapshot.lookupRequest.wireHash,
        attemptId: snapshot.lookupRequest.attemptId,
        observationDigest: computeObservationDigest(observation, {
          attemptId: snapshot.lookupRequest.attemptId,
          wireHash: snapshot.lookupRequest.wireHash,
          transport: 'lookup',
        }),
      });

      const settled = await runLocked(
        'reconcileClaimedAttempt',
        'recovery',
        (tx) =>
          readDbNowMs(tx).then((dbNowMs) => {
            if (dbNowMs === null) {
              return refused('invalid-state');
            }
            return finishReconcileClaimedAttemptLocked(
              tx,
              snapshot,
              observation,
              evidence,
              authority,
              dbNowMs,
            );
          }),
      );
      if (settled.kind !== 'ok') {
        return settled;
      }
      return settled.value;
    },
  });
}