import { and, eq, inArray, sql } from 'drizzle-orm';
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
import type {
  CustodyCode,
  LegacyFactEvidence,
  MetricVectorV1,
  Result,
  UsageClassificationV1,
} from './contracts.js';
import {
  assertJsonEncodable,
  canonicalJsonUtf8,
  canonicalUnsignedDecimal,
  EncodingError,
  sha256CanonicalJson,
} from './encoding.js';
import { inferencePaidLane } from './schema/authority.js';
import { inferenceGenerationClaim } from './schema/allocations.js';
import { inferenceAttempt, inferenceOperation } from './schema/operations.js';

const LEGACY_FINANCIAL_ADVISORY_LOCK_KEY = 714092631;

const MAX_EVIDENCE_ENTRIES = 10_000;
const MAX_CANONICAL_EVIDENCE_BYTES = 8 * 1024 * 1024;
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

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type LegacyRowFacts = Readonly<{
  attempt: typeof storytellerAttempt.$inferSelect;
  generation: typeof generation.$inferSelect;
  operation: typeof storytellerOperation.$inferSelect | null;
}>;

export type LegacyFactVerification = Readonly<
  | { kind: 'payable'; evidence: LegacyFactEvidence }
  | { kind: 'provider-free'; evidence: LegacyFactEvidence }
  | { kind: 'unproved' }
>;

export type VerifyLegacyFact = (input: {
  legacyAttemptId: string;
  originalRowDigest: string;
  row: LegacyRowFacts;
}) => LegacyFactVerification;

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

function refused(code: CustodyCode): Result<never> {
  return { kind: 'refused', code };
}

function okPlan(value: LegacyCutoverPlan): Result<LegacyCutoverPlan> {
  return { kind: 'ok', value };
}

function assertUuid(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new EncodingError(`invalid uuid for ${field}`);
  }
}

function safeInstantMs(value: Date | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const ms = value.getTime();
  if (!Number.isSafeInteger(ms)) {
    throw new EncodingError('noncanonical timestamp');
  }
  return ms;
}

function normalizeScalar(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    return canonicalUnsignedDecimal(value);
  }
  if (value instanceof Date) {
    return safeInstantMs(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new EncodingError('noncanonical number');
    }
    return value;
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'object') {
    assertJsonEncodable(value);
    return JSON.parse(canonicalJsonUtf8(value).toString('utf8')) as unknown;
  }
  throw new EncodingError('unsupported scalar type');
}

function normalizeRow<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const keys = Object.keys(row).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const normalized: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(row, key);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      throw new EncodingError('non-plain data property');
    }
    normalized[key] = normalizeScalar(descriptor.value);
  }
  return normalized;
}

function assertLinkedRowFacts(row: LegacyRowFacts): void {
  if (row.generation.id !== row.attempt.generationId) {
    throw new EncodingError('missing linked generation');
  }
  if (row.operation !== null && row.operation.generationId !== row.generation.id) {
    throw new EncodingError('missing linked operation generation');
  }
}

export function digestLegacyRow(row: LegacyRowFacts): string {
  assertLinkedRowFacts(row);
  const payload = {
    attempt: normalizeRow(row.attempt as Record<string, unknown>),
    generation: normalizeRow(row.generation as Record<string, unknown>),
    operation:
      row.operation === null
        ? null
        : normalizeRow(row.operation as Record<string, unknown>),
    links: {
      attemptGenerationId: row.attempt.generationId,
      generationId: row.generation.id,
      operationGenerationId: row.operation?.generationId ?? null,
    },
  };
  return sha256CanonicalJson(payload);
}

function freezeLegacyFactEvidence(entry: LegacyFactEvidence): LegacyFactEvidence {
  return Object.freeze({
    ...entry,
    classification: Object.freeze({ ...entry.classification }),
    actual: Object.freeze({ ...entry.actual }),
  });
}

function validateEvidenceEntries(
  entries: readonly LegacyFactEvidence[],
): readonly LegacyFactEvidence[] {
  if (entries.length > MAX_EVIDENCE_ENTRIES) {
    throw new EncodingError('evidence map too large');
  }
  const seen = new Set<string>();
  const frozen: LegacyFactEvidence[] = [];
  let encodedBytes = 0;
  for (const entry of entries) {
    assertUuid(entry.legacyAttemptId, 'legacyAttemptId');
    if (seen.has(entry.legacyAttemptId)) {
      throw new EncodingError('duplicate legacy attempt id');
    }
    seen.add(entry.legacyAttemptId);
    const frozenEntry = freezeLegacyFactEvidence(entry);
    encodedBytes += canonicalJsonUtf8(frozenEntry).byteLength;
    if (encodedBytes > MAX_CANONICAL_EVIDENCE_BYTES) {
      throw new EncodingError('canonical evidence exceeds limit');
    }
    frozen.push(frozenEntry);
  }
  return Object.freeze(frozen);
}

function metricVectorFromAttempt(
  attempt: typeof storytellerAttempt.$inferSelect,
): MetricVectorV1 {
  return {
    requests:
      attempt.state === 'settled' || attempt.state === 'unsent' ? '1' : '0',
    input_tokens: String(attempt.promptTokens ?? 0),
    generated_tokens: String(attempt.completionTokens ?? 0),
    microusd: String(attempt.chargedMicrousd ?? 0),
    background_jobs: '0',
  };
}

function vectorsEqual(left: MetricVectorV1, right: MetricVectorV1): boolean {
  return (
    left.requests === right.requests &&
    left.input_tokens === right.input_tokens &&
    left.generated_tokens === right.generated_tokens &&
    left.microusd === right.microusd &&
    left.background_jobs === right.background_jobs
  );
}

function classificationFromAttempt(
  attempt: typeof storytellerAttempt.$inferSelect,
): UsageClassificationV1 | null {
  if (typeof attempt.policy !== 'object' || attempt.policy === null) {
    return null;
  }
  const routeId =
    'routeId' in attempt.policy &&
    typeof (attempt.policy as { routeId?: unknown }).routeId === 'string'
      ? (attempt.policy as { routeId: string }).routeId
      : '';
  if (!routeId) {
    return null;
  }
  return {
    capability: 'text.generate',
    route: routeId,
    model: attempt.requestedModel,
    provider: attempt.requestedProvider,
    purpose: attempt.purpose,
    accountId: attempt.accountId,
    storyId: attempt.storyId,
  };
}

function classificationsEqual(
  left: UsageClassificationV1,
  right: UsageClassificationV1,
): boolean {
  return (
    left.capability === right.capability &&
    left.route === right.route &&
    left.model === right.model &&
    left.provider === right.provider &&
    left.purpose === right.purpose &&
    left.accountId === right.accountId &&
    left.storyId === right.storyId
  );
}

function policyIsCompatibilityMarkerOnly(policy: unknown): boolean {
  if (typeof policy !== 'object' || policy === null) {
    return false;
  }
  const asRecord = policy as Record<string, unknown>;
  if (asRecord.compatMarker === 'writer-mission-custody.v1') {
    return true;
  }
  if (asRecord.telemetry === 'writer-mission-custody.v1') {
    return true;
  }
  if (asRecord.marker === 'writer-mission-custody.v1') {
    return true;
  }
  return false;
}

function classifyPayableKind(
  evidence: LegacyFactEvidence,
): 'payable' | 'provider-free' | null {
  if (
    evidence.issuer === OPENROUTER_ISSUER &&
    evidence.externalGenerationId !== null
  ) {
    return 'payable';
  }
  if (evidence.issuer === null && evidence.externalGenerationId === null) {
    return 'provider-free';
  }
  return null;
}

export function createLegacyFactVerifier(
  entries: readonly LegacyFactEvidence[],
): VerifyLegacyFact {
  const frozenEntries = validateEvidenceEntries(entries);
  const map = new Map<string, LegacyFactEvidence>();
  for (const entry of frozenEntries) {
    map.set(entry.legacyAttemptId, entry);
  }
  return (input) => {
    const stored = map.get(input.legacyAttemptId);
    if (stored === undefined) {
      return { kind: 'unproved' };
    }
  const rowDigest = digestLegacyRow(input.row);
    if (
      stored.originalRowDigest !== input.originalRowDigest ||
      rowDigest !== input.originalRowDigest
    ) {
      return { kind: 'unproved' };
    }

    const classification = classificationFromAttempt(input.row.attempt);
    if (
      classification === null ||
      !classificationsEqual(classification, stored.classification)
    ) {
      return { kind: 'unproved' };
    }

    const dispatchAtMs = safeInstantMs(input.row.attempt.dispatchedAt);
    if (dispatchAtMs !== stored.dispatchAtMs) {
      return { kind: 'unproved' };
    }

    const actual = metricVectorFromAttempt(input.row.attempt);
    if (!vectorsEqual(actual, stored.actual)) {
      return { kind: 'unproved' };
    }

    if (stored.provenanceDigest.length === 0) {
      return { kind: 'unproved' };
    }

    const kind = classifyPayableKind(stored);
    if (kind === null) {
      return { kind: 'unproved' };
    }

    if (kind === 'payable') {
      if (
        input.row.attempt.providerId === null ||
        stored.externalGenerationId !== input.row.attempt.providerId
      ) {
        return { kind: 'unproved' };
      }
      return { kind: 'payable', evidence: stored };
    }

    if (
      input.row.attempt.providerId !== null ||
      stored.issuer !== null ||
      stored.externalGenerationId !== null
    ) {
      return { kind: 'unproved' };
    }
    if (input.row.operation !== null) {
      return { kind: 'unproved' };
    }
    return { kind: 'provider-free', evidence: stored };
  };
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

  const additions: LegacyCutoverClaimAddition[] = [];

  for (const attempt of attempts) {
    if (attempt.providerId === null) {
      continue;
    }

    if (policyIsCompatibilityMarkerOnly(attempt.policy)) {
      return refused('invalid-history');
    }

    const dispatchAtMs = safeInstantMs(attempt.dispatchedAt);
    if (dispatchAtMs === null) {
      return refused('invalid-history');
    }

    const charged = attempt.chargedMicrousd ?? 0n;
    if (charged === 0n) {
      return refused('invalid-history');
    }

    const [gen] = await tx
      .select()
      .from(generation)
      .where(eq(generation.id, attempt.generationId))
      .limit(1);
    if (gen === undefined) {
      return refused('invalid-history');
    }

    const [op] = await tx
      .select()
      .from(storytellerOperation)
      .where(eq(storytellerOperation.generationId, gen.id))
      .limit(1);

    const rowFacts: LegacyRowFacts = {
      attempt,
      generation: gen,
      operation: op ?? null,
    };
    const originalRowDigest = digestLegacyRow(rowFacts);
    const verification = verifyLegacyFact({
      legacyAttemptId: attempt.id,
      originalRowDigest,
      row: rowFacts,
    });
    if (verification.kind === 'unproved') {
      return refused('invalid-history');
    }
    if (verification.kind !== 'payable') {
      continue;
    }

    const evidence = verification.evidence;
    if (evidence.issuer !== OPENROUTER_ISSUER) {
      return refused('invalid-history');
    }
    if (evidence.externalGenerationId === null) {
      return refused('invalid-history');
    }

    const issuerNamespace = evidence.issuer;
    const externalGenerationId = evidence.externalGenerationId;
    const claimKey = `${issuerNamespace}\u0000${externalGenerationId}`;
    const existing = existingByIssuerAndId.get(claimKey);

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

    const duplicateInPlan = additions.find(
      (entry) =>
        entry.issuerNamespace === issuerNamespace &&
        entry.externalGenerationId === externalGenerationId,
    );
    if (duplicateInPlan !== undefined) {
      return refused('conflict');
    }

    additions.push(proposed);
  }

  additions.sort(compareClaimKeys);
  return { kind: 'ok', value: Object.freeze(additions) };
}

export async function planLegacyCutover(
  tx: Transaction,
  verifyLegacyFact: VerifyLegacyFact,
): Promise<Result<LegacyCutoverPlan>> {
  await acquireTransactionAdvisoryLock(tx, LEGACY_FINANCIAL_ADVISORY_LOCK_KEY);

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