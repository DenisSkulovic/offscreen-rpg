import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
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
  UsageClassificationV1,
} from '@offscreen/usage-policy/budget-policy';
import {
  containsDispatch,
  periodAt,
} from '@offscreen/usage-policy/budget-policy';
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
import { definitionStableBudgetKey } from './history.js';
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
const MAX_HISTORY_CANDIDATES = 10_000;
const CANDIDATE_FETCH_LIMIT = MAX_HISTORY_CANDIDATES + 1;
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

async function projectEntryHistoricalUsage(
  tx: Transaction,
  entry: UsageAllocationPlanEntryV1,
  classification: UsageClassificationV1,
  dbNowMs: number,
  excludeAttemptId: string,
  verifyLegacyFact: TrustedAuthority['verifyLegacyFact'],
): Promise<Result<void>> {
  const limit = parseCanonicalUnsignedDecimal(entry.limit);
  const policyDefinition = buildWindowDefinition(entry);
  const stableKey = definitionStableBudgetKey(
    policyDefinition as Parameters<typeof definitionStableBudgetKey>[0],
  );

  const period = periodAt(entry.window, dbNowMs);
  let settled = 0n;
  let unresolved = 0n;
  const seen = new Set<string>();

  const legacyRows = await tx
    .select()
    .from(storytellerAttempt)
    .where(
      entry.scope === 'platform'
        ? sql`true`
        : entry.scope === 'account'
          ? eq(storytellerAttempt.accountId, entry.scopeKey)
          : or(
              eq(storytellerAttempt.storyId, entry.scopeKey),
              isNull(storytellerAttempt.storyId),
            ),
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (legacyRows.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  for (const row of legacyRows) {
    if (
      row.state === 'reserved' ||
      row.state === 'dispatched' ||
      row.state === 'uncertain'
    ) {
      return refused('unresolved-liability');
    }
    if (row.state !== 'settled') {
      continue;
    }
    const dispatchAtMs = row.dispatchedAt?.getTime() ?? null;
    if (dispatchAtMs === null || !Number.isSafeInteger(dispatchAtMs)) {
      return refused('invalid-history');
    }
    const verification = await verifyLegacyFact({
      legacyAttemptId: row.id,
      originalRowDigest: '',
      classification,
      dispatchAtMs,
      actual: {
        requests: '1',
        input_tokens: String(row.promptTokens ?? 0),
        generated_tokens: String(row.completionTokens ?? 0),
        microusd: String(row.chargedMicrousd ?? 0),
        background_jobs: '0',
      },
      provenanceDigest: '',
      issuer: row.providerId,
      externalGenerationId: null,
    });
    if (verification.kind === 'unproved') {
      return refused('invalid-history');
    }
    if (!containsDispatch(entry.window, period, dispatchAtMs, dbNowMs)) {
      continue;
    }
    let quantity: bigint;
    switch (entry.metric) {
      case 'requests':
        quantity = 1n;
        break;
      case 'input_tokens':
        quantity = BigInt(row.promptTokens ?? 0);
        break;
      case 'generated_tokens':
        quantity = BigInt(row.completionTokens ?? 0);
        break;
      case 'microusd':
        quantity = row.chargedMicrousd ?? 0n;
        break;
      case 'background_jobs':
        quantity = 0n;
        break;
      default:
        return refused('invalid-history');
    }
    const attemptKey = `${row.id}\u0000${stableKey}`;
    if (seen.has(attemptKey)) {
      return refused('conflict');
    }
    seen.add(attemptKey);
    settled = checkedAddBigint(settled, quantity, 'settled');
  }

  const attemptRows = await tx
    .select({
      attempt: inferenceAttempt,
      operation: inferenceOperation,
    })
    .from(inferenceAttempt)
    .innerJoin(
      inferenceOperation,
      eq(inferenceAttempt.operationId, inferenceOperation.id),
    )
    .where(
      entry.scope === 'platform'
        ? sql`true`
        : entry.scope === 'account'
          ? eq(inferenceOperation.accountId, entry.scopeKey)
          : or(
              eq(inferenceOperation.storyId, entry.scopeKey),
              isNull(inferenceOperation.storyId),
            ),
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (attemptRows.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  for (const { attempt } of attemptRows) {
    if (
      attempt.state === 'reserved' ||
      attempt.state === 'dispatched' ||
      attempt.state === 'uncertain'
    ) {
      if (attempt.id === excludeAttemptId) {
        continue;
      }
      let quantity: bigint;
      switch (entry.metric) {
        case 'requests':
          quantity = 1n;
          break;
        case 'input_tokens':
          quantity = attempt.reservationInputTokens;
          break;
        case 'generated_tokens':
          quantity = attempt.reservationGeneratedTokens;
          break;
        case 'microusd':
          quantity = attempt.reservationMicrousd;
          break;
        case 'background_jobs':
          quantity = attempt.reservationBackgroundJobs;
          break;
        default:
          return refused('invalid-history');
      }
      const attemptKey = `${attempt.id}\u0000${stableKey}`;
      if (seen.has(attemptKey)) {
        return refused('conflict');
      }
      seen.add(attemptKey);
      unresolved = checkedAddBigint(unresolved, quantity, 'unresolved');
      continue;
    }
    if (attempt.state !== 'settled') {
      continue;
    }
    const dispatchAtMs = attempt.dispatchAt?.getTime() ?? null;
    if (dispatchAtMs === null || !Number.isSafeInteger(dispatchAtMs)) {
      return refused('invalid-history');
    }
    if (!containsDispatch(entry.window, period, dispatchAtMs, dbNowMs)) {
      continue;
    }
    let quantity: bigint | null = null;
    switch (entry.metric) {
      case 'requests':
        quantity = attempt.actualRequests ?? null;
        break;
      case 'input_tokens':
        quantity = attempt.actualInputTokens ?? null;
        break;
      case 'generated_tokens':
        quantity = attempt.actualGeneratedTokens ?? null;
        break;
      case 'microusd':
        quantity = attempt.actualMicrousd ?? null;
        break;
      case 'background_jobs':
        quantity = attempt.actualBackgroundJobs ?? null;
        break;
      default:
        return refused('invalid-history');
    }
    if (quantity === null) {
      return refused('invalid-history');
    }
    const attemptKey = `${attempt.id}\u0000${stableKey}`;
    if (seen.has(attemptKey)) {
      return refused('conflict');
    }
    seen.add(attemptKey);
    settled = checkedAddBigint(settled, quantity, 'settled');
  }

  const entryReserve = parseCanonicalUnsignedDecimal(entry.reservedQuantity);
  const combined = checkedAddBigint(
    checkedAddBigint(settled, unresolved, 'headroom.unresolved'),
    entryReserve,
    'headroom.entry',
  );
  if (combined > limit) {
    return refused('insufficient-allowance');
  }
  return ok(undefined);
}

async function verifyDispatchPlanHeadroom(
  tx: Transaction,
  plan: UsageAllocationPlanV1,
  classification: UsageClassificationV1,
  dbNowMs: number,
  excludeAttemptId: string,
  verifyLegacyFact: TrustedAuthority['verifyLegacyFact'],
): Promise<Result<void>> {
  for (const entry of plan.entries) {
    const headroom = await projectEntryHistoricalUsage(
      tx,
      entry,
      classification,
      dbNowMs,
      excludeAttemptId,
      verifyLegacyFact,
    );
    if (headroom.kind !== 'ok') {
      return headroom;
    }
  }
  return ok(undefined);
}

async function recheckCurrentAuthority(
  tx: Transaction,
  operation: typeof inferenceOperation.$inferSelect,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<ResolvedCurrentAuthority>> {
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
  return current;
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
    policy: currentAuthority.value.policy,
    grant: {
      id: currentAuthority.value.grantId,
      revision: currentAuthority.value.grantRevision,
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

  const headroom = await verifyDispatchPlanHeadroom(
    tx,
    storedPlan.value,
    classification.value,
    dbNowMs,
    reservation.attemptId,
    authority.verifyLegacyFact,
  );
  if (headroom.kind !== 'ok') {
    return headroom;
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

  let accounting: OperationAccountingState;
  try {
    accounting = applyCommittedDispatch(accountingFromOperation(operation));
  } catch {
    return refused('invalid-state');
  }

  const dispatchAt = new Date(dbNowMs);
  const persistedReceipt = buildPersistedDispatchReceipt({
    reservation,
    operation,
    authority: currentAuthority.value,
    dispatchAtMs: dbNowMs,
    planHash: operation.planHash,
  });
  const dispatchHash = sha256CanonicalJson(persistedReceipt);
  const mintReceipt = buildMintReceipt({
    reservation,
    dispatchAtMs: dbNowMs,
    dispatchHash,
    platformRevision: currentAuthority.value.platformRevision,
    grantRevision: currentAuthority.value.grantRevision,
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
      const taken = permits.takeReservationOnce(reservation);
      if (taken.kind !== 'ok') {
        return taken;
      }

      const locked = await runLocked(
        'authorizeDispatch',
        'dispatch',
        async (tx) => {
          const dbNowMs = await readDbNowMs(tx);
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          return authorizeDispatchLocked(
            tx,
            taken.value,
            nowBudget,
            authority,
            dbNowMs,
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
