import { eq, inArray, sql } from 'drizzle-orm';
import {
  acquireTransactionAdvisoryLock,
  type Transaction,
} from '@offscreen/db';
import { generation } from '@offscreen/story-persistence/generations';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerOperation,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type { UsageErrorCode, LegacyFactEvidence, Result } from '../contracts.js';
import {
  EncodingError,
  sha256CanonicalJson,
} from '../encoding.js';
import { inferencePaidLane } from '../schema/authority.js';
import { inferenceGenerationClaim } from '../schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from '../schema/operations.js';
import { USAGE_ADVISORY_LOCK_KEY } from '../persistence/storage.js';
import {
  digestLegacyRow,
  normalizeRow,
  normalizeScalar,
  resolveLegacyFactLocked,
  type VerifyLegacyFact,
} from './legacy-facts.js';

const MAX_HISTORY_CANDIDATES = 10_000;
const CANDIDATE_FETCH_LIMIT = MAX_HISTORY_CANDIDATES + 1;

const UNRESOLVED_LEGACY_STATES = ['reserved', 'dispatched', 'uncertain'] as const;
const UNRESOLVED_NEW_ATTEMPT_STATES = [
  'reserved',
  'dispatched',
  'uncertain',
] as const;
const ACTIVE_INFERENCE_OPERATION_STATES = ['open', 'held', 'uncertain'] as const;
const NONTERMINAL_PAYABLE_OPERATION_STATES = ['open', 'uncertain'] as const;

const ALLOWED_LANE_MODES = new Set(['disabled', 'legacy-retained']);
const OPENROUTER_ISSUER = 'openrouter:production';

export type LegacyCutoverClaimAddition = Readonly<{
  issuerNamespace: string;
  externalGenerationId: string;
  legacyAttemptId: string;
  correlationHash: string;
  provenance: LegacyFactEvidence;
}>;

export type LegacyCutoverPlan = Readonly<{
  schemaVersion: 1;
  laneRevision: number;
  historyDigest: string;
  claimAdditions: readonly LegacyCutoverClaimAddition[];
  planHash: string;
}>;

function refused(code: UsageErrorCode): Result<never> {
  return { kind: 'refused', code };
}

function okPlan(value: LegacyCutoverPlan): Result<LegacyCutoverPlan> {
  return { kind: 'ok', value };
}

function compareClaimKeys(
  left: LegacyCutoverClaimAddition,
  right: LegacyCutoverClaimAddition,
): number {
  const issuer = left.issuerNamespace.localeCompare(right.issuerNamespace);
  if (issuer !== 0) {
    return issuer;
  }
  const ext = left.externalGenerationId.localeCompare(right.externalGenerationId);
  if (ext !== 0) {
    return ext;
  }
  return left.legacyAttemptId.localeCompare(right.legacyAttemptId);
}

function provenanceDigest(evidence: LegacyFactEvidence): string {
  return sha256CanonicalJson(evidence);
}

function encodeExternalGenerationId(value: Buffer): string {
  return value.toString('utf8');
}

async function readLane(
  tx: Transaction,
): Promise<
  | Result<typeof inferencePaidLane.$inferSelect>
  | Result<never>
> {
  const rows = await tx
    .select()
    .from(inferencePaidLane)
    .where(eq(inferencePaidLane.id, 'primary'))
    .limit(2);
  if (rows.length !== 1) {
    return refused('invalid-history');
  }
  const lane = rows[0]!;
  if (!ALLOWED_LANE_MODES.has(lane.mode)) {
    return refused('mode-disabled');
  }
  if (lane.activationReceipt !== null) {
    return refused('receipt-conflict');
  }
  if (!lane.stopped) {
    return refused('stopped');
  }
  return { kind: 'ok', value: lane };
}

async function verifyQuiescence(tx: Transaction): Promise<Result<void>> {
  const legacyUnresolved = await tx
    .select({ id: storytellerAttempt.id })
    .from(storytellerAttempt)
    .where(inArray(storytellerAttempt.state, [...UNRESOLVED_LEGACY_STATES]))
    .limit(2);
  if (legacyUnresolved.length > 0) {
    return refused('unresolved-liability');
  }

  const newUnresolved = await tx
    .select({ id: inferenceAttempt.id })
    .from(inferenceAttempt)
    .where(inArray(inferenceAttempt.state, [...UNRESOLVED_NEW_ATTEMPT_STATES]))
    .limit(2);
  if (newUnresolved.length > 0) {
    return refused('unresolved-liability');
  }

  const payableOperations = await tx
    .select({ generationId: storytellerOperation.generationId })
    .from(storytellerOperation)
    .where(
      inArray(storytellerOperation.state, [...NONTERMINAL_PAYABLE_OPERATION_STATES]),
    )
    .limit(2);
  if (payableOperations.length > 0) {
    return refused('unresolved-liability');
  }

  const activeInference = await tx
    .select({ id: inferenceOperation.id })
    .from(inferenceOperation)
    .where(inArray(inferenceOperation.state, [...ACTIVE_INFERENCE_OPERATION_STATES]))
    .limit(2);
  if (activeInference.length > 0) {
    return refused('unresolved-liability');
  }

  const reservedFunding = await tx
    .select({ id: storytellerFunding.id })
    .from(storytellerFunding)
    .where(sql`${storytellerFunding.reservedMicrousd} > 0`)
    .limit(2);
  if (reservedFunding.length > 0) {
    return refused('unresolved-liability');
  }

  const reservedRuns = await tx
    .select({ id: storytellerRun.id })
    .from(storytellerRun)
    .where(sql`${storytellerRun.reservedMicrousd} > 0`)
    .limit(2);
  if (reservedRuns.length > 0) {
    return refused('unresolved-liability');
  }

  return { kind: 'ok', value: undefined };
}

function historyLaneSlice(lane: typeof inferencePaidLane.$inferSelect): Record<string, unknown> {
  return {
    id: lane.id,
    mode: lane.mode,
    revision: lane.revision,
    stopped: lane.stopped,
    activationReceipt:
      lane.activationReceipt === null || lane.activationReceipt === undefined
        ? null
        : normalizeScalar(lane.activationReceipt),
  };
}

async function computeHistoryDigest(tx: Transaction): Promise<Result<string>> {
  const attempts = await tx
    .select()
    .from(storytellerAttempt)
    .orderBy(storytellerAttempt.id)
    .limit(CANDIDATE_FETCH_LIMIT);
  if (attempts.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const generationIds = [...new Set(attempts.map((row) => row.generationId))];
  const generations =
    generationIds.length === 0
      ? []
      : await tx
          .select()
          .from(generation)
          .where(inArray(generation.id, generationIds));

  const generationById = new Map(generations.map((row) => [row.id, row]));

  const operations =
    generationIds.length === 0
      ? []
      : await tx
          .select()
          .from(storytellerOperation)
          .where(inArray(storytellerOperation.generationId, generationIds));

  const operationByGenerationId = new Map(
    operations.map((row) => [row.generationId, row]),
  );

  const laneRows = await tx
    .select()
    .from(inferencePaidLane)
    .where(eq(inferencePaidLane.id, 'primary'))
    .limit(2);
  if (laneRows.length !== 1) {
    return refused('invalid-history');
  }

  const funding = await tx
    .select()
    .from(storytellerFunding)
    .orderBy(storytellerFunding.id)
    .limit(CANDIDATE_FETCH_LIMIT);
  if (funding.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const runs = await tx
    .select()
    .from(storytellerRun)
    .orderBy(storytellerRun.id)
    .limit(CANDIDATE_FETCH_LIMIT);
  if (runs.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const claims = await tx
    .select()
    .from(inferenceGenerationClaim)
    .orderBy(
      inferenceGenerationClaim.issuerNamespace,
      inferenceGenerationClaim.legacyAttemptId,
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (claims.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const digestedAttempts = attempts.map((attempt) => {
    const gen = generationById.get(attempt.generationId);
    if (gen === undefined) {
      throw new EncodingError('missing linked generation');
    }
    const op = operationByGenerationId.get(gen.id) ?? null;
    const digest = digestLegacyRow({ attempt, generation: gen, operation: op });
    return {
      attemptId: attempt.id,
      digest,
    };
  });

  return {
    kind: 'ok',
    value: sha256CanonicalJson({
      lane: historyLaneSlice(laneRows[0]!),
      attempts: digestedAttempts,
      funding: funding.map((row) => normalizeRow(row as Record<string, unknown>)),
      runs: runs.map((row) => normalizeRow(row as Record<string, unknown>)),
      claims: claims.map((row) => ({
        issuerNamespace: row.issuerNamespace,
        externalGenerationId: encodeExternalGenerationId(row.externalGenerationId),
        legacyAttemptId: row.legacyAttemptId,
        attemptId: row.attemptId,
        correlationHash: row.correlationHash,
        provenanceDigest: sha256CanonicalJson(row.provenance),
      })),
    }),
  };
}

async function buildClaimAdditions(
  tx: Transaction,
  verifyLegacyFact: VerifyLegacyFact,
): Promise<Result<readonly LegacyCutoverClaimAddition[]>> {
  const attempts = await tx
    .select()
    .from(storytellerAttempt)
    .where(eq(storytellerAttempt.state, 'settled'))
    .orderBy(storytellerAttempt.id)
    .limit(CANDIDATE_FETCH_LIMIT);
  if (attempts.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const claims = await tx
    .select()
    .from(inferenceGenerationClaim)
    .orderBy(
      inferenceGenerationClaim.issuerNamespace,
      inferenceGenerationClaim.legacyAttemptId,
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (claims.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  const existingByIssuerAndId = new Map<string, (typeof claims)[number]>();
  for (const claim of claims) {
    const key = `${claim.issuerNamespace}\u0000${encodeExternalGenerationId(claim.externalGenerationId)}`;
    existingByIssuerAndId.set(key, claim);
  }

  const existingByLegacyAttempt = new Map<string, (typeof claims)[number]>();
  for (const claim of claims) {
    if (claim.legacyAttemptId === null) {
      continue;
    }
    if (existingByLegacyAttempt.has(claim.legacyAttemptId)) {
      return refused('conflict');
    }
    existingByLegacyAttempt.set(claim.legacyAttemptId, claim);
  }

  const additions: LegacyCutoverClaimAddition[] = [];
  const plannedKeys = new Set<string>();

  // Every settled row is verified before any classification: no providerId or
  // zero-charge shortcut can skip an unproved row.
  for (const attempt of attempts) {
    const resolved = await resolveLegacyFactLocked(tx, attempt, verifyLegacyFact);
    if (resolved.kind !== 'ok') {
      return resolved;
    }
    const verified = resolved.value;
    const ownClaim = existingByLegacyAttempt.get(attempt.id);
    if (verified.kind === 'provider-free') {
      if (ownClaim !== undefined) {
        return refused('conflict');
      }
      continue;
    }

    const evidence = verified.evidence;
    if (
      evidence.issuer !== OPENROUTER_ISSUER ||
      evidence.externalGenerationId === null
    ) {
      return refused('invalid-history');
    }

    const issuerNamespace = evidence.issuer;
    const externalGenerationId = evidence.externalGenerationId;
    const claimKey = `${issuerNamespace}\u0000${externalGenerationId}`;
    const existing = existingByIssuerAndId.get(claimKey);
    if (ownClaim !== undefined && ownClaim !== existing) {
      return refused('conflict');
    }

    const proposed: LegacyCutoverClaimAddition = {
      issuerNamespace,
      externalGenerationId,
      legacyAttemptId: attempt.id,
      correlationHash: provenanceDigest(evidence),
      provenance: evidence,
    };

    if (existing !== undefined) {
      const existingExternal = encodeExternalGenerationId(
        existing.externalGenerationId,
      );
      const exactMatch =
        existing.issuerNamespace === issuerNamespace &&
        existingExternal === externalGenerationId &&
        existing.legacyAttemptId === attempt.id &&
        existing.correlationHash === proposed.correlationHash &&
        provenanceDigest(evidence) === sha256CanonicalJson(existing.provenance);
      if (exactMatch) {
        continue;
      }
      return refused('conflict');
    }

    if (plannedKeys.has(claimKey)) {
      return refused('conflict');
    }
    plannedKeys.add(claimKey);

    additions.push(proposed);
  }

  additions.sort(compareClaimKeys);
  return { kind: 'ok', value: Object.freeze(additions) };
}

export async function planLegacyCutover(
  tx: Transaction,
  verifyLegacyFact: VerifyLegacyFact,
): Promise<Result<LegacyCutoverPlan>> {
  await acquireTransactionAdvisoryLock(tx, USAGE_ADVISORY_LOCK_KEY);

  const lane = await readLane(tx);
  if (lane.kind !== 'ok') {
    return lane;
  }

  const quiescence = await verifyQuiescence(tx);
  if (quiescence.kind !== 'ok') {
    return quiescence;
  }

  const historyDigest = await computeHistoryDigest(tx);
  if (historyDigest.kind !== 'ok') {
    return historyDigest;
  }

  const claimAdditions = await buildClaimAdditions(tx, verifyLegacyFact);
  if (claimAdditions.kind !== 'ok') {
    return claimAdditions;
  }

  const planBody = {
    schemaVersion: 1 as const,
    laneRevision: lane.value.revision,
    historyDigest: historyDigest.value,
    claimAdditions: claimAdditions.value,
  };
  const planHash = sha256CanonicalJson(planBody);
  return okPlan({
    ...planBody,
    planHash,
  });
}