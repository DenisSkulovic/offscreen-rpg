import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import {
  containsDispatch,
  periodAt,
  type UsageAllocationPlanEntryV1,
  type UsageAllocationPlanV1,
  type UsageClassificationV1,
} from '@offscreen/usage-policy/budget-policy';
import type { MetricVectorV1 } from '@offscreen/usage-policy/budget-policy';
import {
  definitionStableBudgetKey,
} from './history.js';
import {
  E1_SOURCE_DIGEST,
  buildUsageClassification,
  computePlanHash,
  parseOperationEnvelope,
  readGrantBindingForVerification,
  readScopePointerVector,
  resolveAllocationPlanFromAuthority,
  resolveCurrentAuthority,
  verifyAdmissionAgainstAuthority,
  verifyStoryMembership,
  type ResolvedCurrentAuthority,
  type ScopePointerVector,
} from './authority.js';
import {
  initializeWindowProjection,
  openOperationEnvelope,
  type MetricVectorBigint,
  type OperationAccountingState,
} from './accounting.js';
import type {
  AdmissionEvidence,
  CustodyCode,
  NativeRunBinding,
  OperationIntent,
  Result,
  TrustedAuthority,
} from './contracts.js';
import {
  checkedAddBigint,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from './encoding.js';
import { inferencePaidLane } from './schema/authority.js';
import { inferenceOperationWindow } from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';
import type { CustodyStore } from './storage.js';

const OPEN_DEADLINE_MAX_MS = 150_000;
const ACTIVE_OPERATION_STATES = ['open', 'held', 'uncertain'] as const;
const UNRESOLVED_LEGACY_STATES = ['reserved', 'dispatched', 'uncertain'] as const;
const MAX_HISTORY_CANDIDATES = 10_000;
const CANDIDATE_FETCH_LIMIT = MAX_HISTORY_CANDIDATES + 1;

export type OpenOperationReceipt = Readonly<{
  operationId: string;
  revision: number;
  planHash: string;
  authorityVectorHash: string;
  sourceDigest: typeof E1_SOURCE_DIGEST;
  deadlineMs: number;
  dbNowMs: number;
}>;

type ImmutableOpenSnapshot = Readonly<{
  intent: OperationIntent;
  evidence: AdmissionEvidence;
  envelope: MetricVectorV1;
  plan: UsageAllocationPlanV1;
  planHash: string;
  authorityVector: Readonly<{
    schemaVersion: 1;
    scopes: readonly {
      scope: string;
      scopeKey: string;
      revision: number;
      snapshotHash: string;
    }[];
    sourceDigest: typeof E1_SOURCE_DIGEST;
  }>;
  authorityVectorHash: string;
  authority: ResolvedCurrentAuthority;
  accounting: OperationAccountingState;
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

function bufferEquals(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && left.equals(right);
}

function nativeBindingMatches(
  stored: Readonly<{
    namespaceId: string;
    namespaceName: Buffer;
    workflowId: Buffer;
    runNativeId: Buffer;
    workflowType: Buffer;
    taskQueue: Buffer;
  }>,
  native: NativeRunBinding,
): boolean {
  return (
    stored.namespaceId === native.namespaceId &&
    bufferEquals(stored.namespaceName, encodeOpaqueUtf8(native.namespaceName)) &&
    bufferEquals(stored.workflowId, encodeOpaqueUtf8(native.workflowId)) &&
    bufferEquals(stored.runNativeId, encodeOpaqueUtf8(native.runNativeId)) &&
    bufferEquals(stored.workflowType, encodeOpaqueUtf8(native.workflowType)) &&
    bufferEquals(stored.taskQueue, encodeOpaqueUtf8(native.taskQueue))
  );
}

function recipeRoundCount(recipeId: OperationIntent['recipeId']): number {
  return recipeId === 'read-then-result.v1' ? 2 : 1;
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
    const [legacyClock] = await tx
      .select({ now: sql<Date>`clock_timestamp()` })
      .from(storytellerAttempt)
      .limit(1);
    if (!legacyClock) {
      return Date.now();
    }
    const ms = legacyClock.now.getTime();
    return Number.isSafeInteger(ms) ? ms : null;
  }
  const ms = clock.now.getTime();
  return Number.isSafeInteger(ms) ? ms : null;
}

function envelopeForRecipe(
  authority: TrustedAuthority,
  recipeId: AdmissionEvidence['recipeId'],
): Result<MetricVectorV1> {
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

async function computeKnownReservedMicrousd(
  tx: Transaction,
): Promise<Result<bigint>> {
  const activeOps = await tx
    .select({
      unallocatedMicrousd: inferenceOperation.unallocatedMicrousd,
      pendingMicrousd: inferenceOperation.pendingMicrousd,
    })
    .from(inferenceOperation)
    .where(
      inArray(inferenceOperation.state, [...ACTIVE_OPERATION_STATES]),
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (activeOps.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  let total = 0n;
  for (const row of activeOps) {
  total = checkedAddBigint(
      total,
      checkedAddBigint(row.unallocatedMicrousd, row.pendingMicrousd, 'row.pending'),
      'knownReserved',
    );
  }
  return ok(total);
}

async function projectEntryHistoricalUsage(
  tx: Transaction,
  entry: UsageAllocationPlanEntryV1,
  classification: UsageClassificationV1,
  dbNowMs: number,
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
    if (attempt.state === 'reserved' || attempt.state === 'dispatched' || attempt.state === 'uncertain') {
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

async function verifyPlanHeadroom(
  tx: Transaction,
  plan: UsageAllocationPlanV1,
  classification: UsageClassificationV1,
  dbNowMs: number,
  verifyLegacyFact: TrustedAuthority['verifyLegacyFact'],
): Promise<Result<void>> {
  for (const entry of plan.entries) {
    const headroom = await projectEntryHistoricalUsage(
      tx,
      entry,
      classification,
      dbNowMs,
      verifyLegacyFact,
    );
    if (headroom.kind !== 'ok') {
      return headroom;
    }
  }
  return ok(undefined);
}

function buildImmutableOpenSnapshot(input: {
  intent: OperationIntent;
  evidence: AdmissionEvidence;
  authority: ResolvedCurrentAuthority;
  scopeVector: ScopePointerVector;
  plan: UsageAllocationPlanV1;
  envelope: MetricVectorV1;
}): Result<ImmutableOpenSnapshot> {
  const authorityVector = {
    schemaVersion: 1 as const,
    scopes: input.scopeVector.snapshots.map((snapshot) => ({
      scope: snapshot.scope,
      scopeKey: snapshot.scopeKey,
      revision: snapshot.revision,
      snapshotHash: sha256CanonicalJson(snapshot),
    })),
    sourceDigest: E1_SOURCE_DIGEST,
  };
  const authorityVectorHash = sha256CanonicalJson(authorityVector);
  const planHash = computePlanHash(input.plan);
  const accounting = openOperationEnvelope(input.envelope);
  return ok({
    intent: input.intent,
    evidence: input.evidence,
    envelope: input.envelope,
    plan: input.plan,
    planHash,
    authorityVector,
    authorityVectorHash,
    authority: input.authority,
    accounting,
  });
}

function buildOpenReceipt(
  operationId: string,
  revision: number,
  snapshot: ImmutableOpenSnapshot,
  dbNowMs: number,
): OpenOperationReceipt {
  return {
    operationId,
    revision,
    planHash: snapshot.planHash,
    authorityVectorHash: snapshot.authorityVectorHash,
    sourceDigest: E1_SOURCE_DIGEST,
    deadlineMs: snapshot.intent.deadlineMs,
    dbNowMs,
  };
}

function operationMatchesImmutableSnapshot(
  row: typeof inferenceOperation.$inferSelect,
  snapshot: ImmutableOpenSnapshot,
  route: TrustedAuthority['route'],
): boolean {
  const intent = snapshot.intent;
  const authority = snapshot.authority;
  const partition = snapshot.accounting.partition;
  if (
    row.accountId !== intent.accountId ||
    row.runId !== intent.runId ||
    row.ownerId !== intent.ownerId ||
    row.grantId !== intent.grantId ||
    row.grantRevision !== authority.grantRevision ||
    row.storyId !== intent.storyId ||
    row.purpose !== intent.purpose ||
    row.recipeId !== intent.recipeId ||
    row.routeId !== route.routeId ||
    row.routeRevision !== route.routeRevision ||
    row.priceVersion !== route.priceVersion ||
    row.routeHash !== route.routeHash ||
    row.platformId !== authority.platformId ||
    row.platformRevision !== authority.platformRevision
  ) {
    return false;
  }
  if (
    row.envelopeRequests !== partition.envelope.requests ||
    row.unallocatedRequests !== partition.unallocated.requests ||
    row.pendingRequests !== partition.pending.requests ||
    row.actualRequests !== partition.actual.requests ||
    row.envelopeInputTokens !== partition.envelope.input_tokens ||
    row.unallocatedInputTokens !== partition.unallocated.input_tokens ||
    row.pendingInputTokens !== partition.pending.input_tokens ||
    row.actualInputTokens !== partition.actual.input_tokens ||
    row.envelopeGeneratedTokens !== partition.envelope.generated_tokens ||
    row.unallocatedGeneratedTokens !== partition.unallocated.generated_tokens ||
    row.pendingGeneratedTokens !== partition.pending.generated_tokens ||
    row.actualGeneratedTokens !== partition.actual.generated_tokens ||
    row.envelopeBackgroundJobs !== partition.envelope.background_jobs ||
    row.unallocatedBackgroundJobs !== partition.unallocated.background_jobs ||
    row.pendingBackgroundJobs !== partition.pending.background_jobs ||
    row.actualBackgroundJobs !== partition.actual.background_jobs ||
    row.envelopeMicrousd !== partition.envelope.microusd ||
    row.unallocatedMicrousd !== partition.unallocated.microusd ||
    row.pendingMicrousd !== partition.pending.microusd ||
    row.actualMicrousd !== partition.actual.microusd
  ) {
    return false;
  }
  return (
    row.admissionHash === intent.admissionHash &&
    row.planHash === snapshot.planHash &&
    sha256CanonicalJson(row.authorityVector) === snapshot.authorityVectorHash &&
    nativeBindingMatches(row, intent.native) &&
    row.deadline.getTime() === intent.deadlineMs
  );
}

async function prepareOpenSnapshot(
  tx: Transaction,
  intent: OperationIntent,
  evidence: AdmissionEvidence,
  trusted: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<ImmutableOpenSnapshot>> {
  if (trusted.role !== 'runtime') {
    return refused('not-authorized');
  }
  if (evidence.admissionHash !== intent.admissionHash) {
    return refused('invalid-binding');
  }
  if (
    evidence.native.namespaceId !== trusted.target.namespaceId ||
    evidence.native.namespaceName !== trusted.target.namespaceName
  ) {
    return refused('invalid-binding');
  }
  if (
    evidence.native.namespaceId !== intent.native.namespaceId ||
    evidence.native.namespaceName !== intent.native.namespaceName ||
    evidence.native.workflowId !== intent.native.workflowId ||
    evidence.native.runNativeId !== intent.native.runNativeId ||
    evidence.native.workflowType !== intent.native.workflowType ||
    evidence.native.taskQueue !== intent.native.taskQueue
  ) {
    return refused('invalid-binding');
  }
  if (intent.deadlineMs <= dbNowMs || intent.deadlineMs > dbNowMs + OPEN_DEADLINE_MAX_MS) {
    return refused('deadline');
  }

  if (evidence.recipeId !== intent.recipeId) {
    return refused('invalid-binding');
  }
  const envelopeResult = envelopeForRecipe(trusted, evidence.recipeId);
  if (envelopeResult.kind !== 'ok') {
    return envelopeResult;
  }

  const authorityResult = await resolveCurrentAuthority(tx, {
    grantId: intent.grantId,
    ownerId: intent.ownerId,
    accountId: intent.accountId,
    runId: intent.runId,
    route: trusted.route,
    dbNow: new Date(dbNowMs),
  });
  if (authorityResult.kind !== 'ok') {
    return authorityResult;
  }

  const admissionCheck = verifyAdmissionAgainstAuthority({
    intent,
    evidence,
    authority: authorityResult.value,
    route: trusted.route,
  });
  if (admissionCheck.kind !== 'ok') {
    return admissionCheck;
  }

  const storyCheck = await verifyStoryMembership(tx, intent.storyId, intent.ownerId);
  if (storyCheck.kind !== 'ok') {
    return storyCheck;
  }

  const grantCheck = await readGrantBindingForVerification(
    tx,
    intent.operationId,
    evidence,
    trusted.route,
    trusted.target,
    new Date(dbNowMs),
  );
  if (grantCheck.kind !== 'ok') {
    return grantCheck;
  }

  const scopeVector = await readScopePointerVector(
    tx,
    intent.accountId,
    intent.storyId,
  );
  if (scopeVector.kind !== 'ok') {
    return scopeVector;
  }

  const classificationResult = buildUsageClassification({
    purpose: intent.purpose,
    accountId: intent.accountId,
    storyId: intent.storyId,
    route: trusted.route,
  });
  if (classificationResult.kind !== 'ok') {
    return classificationResult;
  }

  const planResult = resolveAllocationPlanFromAuthority({
    classification: classificationResult.value,
    policy: authorityResult.value.policy,
    grant: {
      id: authorityResult.value.grantId,
      revision: authorityResult.value.grantRevision,
    },
    scopeSnapshots: scopeVector.value.snapshots,
    envelope: envelopeResult.value,
  });
  if (planResult.kind === 'denied') {
    const code: CustodyCode =
      planResult.code === 'invalid-envelope'
        ? 'invalid-binding'
        : planResult.code === 'budget-plan-limit'
          ? 'insufficient-allowance'
          : 'authority-drift';
    return refused(code);
  }

  const headroom = await verifyPlanHeadroom(
    tx,
    planResult.plan,
    classificationResult.value,
    dbNowMs,
    trusted.verifyLegacyFact,
  );
  if (headroom.kind !== 'ok') {
    return headroom;
  }

  return buildImmutableOpenSnapshot({
    intent,
    evidence,
    authority: authorityResult.value,
    scopeVector: scopeVector.value,
    plan: planResult.plan,
    envelope: envelopeResult.value,
  });
}

async function executeOpenOperation(
  tx: Transaction,
  snapshot: ImmutableOpenSnapshot,
  trusted: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<OpenOperationReceipt>> {
  const fixture = trusted.fixtureActivation;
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

  const legacyExposure = await verifyNoLegacyUnresolvedExposure(tx);
  if (legacyExposure.kind !== 'ok') {
    return legacyExposure;
  }

  const activeOps = await tx
    .select()
    .from(inferenceOperation)
    .where(inArray(inferenceOperation.state, [...ACTIVE_OPERATION_STATES]))
    .for('update')
    .limit(2);
  if (activeOps.length > 1) {
    return refused('conflict');
  }
  if (activeOps.length === 1 && activeOps[0]!.id !== snapshot.intent.operationId) {
    return refused('conflict');
  }

  const [existingByNative] = await tx
    .select({ id: inferenceOperation.id })
    .from(inferenceOperation)
    .where(
      and(
        eq(inferenceOperation.namespaceId, snapshot.intent.native.namespaceId),
        eq(inferenceOperation.workflowId, encodeOpaqueUtf8(snapshot.intent.native.workflowId)),
        eq(inferenceOperation.runNativeId, encodeOpaqueUtf8(snapshot.intent.native.runNativeId)),
      ),
    )
    .limit(1);
  if (existingByNative && existingByNative.id !== snapshot.intent.operationId) {
    return refused('conflict');
  }

  const [existing] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, snapshot.intent.operationId))
    .limit(1);

  if (existing) {
    if (existing.state !== 'open') {
      return refused('invalid-state');
    }
    if (!operationMatchesImmutableSnapshot(existing, snapshot, trusted.route)) {
      return refused('receipt-conflict');
    }
    return ok(
      buildOpenReceipt(
        existing.id,
        existing.revision,
        snapshot,
        dbNowMs,
      ),
    );
  }

  const envelopeMoney = snapshot.accounting.partition.envelope.microusd;

  const [account] = await tx
    .select()
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, snapshot.intent.accountId))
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
        eq(storytellerRun.id, snapshot.intent.runId),
        eq(storytellerRun.accountId, snapshot.intent.accountId),
      ),
    )
    .for('update')
    .limit(1);
  if (!run || !run.enabled) {
    return refused('stopped');
  }

  const knownReserved = await computeKnownReservedMicrousd(tx);
  if (knownReserved.kind !== 'ok') {
    return knownReserved;
  }
  if (account.reservedMicrousd !== knownReserved.value || run.reservedMicrousd !== knownReserved.value) {
    return refused('conflict');
  }

  const rounds = recipeRoundCount(snapshot.intent.recipeId);
  const envelopeRequests = snapshot.accounting.partition.envelope.requests;
  if (envelopeRequests < BigInt(rounds)) {
    return refused('insufficient-allowance');
  }
  if (run.maxAttempts - run.admittedAttempts < rounds) {
    return refused('insufficient-allowance');
  }

  const nextAccountReserved = checkedAddBigint(
    account.reservedMicrousd,
    envelopeMoney,
    'account.reserved',
  );
  const nextRunReserved = checkedAddBigint(
    run.reservedMicrousd,
    envelopeMoney,
    'run.reserved',
  );
  if (
    nextAccountReserved > account.limitMicrousd ||
    nextRunReserved > run.limitMicrousd
  ) {
    return refused('insufficient-allowance');
  }
  const nextAccountSettledReserved = checkedAddBigint(
    account.settledMicrousd,
    nextAccountReserved,
    'account.total',
  );
  const nextRunSettledReserved = checkedAddBigint(
    run.settledMicrousd,
    nextRunReserved,
    'run.total',
  );
  if (
    nextAccountSettledReserved > account.limitMicrousd ||
    nextRunSettledReserved > run.limitMicrousd
  ) {
    return refused('insufficient-allowance');
  }

  const partition = snapshot.accounting.partition;
  const inserted = await tx
    .insert(inferenceOperation)
    .values({
      id: snapshot.intent.operationId,
      accountId: snapshot.intent.accountId,
      runId: snapshot.intent.runId,
      ownerId: snapshot.intent.ownerId,
      grantId: snapshot.intent.grantId,
      grantRevision: snapshot.authority.grantRevision,
      storyId: snapshot.intent.storyId,
      purpose: snapshot.intent.purpose,
      recipeId:
        snapshot.intent.recipeId === 'read-then-result.v1'
          ? 'read-then-result.v1'
          : 'direct.v1',
      namespaceId: snapshot.intent.native.namespaceId,
      namespaceName: encodeOpaqueUtf8(snapshot.intent.native.namespaceName),
      workflowId: encodeOpaqueUtf8(snapshot.intent.native.workflowId),
      runNativeId: encodeOpaqueUtf8(snapshot.intent.native.runNativeId),
      workflowType: encodeOpaqueUtf8(snapshot.intent.native.workflowType),
      taskQueue: encodeOpaqueUtf8(snapshot.intent.native.taskQueue),
      routeId: trusted.route.routeId,
      routeRevision: trusted.route.routeRevision,
      priceVersion: trusted.route.priceVersion,
      routeHash: trusted.route.routeHash,
      admissionHash: snapshot.intent.admissionHash,
      planHash: snapshot.planHash,
      plan: snapshot.plan,
      authorityVector: snapshot.authorityVector,
      platformId: snapshot.authority.platformId,
      platformRevision: snapshot.authority.platformRevision,
      deadline: new Date(snapshot.intent.deadlineMs),
      state: 'open',
      revision: 1,
      admittedAttempts: 0,
      dispatchedRounds: 0,
      envelopeRequests: partition.envelope.requests,
      unallocatedRequests: partition.unallocated.requests,
      pendingRequests: partition.pending.requests,
      actualRequests: partition.actual.requests,
      envelopeInputTokens: partition.envelope.input_tokens,
      unallocatedInputTokens: partition.unallocated.input_tokens,
      pendingInputTokens: partition.pending.input_tokens,
      actualInputTokens: partition.actual.input_tokens,
      envelopeGeneratedTokens: partition.envelope.generated_tokens,
      unallocatedGeneratedTokens: partition.unallocated.generated_tokens,
      pendingGeneratedTokens: partition.pending.generated_tokens,
      actualGeneratedTokens: partition.actual.generated_tokens,
      envelopeBackgroundJobs: partition.envelope.background_jobs,
      unallocatedBackgroundJobs: partition.unallocated.background_jobs,
      pendingBackgroundJobs: partition.pending.background_jobs,
      actualBackgroundJobs: partition.actual.background_jobs,
      envelopeMicrousd: partition.envelope.microusd,
      unallocatedMicrousd: partition.unallocated.microusd,
      pendingMicrousd: partition.pending.microusd,
      actualMicrousd: partition.actual.microusd,
    })
    .returning({ id: inferenceOperation.id });
  expectOneAffected(inserted.length);

  for (const entry of snapshot.plan.entries) {
    const quantity = parseCanonicalUnsignedDecimal(entry.reservedQuantity);
    const window = initializeWindowProjection(quantity);
    const definition = buildWindowDefinition(entry);
    const definitionHash = sha256CanonicalJson(definition);
    const insertedWindow = await tx
      .insert(inferenceOperationWindow)
      .values({
        operationId: snapshot.intent.operationId,
        scope: entry.scope,
        scopeKey: entry.scopeKey,
        budgetId: entry.budgetId,
        definitionRevision: entry.definitionRevision,
        metric: entry.metric,
        metricVersion: 1,
        unit: entry.unit,
        definition,
        definitionHash,
        envelopeQuantity: window.envelopeQuantity,
        unallocatedQuantity: window.unallocatedQuantity,
        pendingQuantity: window.pendingQuantity,
        actualQuantity: window.actualQuantity,
        releasedQuantity: window.releasedQuantity,
        revision: 1,
      })
      .returning({ operationId: inferenceOperationWindow.operationId });
    expectOneAffected(insertedWindow.length);
  }

  const updatedAccount = await tx
    .update(storytellerFunding)
    .set({ reservedMicrousd: nextAccountReserved })
    .where(eq(storytellerFunding.id, account.id))
    .returning({ id: storytellerFunding.id });
  expectOneAffected(updatedAccount.length);

  const updatedRun = await tx
    .update(storytellerRun)
    .set({ reservedMicrousd: nextRunReserved })
    .where(
      and(
        eq(storytellerRun.id, run.id),
        eq(storytellerRun.accountId, run.accountId),
      ),
    )
    .returning({ id: storytellerRun.id });
  expectOneAffected(updatedRun.length);

  return ok(
    buildOpenReceipt(snapshot.intent.operationId, 1, snapshot, dbNowMs),
  );
}

export function createAdmissionPort(store: CustodyStore) {
  const { authority, runLocked } = store;
  return Object.freeze({
    async openOperation(
      intent: OperationIntent,
      evidence: AdmissionEvidence,
    ): Promise<Result<OpenOperationReceipt>> {
      const locked = await runLocked(
        'openOperation',
        'admission',
        async (tx) => {
          const dbNowMs = await readDbNowMs(tx);
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          const snapshot = await prepareOpenSnapshot(
            tx,
            intent,
            evidence,
            authority,
            dbNowMs,
          );
          if (snapshot.kind !== 'ok') {
            return snapshot;
          }
          return executeOpenOperation(tx, snapshot.value, authority, dbNowMs);
        },
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },
  });
}
