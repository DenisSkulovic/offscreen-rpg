import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type {
  UsageAllocationPlanEntryV1,
  UsageAllocationPlanV1,
} from '@offscreen/usage-policy/budget-policy';
import {
  E1_SOURCE_DIGEST,
  computePlanHash,
  loadGrantBinding,
  readGrantBindingForVerification,
  resolveCurrentAuthority,
  type ResolvedCurrentAuthority,
} from './authority.js';
import {
  assertReservationHeadroom,
  metricVectorBigintFromV1,
  reserveChildFromUnallocated,
  reserveWindowFromUnallocated,
  type EnvelopePartition,
  type MetricVectorBigint,
  type OperationAccountingState,
  type WindowProjectionQuantity,
} from './accounting.js';
import type {
  AdmissionEvidence,
  CustodyCode,
  NativeAttemptBinding,
  NativeRunBinding,
  ReservedAttempt,
  ResolvedInvocation,
  Result,
  StoredResult,
  TrustedAuthority,
  WireBinding,
} from './contracts.js';
import {
  isTerminalSettledAttempt,
  validateStoredTerminalCommitment,
} from './observation-validation.js';
import { inferencePaidLane } from './schema/authority.js';
import {
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';
import type { CustodyStore } from './storage.js';

const INVOKE_MODEL_ACTIVITY_TYPE = 'invokeModel';

const reserveHandleBrand: unique symbol = Symbol(
  'offscreen.usage-custody.reserve-handle',
);

export type ReserveHandle = Readonly<{
  readonly [reserveHandleBrand]: true;
}>;

export type ReserveAttemptOutcome =
  | Readonly<{
      kind: 'reserved';
      reservation: ReservedAttempt;
      liveHandle: ReserveHandle;
    }>
  | Readonly<{
      kind: 'terminal';
      outcome: 'delivered';
      result: StoredResult;
    }>
  | Readonly<{
      kind: 'terminal';
      outcome: 'failed-known-usage' | 'refused-unsent';
      code: string;
    }>;

type AuthorityVectorV1 = Readonly<{
  schemaVersion: 1;
  sourceDigest: string;
}>;

class LiveReserveHandle implements ReserveHandle {
  readonly [reserveHandleBrand] = true as const;

  constructor(readonly reservation: ReservedAttempt) {}
}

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

function bufferEquals(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && left.equals(right);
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
  stored: NativeRunBinding,
  native: NativeRunBinding,
): boolean {
  return (
    stored.namespaceId === native.namespaceId &&
    stored.namespaceName === native.namespaceName &&
    stored.workflowId === native.workflowId &&
    stored.runNativeId === native.runNativeId &&
    stored.workflowType === native.workflowType &&
    stored.taskQueue === native.taskQueue
  );
}

function validateRemoteInvokeModel(native: NativeAttemptBinding): Result<void> {
  if (
    native.activityType !== INVOKE_MODEL_ACTIVITY_TYPE ||
    native.isLocal ||
    !native.inWorkflow
  ) {
    return refused('invalid-binding');
  }
  if (native.nativeAttempt < 1 || !Number.isSafeInteger(native.nativeAttempt)) {
    return refused('invalid-binding');
  }
  return ok(undefined);
}

function validateRegisteredNativeContext(
  native: NativeRunBinding,
  authority: TrustedAuthority,
): Result<void> {
  if (
    native.namespaceId !== authority.target.namespaceId ||
    native.namespaceName !== authority.target.namespaceName
  ) {
    return refused('invalid-binding');
  }
  if (authority.route.sourceDigest !== E1_SOURCE_DIGEST) {
    return refused('authority-drift');
  }
  return ok(undefined);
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

function parseAuthorityVector(
  value: unknown,
): Result<AuthorityVectorV1> {
  if (typeof value !== 'object' || value === null) {
    return refused('authority-drift');
  }
  const row = value as Record<string, unknown>;
  if (row.schemaVersion !== 1 || typeof row.sourceDigest !== 'string') {
    return refused('authority-drift');
  }
  if (row.sourceDigest !== E1_SOURCE_DIGEST) {
    return refused('authority-drift');
  }
  return ok({
    schemaVersion: 1,
    sourceDigest: row.sourceDigest,
  });
}

function loadVerifiedPlan(
  operation: typeof inferenceOperation.$inferSelect,
): Result<UsageAllocationPlanV1> {
  if (typeof operation.plan !== 'object' || operation.plan === null) {
    return refused('invalid-receipt');
  }
  const plan = operation.plan as UsageAllocationPlanV1;
  try {
    if (computePlanHash(plan) !== operation.planHash) {
      return refused('receipt-conflict');
    }
  } catch {
    return refused('invalid-receipt');
  }
  return ok(plan);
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

function wireFromAttempt(
  row: typeof inferenceAttempt.$inferSelect,
): WireBinding {
  return {
    wireHash: row.wireHash,
    wireBytes: row.wireBytes,
    phase: row.phase,
    routeHash: row.routeHash,
  };
}

function parsePriorToolCall(
  result: unknown,
): ResolvedInvocation['priorToolCall'] {
  if (typeof result !== 'object' || result === null) {
    return null;
  }
  const row = result as Record<string, unknown>;
  if (row.phase !== 'tool' || !Array.isArray(row.content)) {
    return null;
  }
  for (const item of row.content) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const call = item as Record<string, unknown>;
    if (
      call.type === 'tool-call' &&
      call.toolName === 'read_source' &&
      typeof call.toolCallId === 'string' &&
      typeof call.input === 'string'
    ) {
      return {
        id: call.toolCallId,
        name: 'read_source',
        inputJson: call.input,
      };
    }
  }
  return null;
}

function parseStoredResult(value: unknown): Result<StoredResult> {
  if (typeof value !== 'object' || value === null) {
    return refused('invalid-receipt');
  }
  const row = value as Record<string, unknown>;
  if (
    (row.phase !== 'tool' && row.phase !== 'terminal') ||
    (row.finishReason !== 'stop' && row.finishReason !== 'tool-calls') ||
    typeof row.usage !== 'object' ||
    row.usage === null ||
    !Array.isArray(row.content)
  ) {
    return refused('invalid-receipt');
  }
  return ok(row as unknown as StoredResult);
}

function activationReceiptMatches(
  stored: unknown,
  fixture: NonNullable<TrustedAuthority['fixtureActivation']>,
): boolean {
  if (typeof stored !== 'object' || stored === null) {
    return false;
  }
  const row = stored as Record<string, unknown>;
  return (
    row.runId === fixture.runId &&
    row.sourceSha === fixture.sourceSha &&
    row.verifiedEvidenceDigest === fixture.verifiedEvidenceDigest
  );
}

async function admissionEvidenceFromOperation(
  tx: Transaction,
  row: typeof inferenceOperation.$inferSelect,
  native: NativeRunBinding,
): Promise<Result<AdmissionEvidence>> {
  const binding = await loadGrantBinding(tx, row.id);
  if (binding.kind !== 'ok' || binding.value === null) {
    return refused('not-authorized');
  }
  return ok({
    native,
    operationId: row.id,
    ownerId: row.ownerId,
    accountId: row.accountId,
    runId: row.runId,
    storyId: row.storyId,
    purpose: row.purpose,
    recipeId: row.recipeId,
    grantId: row.grantId,
    grantRevision: row.grantRevision,
    approvalHash: binding.value.approvalHash,
    admissionHash: row.admissionHash,
    dispatchMode: 'unheld-guarded-fixture',
  });
}

async function loadOpenOperationForNative(
  tx: Transaction,
  native: NativeRunBinding,
): Promise<Result<typeof inferenceOperation.$inferSelect>> {
  const [row] = await tx
    .select()
    .from(inferenceOperation)
    .where(
      and(
        eq(inferenceOperation.namespaceId, native.namespaceId),
        eq(inferenceOperation.workflowId, encodeOpaqueUtf8(native.workflowId)),
        eq(inferenceOperation.runNativeId, encodeOpaqueUtf8(native.runNativeId)),
      ),
    )
    .for('update')
    .limit(1);
  if (!row) {
    return refused('invalid-binding');
  }
  if (!nativeBindingMatches(nativeRunFromRow(row), native)) {
    return refused('invalid-binding');
  }
  return ok(row);
}

async function verifyLaneForEffect(
  tx: Transaction,
  authority: TrustedAuthority,
): Promise<Result<void>> {
  const fixture = authority.fixtureActivation;
  if (fixture === null) {
    return refused('mode-disabled');
  }
  const [lane] = await tx
    .select()
    .from(inferencePaidLane)
    .where(eq(inferencePaidLane.id, 'primary'))
    .for('update')
    .limit(1);
  if (!lane || lane.mode !== 'new-exclusive' || lane.stopped) {
    return refused('stopped');
  }
  if (!activationReceiptMatches(lane.activationReceipt, fixture)) {
    return refused('not-authorized');
  }
  return ok(undefined);
}

async function recheckCurrentAuthority(
  tx: Transaction,
  operation: typeof inferenceOperation.$inferSelect,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<ResolvedCurrentAuthority>> {
  const native = nativeRunFromRow(operation);
  const evidenceResult = await admissionEvidenceFromOperation(tx, operation, native);
  if (evidenceResult.kind !== 'ok') {
    return evidenceResult;
  }
  const evidence = evidenceResult.value;
  const current = await resolveCurrentAuthority(tx, {
    grantId: operation.grantId,
    ownerId: operation.ownerId,
    accountId: operation.accountId,
    runId: operation.runId,
    route: authority.route,
    dbNow: new Date(dbNowMs),
  });
  if (current.kind !== 'ok') {
    return current;
  }
  if (
    current.value.grantRevision !== operation.grantRevision ||
    current.value.platformRevision !== operation.platformRevision
  ) {
    return refused('authority-drift');
  }
  if (
    operation.routeId !== authority.route.routeId ||
    operation.routeRevision !== authority.route.routeRevision ||
    operation.routeHash !== authority.route.routeHash
  ) {
    return refused('authority-drift');
  }
  const grantCheck = await readGrantBindingForVerification(
    tx,
    operation.id,
    evidence,
    authority.route,
    authority.target,
    new Date(dbNowMs),
  );
  if (grantCheck.kind !== 'ok') {
    return grantCheck;
  }
  return current;
}

function selectFreshPhase(
  recipeId: 'direct.v1' | 'read-then-result.v1',
  attempts: readonly (typeof inferenceAttempt.$inferSelect)[],
): Result<{ ordinal: number; phase: 'tool' | 'terminal' }> {
  const ordered = [...attempts].sort((left, right) => left.ordinal - right.ordinal);
  if (recipeId === 'direct.v1') {
    if (ordered.length > 0) {
      return refused('conflict');
    }
    return ok({ ordinal: 1, phase: 'terminal' });
  }
  const first = ordered.find((attempt) => attempt.ordinal === 1);
  if (first === undefined) {
    return ok({ ordinal: 1, phase: 'tool' });
  }
  if (
    first.state !== 'settled' ||
    first.outcome !== 'delivered' ||
    first.phase !== 'tool'
  ) {
    return refused('invalid-state');
  }
  if (parsePriorToolCall(first.result) === null) {
    return refused('invalid-receipt');
  }
  if (ordered.some((attempt) => attempt.ordinal === 2)) {
    return refused('conflict');
  }
  return ok({ ordinal: 2, phase: 'terminal' });
}

function priorToolForInvocation(
  recipeId: 'direct.v1' | 'read-then-result.v1',
  phase: 'tool' | 'terminal',
  attempts: readonly (typeof inferenceAttempt.$inferSelect)[],
): ResolvedInvocation['priorToolCall'] {
  if (recipeId !== 'read-then-result.v1' || phase !== 'terminal') {
    return null;
  }
  const first = attempts.find((attempt) => attempt.ordinal === 1);
  if (first === undefined) {
    return null;
  }
  return parsePriorToolCall(first.result);
}

async function loadAttemptsForOperation(
  tx: Transaction,
  operationId: string,
): Promise<(typeof inferenceAttempt.$inferSelect)[]> {
  return tx
    .select()
    .from(inferenceAttempt)
    .where(eq(inferenceAttempt.operationId, operationId))
    .orderBy(asc(inferenceAttempt.ordinal), asc(inferenceAttempt.id));
}

async function resolveInvocationLocked(
  tx: Transaction,
  native: NativeAttemptBinding,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<ResolvedInvocation>> {
  const remote = validateRemoteInvokeModel(native);
  if (remote.kind !== 'ok') {
    return remote;
  }
  const registered = validateRegisteredNativeContext(native, authority);
  if (registered.kind !== 'ok') {
    return registered;
  }

  const operationResult = await loadOpenOperationForNative(tx, native);
  if (operationResult.kind !== 'ok') {
    return operationResult;
  }
  const operation = operationResult.value;

  const attempts = await loadAttemptsForOperation(tx, operation.id);
  const activityId = encodeOpaqueUtf8(native.activityId);
  const existing = attempts.find((attempt) =>
    bufferEquals(attempt.activityId, activityId),
  );

  if (existing !== undefined && isTerminalSettledAttempt(existing)) {
    const commitment = validateStoredTerminalCommitment(existing);
    if (commitment.kind !== 'ok') {
      return commitment;
    }
    const authorityVector = parseAuthorityVector(operation.authorityVector);
    if (authorityVector.kind !== 'ok') {
      return authorityVector;
    }
    return ok({
      operationId: operation.id,
      revision: operation.revision,
      recipeId: operation.recipeId,
      sourceDigest: authorityVector.value.sourceDigest,
      phase: existing.phase,
      byteLimit: authority.route.maxWireBytes,
      deadlineMs: operation.deadline.getTime(),
      dbNowMs,
      priorToolCall: priorToolForInvocation(
        operation.recipeId,
        existing.phase,
        attempts,
      ),
      existingAttempt: {
        id: existing.id,
        state: existing.state,
        wire: wireFromAttempt(existing),
        ordinal: existing.ordinal,
        phase: existing.phase,
      },
    });
  }

  if (operation.state !== 'open' && operation.state !== 'held') {
    return refused('invalid-state');
  }
  if (operation.deadline.getTime() <= dbNowMs) {
    return refused('deadline');
  }

  const authorityVector = parseAuthorityVector(operation.authorityVector);
  if (authorityVector.kind !== 'ok') {
    return authorityVector;
  }

  let ordinal: number;
  let phase: 'tool' | 'terminal';
  if (existing !== undefined) {
    ordinal = existing.ordinal;
    phase = existing.phase;
  } else {
    const fresh = selectFreshPhase(operation.recipeId, attempts);
    if (fresh.kind !== 'ok') {
      return fresh;
    }
    ordinal = fresh.value.ordinal;
    phase = fresh.value.phase;
  }

  const priorToolCall =
    existing !== undefined && existing.phase === 'terminal'
      ? priorToolForInvocation(operation.recipeId, phase, attempts)
      : priorToolForInvocation(operation.recipeId, phase, attempts);

  return ok({
    operationId: operation.id,
    revision: operation.revision,
    recipeId: operation.recipeId,
    sourceDigest: authorityVector.value.sourceDigest,
    phase,
    byteLimit: authority.route.maxWireBytes,
    deadlineMs: operation.deadline.getTime(),
    dbNowMs,
    priorToolCall,
    existingAttempt:
      existing === undefined
        ? null
        : {
            id: existing.id,
            state: existing.state,
            wire: wireFromAttempt(existing),
            ordinal: existing.ordinal,
            phase: existing.phase,
          },
  });
}

function terminalOutcomeFromAttempt(
  row: typeof inferenceAttempt.$inferSelect,
  wire: WireBinding,
): Result<ReserveAttemptOutcome> {
  const storedWire = wireFromAttempt(row);
  if (
    storedWire.wireHash !== wire.wireHash ||
    storedWire.wireBytes !== wire.wireBytes ||
    storedWire.phase !== wire.phase ||
    storedWire.routeHash !== wire.routeHash
  ) {
    return refused('receipt-conflict');
  }
  if (
    row.state === 'reserved' ||
    row.state === 'dispatched' ||
    row.state === 'uncertain'
  ) {
    return refused('already-pending');
  }
  if (isTerminalSettledAttempt(row)) {
    const commitment = validateStoredTerminalCommitment(row);
    if (commitment.kind !== 'ok') {
      return commitment;
    }
  }
  if (row.state === 'settled' && row.outcome === 'delivered') {
    const parsed = parseStoredResult(row.result);
    if (parsed.kind !== 'ok') {
      return parsed;
    }
    return ok({
      kind: 'terminal',
      outcome: 'delivered',
      result: parsed.value,
    });
  }
  if (row.state === 'settled' && row.outcome === 'failed-known-usage') {
    return ok({
      kind: 'terminal',
      outcome: 'failed-known-usage',
      code: row.failureCode ?? 'invalid-state',
    });
  }
  if (row.state === 'settled' && row.outcome === 'refused-unsent') {
    return ok({
      kind: 'terminal',
      outcome: 'refused-unsent',
      code: row.failureCode ?? 'invalid-state',
    });
  }
  if (row.state === 'unsent') {
    return ok({
      kind: 'terminal',
      outcome: 'refused-unsent',
      code: row.failureCode ?? 'invalid-state',
    });
  }
  return refused('invalid-state');
}

function reservationMetricForEntry(
  entry: UsageAllocationPlanEntryV1,
  reservation: MetricVectorBigint,
): bigint {
  switch (entry.metric) {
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

async function reserveAttemptLocked(
  tx: Transaction,
  native: NativeAttemptBinding,
  wire: WireBinding,
  expectedOpRevision: number,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<ReserveAttemptOutcome>> {
  const remote = validateRemoteInvokeModel(native);
  if (remote.kind !== 'ok') {
    return remote;
  }
  const registered = validateRegisteredNativeContext(native, authority);
  if (registered.kind !== 'ok') {
    return registered;
  }
  if (wire.routeHash !== authority.route.routeHash) {
    return refused('invalid-binding');
  }
  if (wire.wireBytes > authority.route.maxWireBytes) {
    return refused('invalid-binding');
  }

  const operationResult = await loadOpenOperationForNative(tx, native);
  if (operationResult.kind !== 'ok') {
    return operationResult;
  }
  const operation = operationResult.value;

  const attempts = await loadAttemptsForOperation(tx, operation.id);
  const activityId = encodeOpaqueUtf8(native.activityId);
  const existing = attempts.find((attempt) =>
    bufferEquals(attempt.activityId, activityId),
  );

  if (existing !== undefined) {
    return terminalOutcomeFromAttempt(existing, wire);
  }

  const lane = await verifyLaneForEffect(tx, authority);
  if (lane.kind !== 'ok') {
    return lane;
  }

  if (operation.revision !== expectedOpRevision) {
    return refused('conflict');
  }
  if (operation.state !== 'open') {
    return refused('invalid-state');
  }
  if (operation.deadline.getTime() <= dbNowMs) {
    return refused('deadline');
  }

  const authorityVector = parseAuthorityVector(operation.authorityVector);
  if (authorityVector.kind !== 'ok') {
    return authorityVector;
  }

  if (native.nativeAttempt !== 1) {
    return refused('invalid-binding');
  }

  const freshPhase = selectFreshPhase(operation.recipeId, attempts);
  if (freshPhase.kind !== 'ok') {
    return freshPhase;
  }
  if (freshPhase.value.phase !== wire.phase) {
    return refused('receipt-conflict');
  }

  const outstanding = attempts.find(
    (attempt) =>
      attempt.state === 'reserved' ||
      attempt.state === 'dispatched' ||
      attempt.state === 'uncertain',
  );
  if (outstanding !== undefined) {
    return refused('already-pending');
  }

  const currentAuthority = await recheckCurrentAuthority(
    tx,
    operation,
    authority,
    dbNowMs,
  );
  if (currentAuthority.kind !== 'ok') {
    return currentAuthority;
  }

  const parsedPlan = loadVerifiedPlan(operation);
  if (parsedPlan.kind !== 'ok') {
    return parsedPlan;
  }

  const reservation = metricVectorBigintFromV1(authority.route.perAttempt);
  const additional =
    operation.recipeId === 'read-then-result.v1' && wire.phase === 'tool'
      ? metricVectorBigintFromV1(authority.route.perAttempt)
      : undefined;

  let accounting = accountingFromOperation(operation);
  try {
    assertReservationHeadroom(
      accounting.partition.unallocated,
      reservation,
      additional,
    );
    accounting = reserveChildFromUnallocated(accounting, reservation);
  } catch {
    return refused('insufficient-allowance');
  }

  const [account] = await tx
    .select()
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, operation.accountId))
    .for('update')
    .limit(1);
  if (!account || account.stopped) {
    return refused('stopped');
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
  if (!run || !run.enabled) {
    return refused('stopped');
  }
  if (run.admittedAttempts >= run.maxAttempts) {
    return refused('insufficient-allowance');
  }
  if (operation.admittedAttempts >= 2) {
    return refused('insufficient-allowance');
  }

  const windows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id))
    .for('update');
  const nextWindows = new Map<string, WindowProjectionQuantity>();
  for (const row of windows) {
    nextWindows.set(`${row.scope}\u0000${row.scopeKey}\u0000${row.budgetId}`, windowFromRow(row));
  }

  const attemptId = randomUUID();
  const attemptRevision = 1;
  for (const entry of parsedPlan.value.entries) {
    const quantity = reservationMetricForEntry(entry, reservation);
    const key = `${entry.scope}\u0000${entry.scopeKey}\u0000${entry.budgetId}`;
    const window = nextWindows.get(key);
    if (window === undefined) {
      return refused('invalid-state');
    }
    try {
      nextWindows.set(key, reserveWindowFromUnallocated(window, quantity));
    } catch {
      return refused('insufficient-allowance');
    }
  }

  const nextOpRevision = operation.revision + 1;
  const nextAdmittedAttempts = operation.admittedAttempts + 1;
  const partition = accounting.partition;

  const updatedOperation = await tx
    .update(inferenceOperation)
    .set({
      revision: nextOpRevision,
      admittedAttempts: nextAdmittedAttempts,
      updatedAt: new Date(dbNowMs),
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
        eq(inferenceOperation.state, 'open'),
      ),
    )
    .returning({ id: inferenceOperation.id });
  expectOneAffected(updatedOperation.length);

  const updatedRun = await tx
    .update(storytellerRun)
    .set({ admittedAttempts: run.admittedAttempts + 1 })
    .where(
      and(
        eq(storytellerRun.id, run.id),
        eq(storytellerRun.accountId, run.accountId),
      ),
    )
    .returning({ id: storytellerRun.id });
  expectOneAffected(updatedRun.length);

  const insertedAttempt = await tx
    .insert(inferenceAttempt)
    .values({
      id: attemptId,
      operationId: operation.id,
      activityId,
      ordinal: freshPhase.value.ordinal,
      nativeAttempt: 1,
      phase: wire.phase,
      wireHash: wire.wireHash,
      wireBytes: wire.wireBytes,
      routeHash: wire.routeHash,
      state: 'reserved',
      revision: attemptRevision,
      reservationRequests: reservation.requests,
      reservationInputTokens: reservation.input_tokens,
      reservationGeneratedTokens: reservation.generated_tokens,
      reservationBackgroundJobs: reservation.background_jobs,
      reservationMicrousd: reservation.microusd,
    })
    .returning({ id: inferenceAttempt.id });
  expectOneAffected(insertedAttempt.length);

  for (const entry of parsedPlan.value.entries) {
    const quantity = reservationMetricForEntry(entry, reservation);
    const key = `${entry.scope}\u0000${entry.scopeKey}\u0000${entry.budgetId}`;
    const nextWindow = nextWindows.get(key);
    if (nextWindow === undefined) {
      return refused('invalid-state');
    }
    const windowRow = windows.find(
      (row) =>
        row.scope === entry.scope &&
        row.scopeKey === entry.scopeKey &&
        row.budgetId === entry.budgetId,
    );
    if (windowRow === undefined) {
      return refused('invalid-state');
    }
    const updatedWindow = await tx
      .update(inferenceOperationWindow)
      .set({
        unallocatedQuantity: nextWindow.unallocatedQuantity,
        pendingQuantity: nextWindow.pendingQuantity,
        revision: windowRow.revision + 1,
      })
      .where(
        and(
          eq(inferenceOperationWindow.operationId, operation.id),
          eq(inferenceOperationWindow.scope, entry.scope),
          eq(inferenceOperationWindow.scopeKey, entry.scopeKey),
          eq(inferenceOperationWindow.budgetId, entry.budgetId),
          eq(inferenceOperationWindow.revision, windowRow.revision),
        ),
      )
      .returning({ operationId: inferenceOperationWindow.operationId });
    expectOneAffected(updatedWindow.length);

    const insertedAllocation = await tx
      .insert(inferenceUsageAllocation)
      .values({
        attemptId,
        scope: entry.scope,
        scopeKey: entry.scopeKey,
        budgetId: entry.budgetId,
        operationId: operation.id,
        definitionRevision: entry.definitionRevision,
        metric: entry.metric,
        metricVersion: 1,
        unit: entry.unit,
        reservedQuantity: quantity,
        state: 'reserved',
      })
      .returning({ attemptId: inferenceUsageAllocation.attemptId });
    expectOneAffected(insertedAllocation.length);
  }

  const reservationReceipt: ReservedAttempt = {
    operationId: operation.id,
    attemptId,
    operationRevision: nextOpRevision,
    attemptRevision,
    native,
    wire,
    ordinal: freshPhase.value.ordinal,
  };
  const liveHandle = new LiveReserveHandle(reservationReceipt);
  return ok({
    kind: 'reserved',
    reservation: reservationReceipt,
    liveHandle,
  });
}

export type AttemptsPort = Readonly<{
  resolveInvocation: (
    native: NativeAttemptBinding,
  ) => Promise<Result<ResolvedInvocation>>;
  reserveAttempt: (
    native: NativeAttemptBinding,
    wire: WireBinding,
    expectedOpRevision: number,
  ) => Promise<Result<ReserveAttemptOutcome>>;
  consumeReserveHandleOnce: (
    handle: ReserveHandle,
  ) => Result<ReservedAttempt>;
}>;

export function createAttemptsPort(store: CustodyStore): AttemptsPort {
  const { authority, runLocked } = store;
  const reserveHandles = new WeakSet<LiveReserveHandle>();

  return Object.freeze({
    async resolveInvocation(
      native: NativeAttemptBinding,
    ): Promise<Result<ResolvedInvocation>> {
      const locked = await runLocked(
        'resolveInvocation',
        'inspection',
        async (tx) => {
          const dbNowMs = await readDbNowMs(tx);
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          return resolveInvocationLocked(tx, native, authority, dbNowMs);
        },
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },

    async reserveAttempt(
      native: NativeAttemptBinding,
      wire: WireBinding,
      expectedOpRevision: number,
    ): Promise<Result<ReserveAttemptOutcome>> {
      const locked = await runLocked(
        'reserveAttempt',
        'reserve',
        async (tx) => {
          const dbNowMs = await readDbNowMs(tx);
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          return reserveAttemptLocked(
            tx,
            native,
            wire,
            expectedOpRevision,
            authority,
            dbNowMs,
          );
        },
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      const outcome = locked.value;
      if (outcome.kind === 'ok' && outcome.value.kind === 'reserved') {
        reserveHandles.add(outcome.value.liveHandle as LiveReserveHandle);
      }
      return outcome;
    },

    consumeReserveHandleOnce(handle: ReserveHandle): Result<ReservedAttempt> {
      if (!(handle instanceof LiveReserveHandle)) {
        return refused('invalid-binding');
      }
      if (!reserveHandles.has(handle)) {
        return refused('invalid-binding');
      }
      reserveHandles.delete(handle);
      return ok(handle.reservation);
    },
  });
}
