import { and, asc, eq, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type { UsageAllocationPlanV1 } from '@offscreen/usage-policy/budget-policy';
import {
  correspondenceAttemptReservation,
  correspondenceOperationPending,
  validateAllocationCorrespondence,
  type CorrespondenceAllocationRow,
  type CorrespondenceWindowRow,
} from './allocation-correspondence.js';
import { computePlanHash } from './authority.js';
import {
  precomputeKnownSettlement,
  settleKnownConsumption,
  settleWindowProjection,
  type EnvelopePartition,
  type MetricVectorBigint,
  type OperationAccountingState,
  type WindowProjectionQuantity,
} from './accounting.js';
import type {
  CustodyCode,
  KnownFacts,
  KnownUsage,
  ObservationEvidence,
  PartialFacts,
  ProviderObservation,
  Result,
  StoredResult,
  TrustedAuthority,
} from './contracts.js';
import {
  assertJsonEncodable,
  canonicalJsonUtf8,
  checkedAddBigint,
  checkedSubBigint,
  MAX_FACT_OR_RESULT_JSON_BYTES,
  MAX_STATIC_CODE_BYTES,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from './encoding.js';
import {
  establishGenerationClaimInTransaction,
  externalGenerationIdFromRow,
  mergeAndPersistAttemptPartialInTransaction,
  verifyExclusiveClaimForSettledReplay,
  type ClaimAttemptMutation,
  type ClaimObservationInput,
  type ClaimOwner,
} from './generation-claims.js';
import { dispatchPermitIdentityMatches } from './dispatch-identity.js';
import {
  decideSettledReplay,
  factsDigestForObservation,
  isTerminalSettledAttempt,
  parseSettlementReceiptV1,
  settledReplayIdentityMatches,
  settledReplayReturnsStoredFailure,
  storedDeliveredResultMatchesObservation,
  validateAndDetachObservationForSettlement,
  validateDeliveredResult,
  validateKnownUsage,
  validateStoredTerminalCommitment,
} from './observation-validation.js';
import type { DispatchReceipt } from './permits.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';
import { inferencePaidLane } from './schema/authority.js';
import type { CustodyStore } from './storage.js';

const OBSERVATION_DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const WIRE_HASH_PATTERN = /^[a-f0-9]{64}$/;
export type FinishAttemptOutcome =
  | Readonly<{ outcome: 'delivered'; result: StoredResult }>
  | Readonly<{
      outcome: 'failed-known-usage' | 'uncertain';
      code: string;
    }>;

export type SettlementPort = Readonly<{
  finishAttempt: (
    permitReceipt: DispatchReceipt,
    observation: ProviderObservation,
    evidence: ObservationEvidence,
  ) => Promise<Result<FinishAttemptOutcome>>;
}>;

function refused<T = never>(code: CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

function freezeResult(result: StoredResult): StoredResult {
  return Object.freeze({
    ...result,
    usage: Object.freeze({ ...result.usage }),
    content: Object.freeze(
      result.content.map((item) => Object.freeze({ ...item })),
    ) as StoredResult['content'],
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

function boundedFailureCode(code: string): string | null {
  const buffer = Buffer.from(code, 'utf8');
  if (buffer.length === 0 || buffer.length > 100) {
    return null;
  }
  return code;
}

function partialFromKnownFacts(facts: KnownFacts): PartialFacts {
  return Object.freeze({
    issuer: facts.issuer,
    externalGenerationId: facts.externalGenerationId,
    reportedModel: facts.reportedModel,
    reportedProvider: facts.reportedProvider,
    inputTokens: facts.inputTokens,
    generatedTokens: facts.generatedTokens,
    totalTokens: facts.totalTokens,
    reasoningTokens: facts.reasoningTokens,
    cachedRead: facts.cachedRead,
    cachedWrite: facts.cachedWrite,
    costLexeme: facts.costLexeme,
    chargedMicrousd: facts.chargedMicrousd,
    calculatedMicrousd: facts.calculatedMicrousd,
  });
}

function partialFromObservation(observation: ProviderObservation): PartialFacts {
  if (observation.kind === 'unknown') {
    return observation.partial;
  }
  return partialFromKnownFacts(observation.facts);
}

function claimIssuerAndId(
  observation: ProviderObservation,
): Readonly<{ issuer: string; externalGenerationId: string }> | null {
  if (observation.kind === 'unknown') {
    if (observation.externalGenerationId === null) {
      return null;
    }
    return {
      issuer: observation.issuer,
      externalGenerationId: observation.externalGenerationId,
    };
  }
  return {
    issuer: observation.facts.issuer,
    externalGenerationId: observation.facts.externalGenerationId,
  };
}

function consumptionFromKnownUsage(usage: KnownUsage): MetricVectorBigint {
  return {
    requests: 0n,
    input_tokens: BigInt(usage.inputTokens),
    generated_tokens: BigInt(usage.generatedTokens),
    microusd: parseCanonicalUnsignedDecimal(usage.chargedMicrousd),
    background_jobs: 0n,
  };
}

function reportedProviderMatchesRoute(
  reportedProvider: string,
  routeProvider: string,
): boolean {
  if (routeProvider === 'openai') {
    return reportedProvider === 'OpenAI';
  }
  return reportedProvider === routeProvider;
}

function routeAnomaly(
  facts: KnownFacts,
  authority: TrustedAuthority,
): boolean {
  return (
    facts.reportedModel !== authority.route.model ||
    !reportedProviderMatchesRoute(
      facts.reportedProvider,
      authority.route.provider,
    ) ||
    facts.issuer !== authority.route.issuer ||
    (facts.reasoningTokens !== null && facts.reasoningTokens > 0)
  );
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
  const usage = row.usage as Record<string, unknown>;
  if (
    typeof usage.inputTokens !== 'number' ||
    typeof usage.generatedTokens !== 'number' ||
    typeof usage.totalTokens !== 'number' ||
    typeof usage.costLexeme !== 'string' ||
    typeof usage.chargedMicrousd !== 'string'
  ) {
    return refused('invalid-receipt');
  }
  return ok(row as unknown as StoredResult);
}

type SettlementReceiptV1 = Readonly<{
  schemaVersion: 1;
  observationDigest: string;
  transport: ObservationEvidence['transport'];
  wireHash: string;
  observationKind: ProviderObservation['kind'];
  dispatchHash: string;
  factsDigest: string | null;
  resultHash: string | null;
  failureCode: string | null;
}>;

function buildSettlementReceipt(input: {
  observationDigest: string;
  transport: ObservationEvidence['transport'];
  wireHash: string;
  observation: ProviderObservation;
  dispatchHash: string;
  resultHash: string | null;
  failureCode: string | null;
}): SettlementReceiptV1 {
  const partial = partialFromObservation(input.observation);
  const factsDigest =
    input.observation.kind === 'unknown'
      ? sha256CanonicalJson(partial)
      : sha256CanonicalJson(partialFromKnownFacts(input.observation.facts));
  return Object.freeze({
    schemaVersion: 1,
    observationDigest: input.observationDigest,
    transport: input.transport,
    wireHash: input.wireHash,
    observationKind: input.observation.kind,
    dispatchHash: input.dispatchHash,
    factsDigest,
    resultHash: input.resultHash,
    failureCode: input.failureCode,
  });
}

function applySignedMicrousd(current: bigint, delta: bigint, field: string): bigint {
  if (delta < 0n) {
    return checkedSubBigint(current, -delta, field);
  }
  return checkedAddBigint(current, delta, field);
}

function hasAccountingOverrun(overrun: MetricVectorBigint): boolean {
  return (
    overrun.input_tokens > 0n ||
    overrun.generated_tokens > 0n ||
    overrun.microusd > 0n ||
    overrun.background_jobs > 0n
  );
}

function terminalOutcomeFromSettledAttempt(
  attempt: typeof inferenceAttempt.$inferSelect,
): Result<FinishAttemptOutcome> {
  if (attempt.state !== 'settled' || attempt.outcome === null) {
    return refused('invalid-state');
  }
  if (attempt.outcome === 'delivered') {
    if (attempt.result === null) {
      return refused('invalid-receipt');
    }
    const parsed = parseStoredResult(attempt.result);
    if (parsed.kind !== 'ok') {
      return parsed;
    }
    return ok({
      outcome: 'delivered',
      result: freezeResult(parsed.value),
    });
  }
  if (attempt.outcome === 'failed-known-usage') {
    return ok({
      outcome: 'failed-known-usage',
      code: attempt.failureCode ?? 'invalid-state',
    });
  }
  return refused('invalid-state');
}

async function stopLaneAndAccount(
  tx: Transaction,
  accountId: string,
  operation: typeof inferenceOperation.$inferSelect,
): Promise<void> {
  await tx
    .update(inferencePaidLane)
    .set({ stopped: true, updatedAt: sql`clock_timestamp()` })
    .where(eq(inferencePaidLane.id, 'primary'));
  await tx
    .update(storytellerFunding)
    .set({ stopped: true })
  .where(eq(storytellerFunding.id, accountId));
  await tx
    .update(inferenceOperation)
    .set({
      state: operation.state === 'open' ? 'held' : operation.state,
      updatedAt: sql`clock_timestamp()`,
    })
    .where(eq(inferenceOperation.id, operation.id));
}

type FreshChargePrecompute = Readonly<{
  facts: KnownFacts;
  consumption: MetricVectorBigint;
  settlement:
    | Readonly<{ kind: 'ok'; value: ReturnType<typeof settleKnownConsumption> }>
    | Readonly<{ kind: 'cumulative-overflow' }>;
  overrun: boolean;
  anomaly: boolean;
  deliveryValid: boolean;
}>;

function precomputeFreshCharge(
  operation: typeof inferenceOperation.$inferSelect,
  observation: ProviderObservation,
  authority: TrustedAuthority,
  attemptPhase: 'tool' | 'terminal',
): Result<FreshChargePrecompute> {
  if (observation.kind === 'unknown') {
    return refused('invalid-state');
  }
  const facts = observation.facts;
  if (!validateKnownUsage(facts)) {
    return refused('invalid-receipt');
  }
  let accounting: OperationAccountingState;
  try {
    accounting = accountingFromOperation(operation);
  } catch {
    return refused('invalid-state');
  }
  const consumption = consumptionFromKnownUsage(facts);
  const precomputed = precomputeKnownSettlement(accounting, consumption);
  if (precomputed.kind === 'invalid-state') {
    return refused('invalid-state');
  }
  const overrun =
    precomputed.kind === 'ok'
      ? hasAccountingOverrun(precomputed.settlement.overrun)
      : false;
  const anomaly = routeAnomaly(facts, authority);
  const deliveryValid =
    observation.kind === 'known-valid'
      ? validateDeliveredResult(observation.result, attemptPhase, facts)
      : false;
  return ok({
    facts,
    consumption,
    settlement:
      precomputed.kind === 'ok'
        ? { kind: 'ok', value: precomputed.settlement }
        : { kind: 'cumulative-overflow' },
    overrun,
    anomaly,
    deliveryValid,
  });
}

async function stopFundingAndLaneWithCas(
  tx: Transaction,
  accountId: string,
): Promise<void> {
  const updatedFunding = await tx
    .update(storytellerFunding)
    .set({ stopped: true })
    .where(eq(storytellerFunding.id, accountId))
    .returning({ id: storytellerFunding.id });
  expectOneAffected(updatedFunding.length);
  const updatedLane = await tx
    .update(inferencePaidLane)
    .set({ stopped: true, updatedAt: sql`clock_timestamp()` })
    .where(eq(inferencePaidLane.id, 'primary'))
    .returning({ id: inferencePaidLane.id });
  expectOneAffected(updatedLane.length);
}

async function markUncertain(
  tx: Transaction,
  operation: typeof inferenceOperation.$inferSelect,
  attempt: typeof inferenceAttempt.$inferSelect,
  nextOpRevision: number,
  nextAttemptRevision: number,
  settledAt: Date,
): Promise<void> {
  const updatedOperation = await tx
    .update(inferenceOperation)
    .set({
      state: 'uncertain',
      revision: nextOpRevision,
      updatedAt: settledAt,
    })
    .where(
      and(
        eq(inferenceOperation.id, operation.id),
        eq(inferenceOperation.revision, operation.revision),
      ),
    )
    .returning({ id: inferenceOperation.id });
  expectOneAffected(updatedOperation.length);

  const updatedAttempt = await tx
    .update(inferenceAttempt)
    .set({
      state: 'uncertain',
      revision: nextAttemptRevision,
      updatedAt: settledAt,
    })
    .where(
      and(
        eq(inferenceAttempt.id, attempt.id),
        eq(inferenceAttempt.revision, attempt.revision),
      ),
    )
    .returning({ id: inferenceAttempt.id });
  expectOneAffected(updatedAttempt.length);

  const allocations = await tx
    .select()
    .from(inferenceUsageAllocation)
    .where(eq(inferenceUsageAllocation.attemptId, attempt.id));
  for (const allocation of allocations) {
    if (allocation.state !== 'dispatched' && allocation.state !== 'uncertain') {
      continue;
    }
    const updated = await tx
      .update(inferenceUsageAllocation)
      .set({ state: 'uncertain' })
      .where(
        and(
          eq(inferenceUsageAllocation.attemptId, allocation.attemptId),
          eq(inferenceUsageAllocation.scope, allocation.scope),
          eq(inferenceUsageAllocation.scopeKey, allocation.scopeKey),
          eq(inferenceUsageAllocation.budgetId, allocation.budgetId),
        ),
      )
      .returning({ attemptId: inferenceUsageAllocation.attemptId });
    expectOneAffected(updated.length);
  }
}

async function finishAttemptLocked(
  tx: Transaction,
  permitReceipt: DispatchReceipt,
  observation: ProviderObservation,
  evidence: ObservationEvidence,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<FinishAttemptOutcome>> {
  if (evidence.attemptId !== permitReceipt.attemptId) {
    return refused('invalid-binding');
  }
  if (
    !WIRE_HASH_PATTERN.test(evidence.wireHash) ||
    !OBSERVATION_DIGEST_PATTERN.test(evidence.observationDigest)
  ) {
    return refused('invalid-receipt');
  }
  if (evidence.wireHash !== permitReceipt.wire.wireHash) {
    return refused('receipt-conflict');
  }
  const expectedDigest = computeObservationDigest(observation, {
    attemptId: evidence.attemptId,
    wireHash: evidence.wireHash,
    transport: evidence.transport,
  });
  if (expectedDigest !== evidence.observationDigest) {
    return refused('invalid-receipt');
  }
  if (evidence.transport === 'lookup') {
    return refused('unresolved-liability');
  }

  const [lane] = await tx
    .select()
    .from(inferencePaidLane)
    .where(eq(inferencePaidLane.id, 'primary'))
    .for('update')
    .limit(1);
  if (!lane) {
    return refused('invalid-state');
  }

  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, permitReceipt.operationId))
    .for('update')
    .limit(1);
  if (!operation) {
    return refused('invalid-binding');
  }

  const [account] = await tx
    .select()
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, operation.accountId))
    .for('update')
    .limit(1);
  if (!account) {
    return refused('invalid-state');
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
    return refused('invalid-state');
  }

  const [attempt] = await tx
    .select()
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.id, permitReceipt.attemptId),
        eq(inferenceAttempt.operationId, operation.id),
      ),
    )
    .for('update')
    .limit(1);
  if (!attempt) {
    return refused('invalid-binding');
  }
  if (!dispatchPermitIdentityMatches(permitReceipt, attempt, operation)) {
    return refused('receipt-conflict');
  }

  if (isTerminalSettledAttempt(attempt)) {
    const commitment = validateStoredTerminalCommitment(attempt);
    if (commitment.kind !== 'ok') {
      return refused('conflict');
    }
    const storedReceipt = parseSettlementReceiptV1(attempt.receipt);
    if (
      storedReceipt === null ||
      attempt.receiptHash === null ||
      attempt.dispatchHash === null
    ) {
      return refused('conflict');
    }

    const identityMatches = settledReplayIdentityMatches({
      storedReceipt,
      receiptHash: attempt.receiptHash,
      storedReceiptBlob: attempt.receipt,
      observationDigest: evidence.observationDigest,
      evidenceTransport: evidence.transport,
      evidenceWireHash: evidence.wireHash,
      dispatchHash: attempt.dispatchHash,
      factsDigest: factsDigestForObservation(observation),
    });
    const claimOk = await verifyExclusiveClaimForSettledReplay(
      tx,
      attempt.id,
      claimIssuerAndId(observation),
    );

    if (!identityMatches || !claimOk) {
      return refused('conflict');
    }

    const decision = decideSettledReplay({
      identityMatches: true,
      storedOutcome: attempt.outcome as 'delivered' | 'failed-known-usage',
      evidenceTransport: evidence.transport,
    });
    if (decision.action === 'invalid-receipt') {
      return refused('invalid-receipt');
    }
    if (decision.action === 'conflict') {
      return refused('conflict');
    }
    if (
      attempt.outcome === 'delivered' &&
      observation.kind === 'known-valid' &&
      !storedDeliveredResultMatchesObservation({
        storedResult: attempt.result,
        observation,
        phase: attempt.phase,
      })
    ) {
      return refused('conflict');
    }
    if (
      settledReplayReturnsStoredFailure({
        storedOutcome: attempt.outcome as 'delivered' | 'failed-known-usage',
        observationKind: observation.kind,
        identityMatches: true,
      })
    ) {
      return terminalOutcomeFromSettledAttempt(attempt);
    }
    if (
      attempt.outcome === 'delivered' &&
      observation.kind !== 'known-valid'
    ) {
      return refused('invalid-receipt');
    }
    return terminalOutcomeFromSettledAttempt(attempt);
  }

  if (attempt.state === 'uncertain') {
    return refused('unresolved-liability');
  }

  if (attempt.state !== 'dispatched') {
    return refused('invalid-state');
  }

  if (operation.state === 'closed') {
    return refused('already-closed');
  }

  const storedPlan = loadVerifiedPlan(operation);
  if (storedPlan.kind !== 'ok') {
    return storedPlan;
  }
  const settlementWindows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id));
  const settlementAllocations = await tx
    .select()
    .from(inferenceUsageAllocation)
    .where(eq(inferenceUsageAllocation.attemptId, attempt.id))
    .orderBy(asc(inferenceUsageAllocation.scope));
  const settlementCorrespondence = validateAllocationCorrespondence({
    mode: 'settlement',
    plan: storedPlan.value,
    operationId: operation.id,
    attemptId: attempt.id,
    attemptDispatchAt: attempt.dispatchAt,
    attemptReservation: correspondenceAttemptReservation(attempt),
    operationPending: correspondenceOperationPending(operation),
    windows: settlementWindows as CorrespondenceWindowRow[],
    allocations: settlementAllocations as CorrespondenceAllocationRow[],
  });
  if (settlementCorrespondence.kind !== 'ok') {
    return settlementCorrespondence;
  }

  const settledAt = new Date(dbNowMs);
  const nextOpRevision = operation.revision + 1;
  const nextAttemptRevision = attempt.revision + 1;

  const detached = validateAndDetachObservationForSettlement(
    observation,
    authority,
  );
  if (detached.kind === 'refused') {
    return detached;
  }
  observation = detached.observation;

  let freshCharge: FreshChargePrecompute | null = null;
  if (detached.chargeable) {
    const precomputed = precomputeFreshCharge(
      operation,
      observation,
      authority,
      attempt.phase,
    );
    if (precomputed.kind !== 'ok') {
      return precomputed;
    }
    freshCharge = precomputed.value;
  }

  const attemptMutation: ClaimAttemptMutation = {
    attemptId: attempt.id,
    expectedRevision: attempt.revision,
  };

  if (detached.claim !== null) {
    const owner: ClaimOwner = { axis: 'attempt', attemptId: attempt.id };
    const claimInput: ClaimObservationInput = {
      issuer: detached.claim.issuer,
      externalGenerationId: detached.claim.externalGenerationId,
      partial: detached.partial,
      observation: evidence,
      attemptMutation,
    };
    const claim = await establishGenerationClaimInTransaction(
      tx,
      owner,
      claimInput,
    );
    if (claim.kind !== 'ok') {
      return claim;
    }
    if (claim.value.kind === 'conflict') {
      await stopFundingAndLaneWithCas(tx, account.id);
      await markUncertain(
        tx,
        operation,
        attempt,
        nextOpRevision,
        nextAttemptRevision,
        settledAt,
      );
      return ok({
        outcome: 'uncertain',
        code: claim.value.code,
      });
    }
  } else {
    const hasPartialEvidence = Object.values(detached.partial).some(
      (value) => value !== null,
    );
    if (hasPartialEvidence) {
      const merged = await mergeAndPersistAttemptPartialInTransaction(
        tx,
        attemptMutation,
        detached.partial,
      );
      if (merged.kind !== 'ok') {
        throw new Error('partial_merge_failed');
      }
    }
  }

  if (observation.kind === 'unknown' || !detached.chargeable) {
    await stopFundingAndLaneWithCas(tx, account.id);
    await markUncertain(
      tx,
      operation,
      attempt,
      nextOpRevision,
      nextAttemptRevision,
      settledAt,
    );
    const code =
      observation.kind === 'unknown'
        ? (boundedFailureCode(observation.code) ?? 'invalid-receipt')
        : 'invalid-receipt';
    return ok({ outcome: 'uncertain', code });
  }

  if (freshCharge === null) {
    return refused('invalid-state');
  }

  if (freshCharge.settlement.kind === 'cumulative-overflow') {
    await stopFundingAndLaneWithCas(tx, account.id);
    await markUncertain(
      tx,
      operation,
      attempt,
      nextOpRevision,
      nextAttemptRevision,
      settledAt,
    );
    return ok({ outcome: 'uncertain', code: 'invalid-receipt' });
  }

  const facts = freshCharge.facts;
  const consumption = freshCharge.consumption;
  const settlement = freshCharge.settlement.value;
  const overrun = freshCharge.overrun;
  const anomaly = freshCharge.anomaly;

  if (observation.kind === 'known-invalid' || anomaly) {
    const code =
      observation.kind === 'known-invalid'
        ? (boundedFailureCode(observation.code) ?? 'invalid-receipt')
        : 'invalid-receipt';
    return await applyKnownChargeFailure(tx, {
      operation,
      attempt,
      account,
      run,
      authority,
      consumption,
      settlement,
      settledAt,
      nextOpRevision,
      nextAttemptRevision,
      observation,
      evidence,
      failureCode: code,
      holdOperation: true,
      stopAfter: overrun || anomaly,
    });
  }

  if (observation.kind === 'known-valid') {
    if (overrun) {
      return await applyKnownChargeFailure(tx, {
        operation,
        attempt,
        account,
        run,
        authority,
        consumption,
        settlement,
        settledAt,
        nextOpRevision,
        nextAttemptRevision,
        observation,
        evidence,
        failureCode: 'insufficient-allowance',
        holdOperation: true,
        stopAfter: true,
      });
    }
    if (!freshCharge.deliveryValid) {
      return await applyKnownChargeFailure(tx, {
        operation,
        attempt,
        account,
        run,
        authority,
        consumption,
        settlement,
        settledAt,
        nextOpRevision,
        nextAttemptRevision,
        observation,
        evidence,
        failureCode: 'invalid-receipt',
        holdOperation: true,
        stopAfter: true,
      });
    }
    return await applyKnownDelivery(tx, {
      operation,
      attempt,
      account,
      run,
      consumption,
      settlement,
      settledAt,
      nextOpRevision,
      nextAttemptRevision,
      observation,
      evidence,
      result: observation.result,
    });
  }

  return refused('invalid-state');
}

async function applyKnownChargeFailure(
  tx: Transaction,
  input: {
    operation: typeof inferenceOperation.$inferSelect;
    attempt: typeof inferenceAttempt.$inferSelect;
    account: typeof storytellerFunding.$inferSelect;
    run: typeof storytellerRun.$inferSelect;
    authority: TrustedAuthority;
    consumption: MetricVectorBigint;
    settlement: ReturnType<typeof settleKnownConsumption>;
    settledAt: Date;
    nextOpRevision: number;
    nextAttemptRevision: number;
    observation: ProviderObservation;
    evidence: ObservationEvidence;
    failureCode: string;
    holdOperation: boolean;
    stopAfter: boolean;
  },
): Promise<Result<FinishAttemptOutcome>> {
  void input.authority;
  const receipt = buildSettlementReceipt({
    observationDigest: input.evidence.observationDigest,
    transport: input.evidence.transport,
    wireHash: input.evidence.wireHash,
    observation: input.observation,
    dispatchHash: input.attempt.dispatchHash!,
    resultHash: null,
    failureCode: input.failureCode,
  });
  try {
    assertJsonEncodable(receipt);
    const receiptBytes = canonicalJsonUtf8(receipt);
    if (receiptBytes.length === 0 || receiptBytes.length > MAX_STATIC_CODE_BYTES * 2) {
      throw new Error('invalid_receipt_bounds');
    }
  } catch {
    throw new Error('invalid_receipt_encode');
  }
  const receiptHash = sha256CanonicalJson(receipt);

  await applyFinancialUpdates(tx, {
    operation: input.operation,
    attempt: input.attempt,
    account: input.account,
    run: input.run,
    consumption: input.consumption,
    settlement: input.settlement,
    settledAt: input.settledAt,
    nextOpRevision: input.nextOpRevision,
    nextAttemptRevision: input.nextAttemptRevision,
    receipt,
    receiptHash,
    result: null,
    resultHash: null,
    outcome: 'failed-known-usage',
    failureCode: input.failureCode,
    operationState:
      input.holdOperation || input.stopAfter ? 'held' : input.operation.state,
  });

  if (input.stopAfter) {
    await stopFundingAndLaneWithCas(tx, input.account.id);
  }

  return ok({ outcome: 'failed-known-usage', code: input.failureCode });
}

async function applyKnownDelivery(
  tx: Transaction,
  input: {
    operation: typeof inferenceOperation.$inferSelect;
    attempt: typeof inferenceAttempt.$inferSelect;
    account: typeof storytellerFunding.$inferSelect;
    run: typeof storytellerRun.$inferSelect;
    consumption: MetricVectorBigint;
    settlement: ReturnType<typeof settleKnownConsumption>;
    settledAt: Date;
    nextOpRevision: number;
    nextAttemptRevision: number;
    observation: Extract<ProviderObservation, { kind: 'known-valid' }>;
    evidence: ObservationEvidence;
    result: StoredResult;
  },
): Promise<Result<FinishAttemptOutcome>> {
  const receipt = buildSettlementReceipt({
    observationDigest: input.evidence.observationDigest,
    transport: input.evidence.transport,
    wireHash: input.evidence.wireHash,
    observation: input.observation,
    dispatchHash: input.attempt.dispatchHash!,
    resultHash: sha256CanonicalJson(input.result),
    failureCode: null,
  });
  const resultHash = sha256CanonicalJson(input.result);
  const receiptHash = sha256CanonicalJson(receipt);

  await applyFinancialUpdates(tx, {
    operation: input.operation,
    attempt: input.attempt,
    account: input.account,
    run: input.run,
    consumption: input.consumption,
    settlement: input.settlement,
    settledAt: input.settledAt,
    nextOpRevision: input.nextOpRevision,
    nextAttemptRevision: input.nextAttemptRevision,
    receipt,
    receiptHash,
    result: input.result,
    resultHash,
    outcome: 'delivered',
    failureCode: null,
    operationState: 'open',
  });

  return ok({ outcome: 'delivered', result: freezeResult(input.result) });
}

async function applyFinancialUpdates(
  tx: Transaction,
  input: {
    operation: typeof inferenceOperation.$inferSelect;
    attempt: typeof inferenceAttempt.$inferSelect;
    account: typeof storytellerFunding.$inferSelect;
    run: typeof storytellerRun.$inferSelect;
    consumption: MetricVectorBigint;
    settlement: ReturnType<typeof settleKnownConsumption>;
    settledAt: Date;
    nextOpRevision: number;
    nextAttemptRevision: number;
    receipt: SettlementReceiptV1;
    receiptHash: string;
    result: StoredResult | null;
    resultHash: string | null;
    outcome: 'delivered' | 'failed-known-usage';
    failureCode: string | null;
    operationState: typeof inferenceOperation.$inferSelect.state;
  },
): Promise<void> {
  const planResult = loadVerifiedPlan(input.operation);
  if (planResult.kind !== 'ok') {
    throw new Error('plan_invalid');
  }

  const windows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, input.operation.id))
    .for('update');

  const allocations = await tx
    .select()
    .from(inferenceUsageAllocation)
    .where(eq(inferenceUsageAllocation.attemptId, input.attempt.id))
    .orderBy(asc(inferenceUsageAllocation.scope));

  const financialCorrespondence = validateAllocationCorrespondence({
    mode: 'settlement',
    plan: planResult.value,
    operationId: input.operation.id,
    attemptId: input.attempt.id,
    attemptDispatchAt: input.attempt.dispatchAt,
    attemptReservation: correspondenceAttemptReservation(input.attempt),
    operationPending: correspondenceOperationPending(input.operation),
    windows: windows as CorrespondenceWindowRow[],
    allocations: allocations as CorrespondenceAllocationRow[],
  });
  if (financialCorrespondence.kind !== 'ok') {
    throw new Error('allocation_correspondence');
  }

  const partition = input.settlement.next.partition;

  const updatedOperation = await tx
    .update(inferenceOperation)
    .set({
      state: input.operationState,
      revision: input.nextOpRevision,
      updatedAt: input.settledAt,
      actualRequests: partition.actual.requests,
      unallocatedRequests: partition.unallocated.requests,
      pendingRequests: partition.pending.requests,
      actualInputTokens: partition.actual.input_tokens,
      unallocatedInputTokens: partition.unallocated.input_tokens,
      pendingInputTokens: partition.pending.input_tokens,
      actualGeneratedTokens: partition.actual.generated_tokens,
      unallocatedGeneratedTokens: partition.unallocated.generated_tokens,
      pendingGeneratedTokens: partition.pending.generated_tokens,
      actualBackgroundJobs: partition.actual.background_jobs,
      unallocatedBackgroundJobs: partition.unallocated.background_jobs,
      pendingBackgroundJobs: partition.pending.background_jobs,
      actualMicrousd: partition.actual.microusd,
      unallocatedMicrousd: partition.unallocated.microusd,
      pendingMicrousd: partition.pending.microusd,
    })
    .where(
      and(
        eq(inferenceOperation.id, input.operation.id),
        eq(inferenceOperation.revision, input.operation.revision),
      ),
    )
    .returning({ id: inferenceOperation.id });
  expectOneAffected(updatedOperation.length);

  const updatedAccount = await tx
    .update(storytellerFunding)
    .set({
      reservedMicrousd: applySignedMicrousd(
        input.account.reservedMicrousd,
        input.settlement.account.reservedMicrousdDelta,
        'account.reserved',
      ),
      settledMicrousd: checkedAddBigint(
        input.account.settledMicrousd,
        input.settlement.account.settledMicrousdDelta,
        'account.settled',
      ),
    })
    .where(eq(storytellerFunding.id, input.account.id))
    .returning({ id: storytellerFunding.id });
  expectOneAffected(updatedAccount.length);

  const updatedRun = await tx
    .update(storytellerRun)
    .set({
      reservedMicrousd: applySignedMicrousd(
        input.run.reservedMicrousd,
        input.settlement.account.reservedMicrousdDelta,
        'run.reserved',
      ),
      settledMicrousd: checkedAddBigint(
        input.run.settledMicrousd,
        input.settlement.account.settledMicrousdDelta,
        'run.settled',
      ),
    })
    .where(
      and(
        eq(storytellerRun.id, input.run.id),
        eq(storytellerRun.accountId, input.run.accountId),
      ),
    )
    .returning({ id: storytellerRun.id });
  expectOneAffected(updatedRun.length);

  for (const windowRow of windows) {
    const metric = windowRow.metric;
    const consumed =
      metric === 'requests'
        ? 1n
        : metric === 'input_tokens'
          ? input.consumption.input_tokens
          : metric === 'generated_tokens'
            ? input.consumption.generated_tokens
            : metric === 'microusd'
              ? input.consumption.microusd
              : input.consumption.background_jobs;
    const projected = settleWindowProjection(windowFromRow(windowRow), consumed);
    const updatedWindow = await tx
      .update(inferenceOperationWindow)
      .set({
        actualQuantity: projected.next.actualQuantity,
        unallocatedQuantity: projected.next.unallocatedQuantity,
        pendingQuantity: projected.next.pendingQuantity,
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

  for (const allocation of allocations) {
    const metric = allocation.metric;
    const actual =
      metric === 'requests'
        ? 1n
        : metric === 'input_tokens'
          ? input.consumption.input_tokens
          : metric === 'generated_tokens'
            ? input.consumption.generated_tokens
            : metric === 'microusd'
              ? input.consumption.microusd
              : input.consumption.background_jobs;
    const updatedAllocation = await tx
      .update(inferenceUsageAllocation)
      .set({
        state: 'settled',
        actualQuantity: actual,
        settledAt: input.settledAt,
      })
      .where(
        and(
          eq(inferenceUsageAllocation.attemptId, allocation.attemptId),
          eq(inferenceUsageAllocation.scope, allocation.scope),
          eq(inferenceUsageAllocation.scopeKey, allocation.scopeKey),
          eq(inferenceUsageAllocation.budgetId, allocation.budgetId),
        ),
      )
      .returning({ attemptId: inferenceUsageAllocation.attemptId });
    expectOneAffected(updatedAllocation.length);
  }

  const updatedAttempt = await tx
    .update(inferenceAttempt)
    .set({
      state: 'settled',
      revision: input.nextAttemptRevision,
      settledAt: input.settledAt,
      updatedAt: input.settledAt,
      actualRequests: 1n,
      actualInputTokens: input.consumption.input_tokens,
      actualGeneratedTokens: input.consumption.generated_tokens,
      actualBackgroundJobs: input.consumption.background_jobs,
      actualMicrousd: input.consumption.microusd,
      receipt: input.receipt,
      receiptHash: input.receiptHash,
      result: input.result,
      resultHash: input.resultHash,
      outcome: input.outcome,
      failureCode: input.failureCode,
    })
    .where(
      and(
        eq(inferenceAttempt.id, input.attempt.id),
        eq(inferenceAttempt.revision, input.attempt.revision),
      ),
    )
    .returning({ id: inferenceAttempt.id });
  expectOneAffected(updatedAttempt.length);
}

export async function finishClaimedAttemptLocked(
  tx: Transaction,
  permitReceipt: DispatchReceipt,
  observation: ProviderObservation,
  evidence: ObservationEvidence,
  authority: TrustedAuthority,
  dbNowMs: number,
): Promise<Result<FinishAttemptOutcome>> {
  void dbNowMs;
  if (authority.role !== 'operator') {
    return refused('not-authorized');
  }
  if (evidence.transport !== 'lookup') {
    return refused('unresolved-liability');
  }
  if (evidence.attemptId !== permitReceipt.attemptId) {
    return refused('invalid-binding');
  }
  if (evidence.wireHash !== permitReceipt.wire.wireHash) {
    return refused('receipt-conflict');
  }
  const expectedDigest = computeObservationDigest(observation, {
    attemptId: evidence.attemptId,
    wireHash: evidence.wireHash,
    transport: evidence.transport,
  });
  if (expectedDigest !== evidence.observationDigest) {
    return refused('invalid-receipt');
  }

  const [operation] = await tx
    .select()
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, permitReceipt.operationId))
    .for('update')
    .limit(1);
  if (!operation) {
    return refused('invalid-binding');
  }

  const [attempt] = await tx
    .select()
    .from(inferenceAttempt)
    .where(
      and(
        eq(inferenceAttempt.id, permitReceipt.attemptId),
        eq(inferenceAttempt.operationId, operation.id),
      ),
    )
    .for('update')
    .limit(1);
  if (!attempt) {
    return refused('invalid-binding');
  }
  if (!dispatchPermitIdentityMatches(permitReceipt, attempt, operation)) {
    return refused('receipt-conflict');
  }

  const [existingClaim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.attemptId, attempt.id))
    .limit(1);
  if (!existingClaim) {
    return refused('unresolved-liability');
  }

  const [account] = await tx
    .select()
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, operation.accountId))
    .for('update')
    .limit(1);
  if (!account) {
    return refused('invalid-state');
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
    return refused('invalid-state');
  }

  const detached = validateAndDetachObservationForSettlement(
    observation,
    authority,
  );
  if (detached.kind === 'refused') {
    return detached;
  }
  if (detached.observation.kind !== 'known-invalid' || !detached.chargeable) {
    return refused('unresolved-liability');
  }

  const storedPlan = loadVerifiedPlan(operation);
  if (storedPlan.kind !== 'ok') {
    return storedPlan;
  }
  const settlementWindows = await tx
    .select()
    .from(inferenceOperationWindow)
    .where(eq(inferenceOperationWindow.operationId, operation.id));
  const settlementAllocations = await tx
    .select()
    .from(inferenceUsageAllocation)
    .where(eq(inferenceUsageAllocation.attemptId, attempt.id))
    .orderBy(asc(inferenceUsageAllocation.scope));
  const settlementCorrespondence = validateAllocationCorrespondence({
    mode: 'settlement',
    plan: storedPlan.value,
    operationId: operation.id,
    attemptId: attempt.id,
    attemptDispatchAt: attempt.dispatchAt,
    attemptReservation: correspondenceAttemptReservation(attempt),
    operationPending: correspondenceOperationPending(operation),
    windows: settlementWindows as CorrespondenceWindowRow[],
    allocations: settlementAllocations as CorrespondenceAllocationRow[],
  });
  if (settlementCorrespondence.kind !== 'ok') {
    return settlementCorrespondence;
  }

  const precomputed = precomputeFreshCharge(
    operation,
    detached.observation,
    authority,
    attempt.phase,
  );
  if (precomputed.kind !== 'ok') {
    return refused('unresolved-liability');
  }
  if (precomputed.value.settlement.kind === 'cumulative-overflow') {
    return refused('unresolved-liability');
  }

  const settledAt = new Date(dbNowMs);
  const nextOpRevision = operation.revision + 1;
  const nextAttemptRevision = attempt.revision + 1;
  const failureCode =
    boundedFailureCode(
      detached.observation.kind === 'known-invalid'
        ? detached.observation.code
        : 'invalid-receipt',
    ) ?? 'invalid-receipt';

  if (
    existingClaim.legacyAttemptId !== null ||
    existingClaim.attemptId !== attempt.id
  ) {
    return refused('unresolved-liability');
  }
  if (detached.partial.issuer === null || detached.partial.externalGenerationId === null) {
    return refused('unresolved-liability');
  }
  if (
    existingClaim.issuerNamespace !== detached.partial.issuer ||
    externalGenerationIdFromRow(existingClaim) !== detached.partial.externalGenerationId
  ) {
    return refused('unresolved-liability');
  }

  const attemptMutation: ClaimAttemptMutation = {
    attemptId: attempt.id,
    expectedRevision: attempt.revision,
  };
  const mergedPartial = await mergeAndPersistAttemptPartialInTransaction(
    tx,
    attemptMutation,
    detached.partial,
  );
  if (mergedPartial.kind !== 'ok') {
    return refused('unresolved-liability');
  }

  return await applyKnownChargeFailure(tx, {
    operation,
    attempt,
    account,
    run,
    authority,
    consumption: precomputed.value.consumption,
    settlement: precomputed.value.settlement.value,
    settledAt,
    nextOpRevision,
    nextAttemptRevision,
    observation: detached.observation,
    evidence,
    failureCode,
    holdOperation: true,
    stopAfter: false,
  });
}

export function createSettlementPort(store: CustodyStore): SettlementPort {
  const { authority, runLocked } = store;

  return Object.freeze({
    async finishAttempt(
      permitReceipt: DispatchReceipt,
      observation: ProviderObservation,
      evidence: ObservationEvidence,
    ): Promise<Result<FinishAttemptOutcome>> {
      const locked = await runLocked('finishAttempt', 'settlement', (tx) =>
        readDbNowMs(tx).then((dbNowMs) => {
          if (dbNowMs === null) {
            return refused('invalid-state');
          }
          return finishAttemptLocked(
            tx,
            permitReceipt,
            observation,
            evidence,
            authority,
            dbNowMs,
          );
        }),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },
  });
}