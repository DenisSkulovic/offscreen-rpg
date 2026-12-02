import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type {
  UsageAllocationPlanEntryV1,
  UsageAllocationPlanV1,
  UsageBudgetPolicyV1,
} from '@offscreen/usage-policy/budget-policy';
import { periodAt } from '@offscreen/usage-policy/budget-policy';
import {
  E1_SOURCE_DIGEST,
  buildUsageClassification,
  computePlanHash,
  loadGrantBinding,
  parseOperationEnvelope,
  readGrantBindingForVerification,
  readScopePointerVector,
  resolveAllocationPlanFromAuthority,
  resolveCurrentAuthority,
  type ResolvedCurrentAuthority,
} from './authority.js';
import {
  applyCommittedDispatch,
  type EnvelopePartition,
  type OperationAccountingState,
} from './accounting.js';
import type { ReserveHandle } from './attempts.js';
import type {
  AdmissionEvidence,
  CustodyCode,
  NativeAttemptBinding,
  ReservedAttempt,
  Result,
  TrustedAuthority,
  WireBinding,
} from './contracts.js';
import {
  correspondenceAttemptReservation,
  correspondenceOperationPending,
  validateAllocationCorrespondence,
  type CorrespondenceAllocationRow,
  type CorrespondenceWindowRow,
} from './allocation-correspondence.js';
import { projectNewUsageLocked, readDatabaseClockMs } from './history.js';
import { projectLegacyUsageLocked } from './legacy-history.js';
import { sha256CanonicalJson, checkedAddBigint, parseCanonicalUnsignedDecimal } from './encoding.js';
import { inferencePaidLane } from './schema/authority.js';
import {
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';
import type { CustodyStore } from './storage.js';
import type {
  DispatchPermit,
  DispatchReceipt,
  PermitsLifecycleBridge,
} from './permits.js';

const INVOKE_MODEL_ACTIVITY_TYPE = 'invokeModel';
const DISPATCH_MIN_REMAINING_MS = 32_000;
const ACTIVE_OPERATION_STATES = ['open', 'held', 'uncertain'] as const;
const UNRESOLVED_LEGACY_STATES = ['reserved', 'dispatched', 'uncertain'] as const;

export type DispatchNowBudget = Readonly<{
  activityDeadlineMs: number;
  monotonicRemainingMs: number;
  signal: AbortSignal;
}>;

export type DispatchPort = Readonly<{
  authorizeDispatch: (
    reservation: ReserveHandle,
    nowBudget: DispatchNowBudget,
  ) => Promise<Result<DispatchPermit>>;
}>;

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

function wireFromAttempt(row: typeof inferenceAttempt.$inferSelect): WireBinding {
  return {
    wireHash: row.wireHash,
    wireBytes: row.wireBytes,
    phase: row.phase,
    routeHash: row.routeHash,
  };
}

function wireExactMatch(left: WireBinding, right: WireBinding): boolean {
  return (
    left.wireHash === right.wireHash &&
    left.wireBytes === right.wireBytes &&
    left.phase === right.phase &&
    left.routeHash === right.routeHash
  );
}

function nativeRunFromRow(
  row: typeof inferenceOperation.$inferSelect,
): Readonly<{
  namespaceId: string;
  namespaceName: string;
  workflowId: string;
  runNativeId: string;
  workflowType: string;
  taskQueue: string;
}> {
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
  stored: ReturnType<typeof nativeRunFromRow>,
  native: NativeAttemptBinding,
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
  if (native.nativeAttempt !== 1 || !Number.isSafeInteger(native.nativeAttempt)) {
    return refused('invalid-binding');
  }
  return ok(undefined);
}

function validateRegisteredNativeContext(
  native: NativeAttemptBinding,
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

function parseAuthorityVector(
  value: unknown,
): Result<{ schemaVersion: 1; sourceDigest: string }> {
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

function envelopeForRecipe(
  authority: TrustedAuthority,
  recipeId: 'direct.v1' | 'read-then-result.v1',
) {
  const recipeEnvelope =
    authority.route.recipeEnvelopes[
      recipeId === 'read-then-result.v1' ? 'read-then-result.v1' : 'direct.v1'
    ];
  if (recipeEnvelope === undefined) {
    return refused('invalid-binding');
  }
  return parseOperationEnvelope(recipeEnvelope);
}

function buildWindowDefinition(entry: UsageAllocationPlanEntryV1): Record<string, unknown> {
  const definition: Record<string, unknown> = {
    id: entry.budgetId,
    scope: entry.scope,
    metric: entry.metric,
    version: entry.definitionRevision,
    unit: entry.unit,
    window: entry.window,
    limit: entry.limit,
  };
  if (entry.selector !== undefined) {
    definition.selector = entry.selector;
  }
  return definition;
}

async function admissionEvidenceFromOperation(
  tx: Transaction,
  row: typeof inferenceOperation.$inferSelect,
): Promise<Result<AdmissionEvidence>> {
  const native = nativeRunFromRow(row);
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

async function verifyNoLegacyUnresolvedExposure(
  tx: Transaction,
): Promise<Result<void>> {
  const legacy = await tx
    .select({ id: storytellerAttempt.id })
    .from(storytellerAttempt)
    .where(inArray(storytellerAttempt.state, [...UNRESOLVED_LEGACY_STATES]))
    .limit(2);
  if (legacy.length > 0) {
    return refused('unresolved-liability');
  }
  return ok(undefined);
}

function remainingBudgetSufficient(
  operation: typeof inferenceOperation.$inferSelect,
  dbNowMs: number,
  nowBudget: DispatchNowBudget,
): Result<void> {
  if (nowBudget.signal.aborted) {
    return refused('deadline');
  }
  if (
    !Number.isSafeInteger(nowBudget.monotonicRemainingMs) ||
    nowBudget.monotonicRemainingMs < DISPATCH_MIN_REMAINING_MS
  ) {
    return refused('deadline');
  }
  if (
    !Number.isSafeInteger(nowBudget.activityDeadlineMs) ||
    nowBudget.activityDeadlineMs <= dbNowMs
  ) {
    return refused('deadline');
  }
  const dbDeadlineRemaining = operation.deadline.getTime() - dbNowMs;
  if (dbDeadlineRemaining < DISPATCH_MIN_REMAINING_MS) {
    return refused('deadline');
  }
  const activityRemaining = nowBudget.activityDeadlineMs - dbNowMs;
  if (activityRemaining < DISPATCH_MIN_REMAINING_MS) {
    return refused('deadline');
  }
  return ok(undefined);
}

type HeadroomContext = Readonly<{
  operation: typeof inferenceOperation.$inferSelect;
  windows: readonly (typeof inferenceOperationWindow.$inferSelect)[];
  attemptId: string;
}>;

function partitionQuantity(
  partition: EnvelopePartition,
  metric: UsageAllocationPlanEntryV1['metric'],
): Readonly<{ envelope: bigint; actual: bigint; unallocated: bigint; pending: bigint }> {
  return {
    envelope: partition.envelope[metric],
    actual: partition.actual[metric],
    unallocated: partition.unallocated[metric],
    pending: partition.pending[metric],
  };
}

function minBoundary(current: number | null, candidate: number): number | null {
  return current === null || candidate < current ? candidate : current;
}

async function projectEntryHeadroom(
  tx: Transaction,
  entry: UsageAllocationPlanEntryV1,
  dbNowMs: number,
  context: HeadroomContext,
  verifyLegacyFact: TrustedAuthority['verifyLegacyFact'],
): Promise<Result<{ validBeforeMs: number | null }>> {
  const limit = parseCanonicalUnsignedDecimal(entry.limit);
  const definition = buildWindowDefinition(entry) as unknown as UsageBudgetPolicyV1;
  const input = {
    scope: entry.scope,
    scopeKey: entry.scopeKey,
    definition,
    dbNowMs,
  } as const;

  // Exact own window row: partition must equal the operation partition for this metric.
  const window = context.windows.find(
    (row) =>
      row.scope === entry.scope &&
      row.scopeKey === entry.scopeKey &&
      row.budgetId === entry.budgetId,
  );
  if (window === undefined) {
    return refused('invalid-state');
  }
  const own = partitionQuantity(
    partitionFromOperation(context.operation),
    entry.metric,
  );
  if (
    window.releasedQuantity !== 0n ||
    window.envelopeQuantity < 0n ||
    window.actualQuantity < 0n ||
    window.unallocatedQuantity < 0n ||
    window.pendingQuantity < 0n ||
    window.envelopeQuantity !== own.envelope ||
    window.actualQuantity !== own.actual ||
    window.unallocatedQuantity !== own.unallocated ||
    window.pendingQuantity !== own.pending ||
    checkedAddBigint(
      checkedAddBigint(own.actual, own.unallocated, 'window.au'),
      own.pending,
      'window.aup',
    ) !== own.envelope
  ) {
    return refused('invalid-state');
  }

  const legacy = await projectLegacyUsageLocked(tx, input, verifyLegacyFact);
  if (legacy.kind !== 'ok') {
    return legacy;
  }
  const generic = await projectNewUsageLocked(tx, input);
  if (generic.kind !== 'ok') {
    return generic;
  }

  const durationMs = entry.window.durationSeconds * 1000;
  let validBeforeMs: number | null = null;
  if (entry.window.kind === 'fixed') {
    const period = periodAt(entry.window, dbNowMs);
    validBeforeMs = period.kind === 'fixed' ? period.endMs : null;
  }
  let settled = 0n;
  for (const contribution of [...legacy.value, ...generic.value.settled]) {
    if (!contribution.inPeriod) {
      continue;
    }
    settled = checkedAddBigint(settled, contribution.quantity, 'settled');
    if (entry.window.kind === 'rolling') {
      const expiry = contribution.dispatchAtMs + durationMs;
      if (!Number.isSafeInteger(expiry)) {
        return refused('invalid-history');
      }
      validBeforeMs = minBoundary(validBeforeMs, expiry);
    }
  }
  if (validBeforeMs !== null && !Number.isSafeInteger(validBeforeMs)) {
    return refused('invalid-history');
  }

  // Own reserved attempt is already carried once by own U+P; any other active
  // exposure is a foreign liability and refuses (single-lane contract).
  if (generic.value.unresolved.some((e) => e.attemptId !== context.attemptId)) {
    return refused('unresolved-liability');
  }

  const ownRemaining = checkedAddBigint(own.unallocated, own.pending, 'own.up');
  const combined = checkedAddBigint(settled, ownRemaining, 'headroom.committed');
  if (combined > limit) {
    return refused('insufficient-allowance');
  }
  return ok({ validBeforeMs });
}

async function verifyDispatchPlanHeadroom(
  tx: Transaction,
  plan: UsageAllocationPlanV1,
  dbNowMs: number,
  context: HeadroomContext,
  verifyLegacyFact: TrustedAuthority['verifyLegacyFact'],
): Promise<Result<{ validBeforeMs: number | null }>> {
  let validBeforeMs: number | null = null;
  for (const entry of plan.entries) {
    const headroom = await projectEntryHeadroom(
      tx,
      entry,
      dbNowMs,
      context,
      verifyLegacyFact,
    );
    if (headroom.kind !== 'ok') {
      return headroom;
    }
    if (headroom.value.validBeforeMs !== null) {
      validBeforeMs = minBoundary(validBeforeMs, headroom.value.validBeforeMs);
    }
  }
  return ok({ validBeforeMs });
}

type RecheckedAuthority = Readonly<{
  authority: ResolvedCurrentAuthority;
  bindingExpiresAtMs: number;
}>;

async function recheckCurrentAuthority(
  tx: Transaction,
  operation: typeof inferenceOperation.$inferSelect,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<RecheckedAuthority>> {
  const evidenceResult = await admissionEvidenceFromOperation(tx, operation);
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
  const bindingExpiresAtMs = grantCheck.value.expiresAtMs;
  if (!Number.isSafeInteger(bindingExpiresAtMs)) {
    return refused('invalid-binding');
  }
  return ok({ authority: current.value, bindingExpiresAtMs });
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

function buildPersistedDispatchReceipt(input: {
  reservation: ReservedAttempt;
  operation: typeof inferenceOperation.$inferSelect;
  authority: ResolvedCurrentAuthority;
  dispatchAtMs: number;
  planHash: string;
}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    operationId: input.operation.id,
    attemptId: input.reservation.attemptId,
    ordinal: input.reservation.ordinal,
    dispatchAtMs: input.dispatchAtMs,
    platformRevision: input.authority.platformRevision,
    grantRevision: input.authority.grantRevision,
    planHash: input.planHash,
    routeHash: input.reservation.wire.routeHash,
    wireHash: input.reservation.wire.wireHash,
    wireBytes: input.reservation.wire.wireBytes,
    phase: input.reservation.wire.phase,
    activityId: input.reservation.native.activityId,
    namespaceId: input.reservation.native.namespaceId,
    grantId: input.operation.grantId,
    platformId: input.operation.platformId,
  };
}

function buildMintReceipt(input: {
  reservation: ReservedAttempt;
  dispatchAtMs: number;
  dispatchHash: string;
  platformRevision: number;
  grantRevision: number;
  planHash: string;
}): DispatchReceipt {
  return {
    operationId: input.reservation.operationId,
    attemptId: input.reservation.attemptId,
    native: input.reservation.native,
    wire: input.reservation.wire,
    ordinal: input.reservation.ordinal,
    dispatchAtMs: input.dispatchAtMs,
    dispatchHash: input.dispatchHash,
    platformRevision: input.platformRevision,
    grantRevision: input.grantRevision,
    planHash: input.planHash,
  };
}

async function authorizeDispatchLocked(
  tx: Transaction,
  reservation: ReservedAttempt,
  nowBudget: DispatchNowBudget,
  authority: TrustedAuthority,
  dbNowMs: number,
  monotonicStartMs: number,
): Promise<Result<DispatchReceipt>> {
  const remote = validateRemoteInvokeModel(reservation.native);
  if (remote.kind !== 'ok') {
    return remote;
  }
  const registered = validateRegisteredNativeContext(reservation.native, authority);
  if (registered.kind !== 'ok') {
    return registered;
  }
  if (reservation.wire.routeHash !== authority.route.routeHash) {
    return refused('invalid-binding');
  }
  if (reservation.wire.wireBytes > authority.route.maxWireBytes) {
    return refused('invalid-binding');
  }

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

  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, reservation.operationId))
    .for('update')
    .limit(1);
  if (!operation) {
    return refused('invalid-binding');
  }
  if (operation.state === 'closed') {
    return refused('already-closed');
  }
  if (operation.state !== 'open') {
    return refused('invalid-state');
  }
  if (operation.revision !== reservation.operationRevision) {
    return refused('conflict');
  }
  if (operation.deadline.getTime() <= dbNowMs) {
    return refused('deadline');
  }
  const storedNative = nativeRunFromRow(operation);
  if (!nativeBindingMatches(storedNative, reservation.native)) {
    return refused('invalid-binding');
  }

  const authorityVector = parseAuthorityVector(operation.authorityVector);
  if (authorityVector.kind !== 'ok') {
    return authorityVector;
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

  const [attempt] = await tx
    .select()
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.id, reservation.attemptId),
        eq(inferenceAttempt.operationId, reservation.operationId),
      ),
    )
    .for('update')
    .limit(1);
  if (!attempt) {
    return refused('invalid-binding');
  }
  if (attempt.revision !== reservation.attemptRevision) {
    return refused('conflict');
  }
  if (attempt.state !== 'reserved') {
    return refused('invalid-state');
  }
  if (attempt.ordinal !== reservation.ordinal) {
    return refused('receipt-conflict');
  }
  if (!wireExactMatch(wireFromAttempt(attempt), reservation.wire)) {
    return refused('receipt-conflict');
  }
  if (!bufferEquals(attempt.activityId, encodeOpaqueUtf8(reservation.native.activityId))) {
    return refused('invalid-binding');
  }

  const siblingAttempts = await tx
    .select({ id: inferenceAttempt.id, state: inferenceAttempt.state })
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.operationId, reservation.operationId),
        inArray(inferenceAttempt.state, ['reserved', 'dispatched', 'uncertain']),
      ),
    );
  for (const sibling of siblingAttempts) {
    if (sibling.id !== reservation.attemptId) {
      return refused('already-pending');
    }
  }

  const windows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id))
    .for('update');

  const budgetRemaining = remainingBudgetSufficient(operation, dbNowMs, nowBudget);
  if (budgetRemaining.kind !== 'ok') {
    return budgetRemaining;
  }

  const legacyExposure = await verifyNoLegacyUnresolvedExposure(tx);
  if (legacyExposure.kind !== 'ok') {
    return legacyExposure;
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

  const storedPlan = loadVerifiedPlan(operation);
  if (storedPlan.kind !== 'ok') {
    return storedPlan;
  }

  const classification = buildUsageClassification({
    purpose: operation.purpose,
    accountId: operation.accountId,
    storyId: operation.storyId,
    route: authority.route,
  });
  if (classification.kind !== 'ok') {
    return classification;
  }

  const scopeVector = await readScopePointerVector(
    tx,
    operation.accountId,
    operation.storyId,
  );
  if (scopeVector.kind !== 'ok') {
    return scopeVector;
  }

  const envelopeResult = envelopeForRecipe(
    authority,
    operation.recipeId as 'direct.v1' | 'read-then-result.v1',
  );
  if (envelopeResult.kind !== 'ok') {
    return envelopeResult;
  }

  const livePlan = resolveAllocationPlanFromAuthority({
    classification: classification.value,
    policy: currentAuthority.value.authority.policy,
    grant: {
      id: currentAuthority.value.authority.grantId,
      revision: currentAuthority.value.authority.grantRevision,
    },
    scopeSnapshots: scopeVector.value.snapshots,
    envelope: envelopeResult.value,
  });
  if (livePlan.kind === 'denied') {
    const code: CustodyCode =
      livePlan.code === 'invalid-envelope'
        ? 'invalid-binding'
        : livePlan.code === 'budget-plan-limit'
          ? 'insufficient-allowance'
          : 'authority-drift';
    return refused(code);
  }
  const livePlanHash = computePlanHash(livePlan.plan);
  if (livePlanHash !== operation.planHash) {
    return refused('authority-drift');
  }

  const allocationRows = await tx
    .select()
    .from(inferenceUsageAllocation)
    .where(eq(inferenceUsageAllocation.attemptId, attempt.id))
    .orderBy(asc(inferenceUsageAllocation.scope));

  const correspondence = validateAllocationCorrespondence({
    mode: 'dispatch',
    plan: storedPlan.value,
    operationId: operation.id,
    attemptId: attempt.id,
    attemptDispatchAt: null,
    attemptReservation: correspondenceAttemptReservation(attempt),
    operationPending: correspondenceOperationPending(operation),
    windows: windows as CorrespondenceWindowRow[],
    allocations: allocationRows as CorrespondenceAllocationRow[],
  });
  if (correspondence.kind !== 'ok') {
    return correspondence;
  }

  const activeOperations = await tx
    .select({ id: inferenceOperation.id })
    .from(inferenceOperation)
    .where(inArray(inferenceOperation.state, [...ACTIVE_OPERATION_STATES]))
    .limit(2);
  if (activeOperations.some((row) => row.id !== operation.id)) {
    return refused('conflict');
  }

  const headroom = await verifyDispatchPlanHeadroom(
    tx,
    storedPlan.value,
    dbNowMs,
    { operation, windows, attemptId: attempt.id },
    authority.verifyLegacyFact,
  );
  if (headroom.kind !== 'ok') {
    return headroom;
  }

  let accounting: OperationAccountingState;
  try {
    accounting = applyCommittedDispatch(accountingFromOperation(operation));
  } catch {
    return refused('invalid-state');
  }

  // Last SQL read: final DB instant. Everything below is bounded local work and CAS writes.
  const finalClockMs = await readDatabaseClockMs(tx);
  if (finalClockMs === null || finalClockMs < dbNowMs) {
    return refused('invalid-history');
  }
  const elapsedMs = Math.ceil(performance.now() - monotonicStartMs);
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return refused('invalid-state');
  }
  const finalBudgetRemaining = remainingBudgetSufficient(
    operation,
    finalClockMs,
    {
      ...nowBudget,
      monotonicRemainingMs: nowBudget.monotonicRemainingMs - elapsedMs,
    },
  );
  if (finalBudgetRemaining.kind !== 'ok') {
    return finalBudgetRemaining;
  }
  if (finalClockMs >= currentAuthority.value.bindingExpiresAtMs) {
    return refused('deadline');
  }
  const grantRow = currentAuthority.value.authority.grant;
  if (
    !grantRow.noExpiry &&
    (grantRow.expiresAt === null || !(finalClockMs < Date.parse(grantRow.expiresAt)))
  ) {
    return refused('not-authorized');
  }
  if (finalClockMs >= authority.route.validUntilMs) {
    return refused('authority-drift');
  }
  if (headroom.value.validBeforeMs !== null && finalClockMs >= headroom.value.validBeforeMs) {
    return refused('authority-drift');
  }
  const dispatchAt = new Date(finalClockMs);
  const persistedReceipt = buildPersistedDispatchReceipt({
    reservation,
    operation,
    authority: currentAuthority.value.authority,
    dispatchAtMs: finalClockMs,
    planHash: operation.planHash,
  });
  const dispatchHash = sha256CanonicalJson(persistedReceipt);
  const mintReceipt = buildMintReceipt({
    reservation,
    dispatchAtMs: finalClockMs,
    dispatchHash,
    platformRevision: currentAuthority.value.authority.platformRevision,
    grantRevision: currentAuthority.value.authority.grantRevision,
    planHash: operation.planHash,
  });

  const nextOpRevision = operation.revision + 1;
  const nextAttemptRevision = attempt.revision + 1;
  const partition = accounting.partition;

  const updatedOperation = await tx
    .update(inferenceOperation)
    .set({
      revision: nextOpRevision,
      dispatchedRounds: accounting.dispatchedRounds,
      updatedAt: dispatchAt,
      actualRequests: partition.actual.requests,
      pendingRequests: partition.pending.requests,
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

  const updatedAttempt = await tx
    .update(inferenceAttempt)
    .set({
      state: 'dispatched',
      revision: nextAttemptRevision,
      dispatchAt,
      dispatchReceipt: persistedReceipt,
      dispatchHash,
      updatedAt: dispatchAt,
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

  for (const allocation of allocationRows) {
    const updatedAllocation = await tx
      .update(inferenceUsageAllocation)
      .set({
        state: 'dispatched',
        dispatchAt,
      })
      .where(
        and(
          eq(inferenceUsageAllocation.attemptId, attempt.id),
          eq(inferenceUsageAllocation.scope, allocation.scope),
          eq(inferenceUsageAllocation.scopeKey, allocation.scopeKey),
          eq(inferenceUsageAllocation.budgetId, allocation.budgetId),
          eq(inferenceUsageAllocation.state, 'reserved'),
        ),
      )
      .returning({ attemptId: inferenceUsageAllocation.attemptId });
    expectOneAffected(updatedAllocation.length);
  }

  return ok(mintReceipt);
}

export function createDispatchPort(
  store: CustodyStore,
  permits: PermitsLifecycleBridge,
): DispatchPort {
  const { authority, runLocked } = store;

  return Object.freeze({
    async authorizeDispatch(
      reservation: ReserveHandle,
      nowBudget: DispatchNowBudget,
    ): Promise<Result<DispatchPermit>> {
      const monotonicStartMs = performance.now();
      const taken = permits.takeReservationOnce(reservation);
      if (taken.kind !== 'ok') {
        return taken;
      }

      const locked = await runLocked(
        'authorizeDispatch',
        'dispatch',
        async (tx) => {
          const dbNowMs = await readDatabaseClockMs(tx);
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          return authorizeDispatchLocked(
            tx,
            taken.value,
            nowBudget,
            authority,
            dbNowMs,
            monotonicStartMs,
          );
        },
      );

      if (locked.kind === 'unknown') {
        return locked;
      }
      if (locked.kind !== 'ok') {
        return locked;
      }
      if (locked.value.kind !== 'ok') {
        return locked.value;
      }
      return ok(permits.mintDispatchPermit(locked.value.value));
    },
  });
}
