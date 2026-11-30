import { and, eq, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import type {
  CustodyCode,
  ObservationEvidence,
  PartialFacts,
  Result,
} from './contracts.js';
import {
  assertJsonEncodable,
  canonicalJsonUtf8,
  sha256CanonicalJson,
  sha256LowerHex,
} from './encoding.js';
import { inferenceGenerationClaim } from './schema/allocations.js';
import { inferenceAttempt } from './schema/operations.js';
import type { CustodyStore } from './storage.js';

const ISSUER_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,99}$/;
const OBSERVATION_DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const WIRE_HASH_PATTERN = /^[a-f0-9]{64}$/;
const MAX_CONFLICT_JSON_BYTES = 8 * 1024;

const PARTIAL_FIELD_KEYS = [
  'issuer',
  'externalGenerationId',
  'reportedModel',
  'reportedProvider',
  'inputTokens',
  'generatedTokens',
  'totalTokens',
  'reasoningTokens',
  'cachedRead',
  'cachedWrite',
  'costLexeme',
  'chargedMicrousd',
  'calculatedMicrousd',
] as const satisfies ReadonlyArray<keyof PartialFacts>;

export type ClaimOwner =
  | Readonly<{ axis: 'attempt'; attemptId: string }>
  | Readonly<{ axis: 'legacy'; legacyAttemptId: string }>;

export type ClaimAttemptMutation = Readonly<{
  attemptId: string;
  expectedRevision: number;
}>;

export type ClaimObservationInput = Readonly<{
  issuer: string;
  externalGenerationId: string;
  partial: PartialFacts;
  observation: ObservationEvidence;
  attemptMutation: ClaimAttemptMutation | null;
}>;

export type GenerationClaimProvenanceV1 = Readonly<{
  schemaVersion: 1;
  transport: ObservationEvidence['transport'];
  wireHash: string;
  attemptId: string;
  observationDigest: string;
  partial: PartialFacts;
}>;

export type GenerationClaimConflictEvidenceV1 = Readonly<{
  schemaVersion: 1;
  kind: 'exclusive-generation-collision';
  issuerNamespace: string;
  externalGenerationIdDigest: string;
  observationDigest: string;
  partialDigest: string;
  existingOwner: Readonly<{
    axis: 'attempt' | 'legacy';
    ownerId: string;
  }>;
  incomingOwner: Readonly<{
    axis: 'attempt' | 'legacy';
    ownerId: string;
  }>;
}>;

export type ClaimEstablishmentOutcome =
  | Readonly<{
      kind: 'inserted';
      correlationHash: string;
      mergedPartial: PartialFacts | null;
    }>
  | Readonly<{
      kind: 'owned';
      correlationHash: string;
      mergedPartial: PartialFacts | null;
    }>
  | Readonly<{
      kind: 'conflict';
      code: Extract<CustodyCode, 'conflict' | 'receipt-conflict'>;
      conflictEvidence: GenerationClaimConflictEvidenceV1;
    }>;

export type GenerationClaimsPort = Readonly<{
  establishClaim: (
    owner: ClaimOwner,
    input: ClaimObservationInput,
  ) => Promise<Result<ClaimEstablishmentOutcome>>;
}>;

function refused<T = never>(code: CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

export function validateOpaqueGenerationId(value: string): boolean {
  try {
    encodeOpaqueUtf8(value);
    return true;
  } catch {
    return false;
  }
}

function encodeOpaqueUtf8(value: string): Buffer {
  const buffer = Buffer.from(value, 'utf8');
  if (buffer.length === 0 || buffer.length > 256) {
    throw new Error('opaque_bounds');
  }
  for (const unit of buffer) {
    if (unit === 0 || unit < 32 || unit === 127) {
      throw new Error('opaque_control');
    }
  }
  return buffer;
}

function bufferEquals(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && left.equals(right);
}

function bufferToUtf8(value: Buffer): string {
  return value.toString('utf8');
}

function ownerId(owner: ClaimOwner): string {
  return owner.axis === 'attempt' ? owner.attemptId : owner.legacyAttemptId;
}

function ownerAxis(owner: ClaimOwner): 'attempt' | 'legacy' {
  return owner.axis;
}

function claimRowOwnedBy(
  row: typeof inferenceGenerationClaim.$inferSelect,
  owner: ClaimOwner,
): boolean {
  if (owner.axis === 'attempt') {
    return row.attemptId === owner.attemptId;
  }
  return row.legacyAttemptId === owner.legacyAttemptId;
}

function freezePartial(partial: PartialFacts): PartialFacts {
  return Object.freeze({ ...partial });
}

export function emptyPartialFacts(): PartialFacts {
  return freezePartial({
    issuer: null,
    externalGenerationId: null,
    reportedModel: null,
    reportedProvider: null,
    inputTokens: null,
    generatedTokens: null,
    totalTokens: null,
    reasoningTokens: null,
    cachedRead: null,
    cachedWrite: null,
    costLexeme: null,
    chargedMicrousd: null,
    calculatedMicrousd: null,
  });
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 9_007_199_254_740_991
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

type MutablePartialFacts = {
  -readonly [Key in keyof PartialFacts]: PartialFacts[Key];
};

const MALFORMED_PARTIAL_EVIDENCE = 'malformed_partial_evidence';
const ATTEMPT_ROW_MISSING = 'attempt_row_missing';

export function parseStoredPartialFacts(value: unknown): PartialFacts | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const object = value as Record<string, unknown>;
  const ownKeys = Object.keys(object);
  if (ownKeys.length !== PARTIAL_FIELD_KEYS.length) {
    return null;
  }
  for (const key of ownKeys) {
    if (!(PARTIAL_FIELD_KEYS as readonly string[]).includes(key)) {
      return null;
    }
  }
  const output: MutablePartialFacts = { ...emptyPartialFacts() };
  for (const key of PARTIAL_FIELD_KEYS) {
    const field = object[key];
    if (field === undefined) {
      return null;
    }
    if (
      key === 'issuer' ||
      key === 'externalGenerationId' ||
      key === 'reportedModel' ||
      key === 'reportedProvider' ||
      key === 'costLexeme' ||
      key === 'chargedMicrousd' ||
      key === 'calculatedMicrousd'
    ) {
      if (!isNullableString(field)) {
        return null;
      }
      output[key] = field;
      continue;
    }
    if (field !== null && !isSafeNonNegativeInteger(field)) {
      return null;
    }
    output[key] = field as number | null;
  }
  return freezePartial(output);
}

function readStoredPartialEvidence(value: unknown): PartialFacts | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = parseStoredPartialFacts(value);
  if (parsed === null) {
    throw new Error(MALFORMED_PARTIAL_EVIDENCE);
  }
  return parsed;
}

function readOptionalProvenancePartial(value: unknown | undefined): PartialFacts | null {
  if (value === undefined) {
    return null;
  }
  return readStoredPartialEvidence(value);
}

export function mergeCompatiblePartialFacts(
  existing: PartialFacts | null,
  incoming: PartialFacts,
): Readonly<{ kind: 'ok'; merged: PartialFacts } | { kind: 'conflict' }> {
  const base = existing ?? emptyPartialFacts();
  const merged: MutablePartialFacts = { ...base };
  for (const key of PARTIAL_FIELD_KEYS) {
    const next = incoming[key];
    if (next === null) {
      continue;
    }
    const prior = merged[key];
    if (prior === null) {
      (merged as Record<keyof PartialFacts, PartialFacts[keyof PartialFacts]>)[key] =
        next;
      continue;
    }
    if (prior !== next) {
      return { kind: 'conflict' };
    }
  }
  return { kind: 'ok', merged: freezePartial(merged) };
}

function partialDigest(partial: PartialFacts): string {
  return sha256CanonicalJson(partial);
}

function buildProvenance(
  input: ClaimObservationInput,
): GenerationClaimProvenanceV1 {
  const provenance: GenerationClaimProvenanceV1 = {
    schemaVersion: 1,
    transport: input.observation.transport,
    wireHash: input.observation.wireHash,
    attemptId: input.observation.attemptId,
    observationDigest: input.observation.observationDigest,
    partial: freezePartial(input.partial),
  };
  return Object.freeze(provenance);
}

function assertBoundedJson(value: unknown, maxBytes: number, label: string): void {
  assertJsonEncodable(value);
  const bytes = canonicalJsonUtf8(value);
  if (bytes.length === 0 || bytes.length > maxBytes) {
    throw new Error(`${label}_bounds`);
  }
}

function buildConflictEvidence(
  issuer: string,
  externalGenerationId: string,
  observationDigest: string,
  partial: PartialFacts,
  existing: ClaimOwner,
  incoming: ClaimOwner,
): GenerationClaimConflictEvidenceV1 {
  const evidence: GenerationClaimConflictEvidenceV1 = {
    schemaVersion: 1,
    kind: 'exclusive-generation-collision',
    issuerNamespace: issuer,
    externalGenerationIdDigest: sha256LowerHex(
      encodeOpaqueUtf8(externalGenerationId),
    ),
    observationDigest,
    partialDigest: partialDigest(partial),
    existingOwner: {
      axis: ownerAxis(existing),
      ownerId: ownerId(existing),
    },
    incomingOwner: {
      axis: ownerAxis(incoming),
      ownerId: ownerId(incoming),
    },
  };
  assertBoundedJson(evidence, MAX_CONFLICT_JSON_BYTES, 'conflict_evidence');
  return Object.freeze(evidence);
}

function validateClaimInput(input: ClaimObservationInput): CustodyCode | null {
  if (!ISSUER_PATTERN.test(input.issuer)) {
    return 'invalid-receipt';
  }
  try {
    encodeOpaqueUtf8(input.externalGenerationId);
  } catch {
    return 'invalid-receipt';
  }
  if (
    !WIRE_HASH_PATTERN.test(input.observation.wireHash) ||
    !OBSERVATION_DIGEST_PATTERN.test(input.observation.observationDigest)
  ) {
    return 'invalid-receipt';
  }
  if (
    input.attemptMutation !== null &&
    input.attemptMutation.attemptId !== input.observation.attemptId
  ) {
    return 'invalid-binding';
  }
  if (input.partial.issuer !== null && input.partial.issuer !== input.issuer) {
    return 'invalid-receipt';
  }
  if (
    input.partial.externalGenerationId !== null &&
    input.partial.externalGenerationId !== input.externalGenerationId
  ) {
    return 'invalid-receipt';
  }
  return null;
}

function existingOwnerFromRow(
  row: typeof inferenceGenerationClaim.$inferSelect,
): ClaimOwner {
  if (row.attemptId !== null) {
    return { axis: 'attempt', attemptId: row.attemptId };
  }
  if (row.legacyAttemptId !== null) {
    return { axis: 'legacy', legacyAttemptId: row.legacyAttemptId };
  }
  throw new Error('claim_owner_xor');
}

export async function mergeAndPersistAttemptPartialInTransaction(
  tx: Transaction,
  mutation: ClaimAttemptMutation,
  incoming: PartialFacts,
): Promise<Result<PartialFacts>> {
  const stored = await readAttemptPartial(tx, mutation.attemptId);
  const merged = mergeCompatiblePartialFacts(stored, incoming);
  if (merged.kind === 'conflict') {
    return refused('receipt-conflict');
  }
  try {
    await persistAttemptPartial(tx, mutation, merged.merged);
  } catch {
    return refused('invalid-receipt');
  }
  return ok(merged.merged);
}

async function persistAttemptPartial(
  tx: Transaction,
  mutation: ClaimAttemptMutation,
  partial: PartialFacts,
): Promise<boolean> {
  assertBoundedJson(partial, 16 * 1024, 'partial_evidence');
  const updated = await tx
    .update(inferenceAttempt)
    .set({
      partialEvidence: partial,
      updatedAt: sql`clock_timestamp()`,
    })
    .where(
      and(
        eq(inferenceAttempt.id, mutation.attemptId),
        eq(inferenceAttempt.revision, mutation.expectedRevision),
      ),
    )
    .returning({ revision: inferenceAttempt.revision });
  expectOneAffected(updated.length);
  return true;
}

async function persistAttemptConflict(
  tx: Transaction,
  mutation: ClaimAttemptMutation,
  conflict: GenerationClaimConflictEvidenceV1,
): Promise<boolean> {
  const updated = await tx
    .update(inferenceAttempt)
    .set({
      conflictEvidence: conflict,
      updatedAt: sql`clock_timestamp()`,
    })
    .where(
      and(
        eq(inferenceAttempt.id, mutation.attemptId),
        eq(inferenceAttempt.revision, mutation.expectedRevision),
      ),
    )
    .returning({ revision: inferenceAttempt.revision });
  expectOneAffected(updated.length);
  return true;
}

async function readAttemptPartial(
  tx: Transaction,
  attemptId: string,
): Promise<PartialFacts | null> {
  const [row] = await tx
    .select({ partialEvidence: inferenceAttempt.partialEvidence })
    .from(inferenceAttempt)
    .where(eq(inferenceAttempt.id, attemptId))
    .limit(1);
  if (!row) {
    throw new Error(ATTEMPT_ROW_MISSING);
  }
  return readStoredPartialEvidence(row.partialEvidence);
}

export async function establishGenerationClaimInTransaction(
  tx: Transaction,
  owner: ClaimOwner,
  input: ClaimObservationInput,
): Promise<Result<ClaimEstablishmentOutcome>> {
  const validationCode = validateClaimInput(input);
  if (validationCode !== null) {
    return refused(validationCode);
  }

  let idBuffer: Buffer;
  try {
    idBuffer = encodeOpaqueUtf8(input.externalGenerationId);
  } catch {
    return refused('invalid-receipt');
  }

  const provenance = buildProvenance(input);
  try {
    assertBoundedJson(provenance, 16 * 1024, 'claim_provenance');
  } catch {
    return refused('invalid-receipt');
  }
  const correlationHash = sha256CanonicalJson(provenance);

  const [receiptClaim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(
      and(
        eq(inferenceGenerationClaim.issuerNamespace, input.issuer),
        eq(inferenceGenerationClaim.externalGenerationId, idBuffer),
      ),
    )
    .limit(1);

  const ownerPredicate =
    owner.axis === 'attempt'
      ? eq(inferenceGenerationClaim.attemptId, owner.attemptId)
      : eq(inferenceGenerationClaim.legacyAttemptId, owner.legacyAttemptId);

  const [ownerClaim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(ownerPredicate)
    .limit(1);

  const attemptMutation = input.attemptMutation;

  async function recordConflict(
    existing: ClaimOwner,
    code: Extract<CustodyCode, 'conflict' | 'receipt-conflict'>,
  ): Promise<Result<ClaimEstablishmentOutcome>> {
    const conflictEvidence = buildConflictEvidence(
      input.issuer,
      input.externalGenerationId,
      input.observation.observationDigest,
      input.partial,
      existing,
      owner,
    );
    if (attemptMutation !== null) {
      await persistAttemptConflict(tx, attemptMutation, conflictEvidence);
    }
    return ok({
      kind: 'conflict',
      code,
      conflictEvidence,
    });
  }

  if (ownerClaim) {
    const sameReceipt =
      ownerClaim.issuerNamespace === input.issuer &&
      bufferEquals(ownerClaim.externalGenerationId, idBuffer);
    if (!sameReceipt) {
      return recordConflict(existingOwnerFromRow(ownerClaim), 'receipt-conflict');
    }
  }

  if (receiptClaim) {
    if (!claimRowOwnedBy(receiptClaim, owner)) {
      return recordConflict(existingOwnerFromRow(receiptClaim), 'receipt-conflict');
    }

    const storedPartial =
      owner.axis === 'attempt'
        ? await readAttemptPartial(tx, owner.attemptId)
        : readOptionalProvenancePartial(
            (receiptClaim.provenance as { partial?: unknown } | null)?.partial,
          );
    const merged = mergeCompatiblePartialFacts(storedPartial, input.partial);
    if (merged.kind === 'conflict') {
      return recordConflict(existingOwnerFromRow(receiptClaim), 'receipt-conflict');
    }

    if (attemptMutation !== null) {
      await persistAttemptPartial(tx, attemptMutation, merged.merged);
    }

    return ok({
      kind: 'owned',
      correlationHash: receiptClaim.correlationHash,
      mergedPartial: merged.merged,
    });
  }

  if (ownerClaim) {
    return recordConflict(existingOwnerFromRow(ownerClaim), 'receipt-conflict');
  }

  let mergedPartial: PartialFacts | null = freezePartial(input.partial);
  if (attemptMutation !== null) {
    const storedPartial = await readAttemptPartial(tx, attemptMutation.attemptId);
    const merged = mergeCompatiblePartialFacts(storedPartial, input.partial);
    if (merged.kind === 'conflict') {
      return recordConflict(
        { axis: 'attempt', attemptId: attemptMutation.attemptId },
        'receipt-conflict',
      );
    }
    mergedPartial = merged.merged;
  }

  try {
    const inserted = await tx
      .insert(inferenceGenerationClaim)
      .values({
        issuerNamespace: input.issuer,
        externalGenerationId: idBuffer,
        legacyAttemptId: owner.axis === 'legacy' ? owner.legacyAttemptId : null,
        attemptId: owner.axis === 'attempt' ? owner.attemptId : null,
        observedAt: sql`clock_timestamp()`,
        provenance,
        correlationHash,
      })
      .returning({ correlationHash: inferenceGenerationClaim.correlationHash });
    expectOneAffected(inserted.length);
  } catch (error) {
    throw error instanceof Error ? error : new Error('generation_claim_unique');
  }

  if (attemptMutation !== null && mergedPartial !== null) {
    await persistAttemptPartial(tx, attemptMutation, mergedPartial);
  }

  return ok({
    kind: 'inserted',
    correlationHash,
    mergedPartial,
  });
}

export async function verifyExclusiveClaimForSettledReplay(
  tx: Transaction,
  attemptId: string,
  claimPair: Readonly<{
    issuer: string;
    externalGenerationId: string;
  }> | null,
): Promise<boolean> {
  const [attemptClaim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.attemptId, attemptId))
    .limit(1);

  if (claimPair === null) {
    return attemptClaim === undefined;
  }

  let idBuffer: Buffer;
  try {
    idBuffer = encodeOpaqueUtf8(claimPair.externalGenerationId);
  } catch {
    return false;
  }

  const [pairClaim] = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(
      and(
        eq(inferenceGenerationClaim.issuerNamespace, claimPair.issuer),
        eq(inferenceGenerationClaim.externalGenerationId, idBuffer),
      ),
    )
    .limit(1);

  if (pairClaim === undefined) {
    return false;
  }
  if (
    pairClaim.attemptId !== attemptId ||
    pairClaim.legacyAttemptId !== null
  ) {
    return false;
  }
  if (attemptClaim === undefined) {
    return false;
  }
  if (
    attemptClaim.issuerNamespace !== pairClaim.issuerNamespace ||
    !bufferEquals(
      attemptClaim.externalGenerationId,
      pairClaim.externalGenerationId,
    )
  ) {
    return false;
  }
  return true;
}

export function createGenerationClaimsPort(store: CustodyStore): GenerationClaimsPort {
  const { runLocked } = store;

  return Object.freeze({
    async establishClaim(
      owner: ClaimOwner,
      input: ClaimObservationInput,
    ): Promise<Result<ClaimEstablishmentOutcome>> {
      const locked = await runLocked('finishAttempt', 'settlement', (tx) =>
        establishGenerationClaimInTransaction(tx, owner, input),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },
  });
}

export function externalGenerationIdFromRow(
  row: typeof inferenceGenerationClaim.$inferSelect,
): string {
  return bufferToUtf8(row.externalGenerationId);
}