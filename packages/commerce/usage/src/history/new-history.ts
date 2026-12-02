import { eq } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { usageClassificationV1Schema } from '@offscreen/usage-policy/budget-policy';
import type { UsageClassificationV1 } from '@offscreen/usage-policy/budget-policy';
import { computePlanHash } from '../authority/authority.js';
import type { MetricVectorBigint } from '../accounting/accounting.js';
import type {
  CustodyCode,
  KnownFacts,
  PartialFacts,
  Result,
  StoredResult,
} from '../contracts.js';
import { validateStoredDispatchIdentity } from '../execution/dispatch-identity.js';
import {
  canonicalJsonUtf8,
  MAX_FACT_OR_RESULT_JSON_BYTES,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from '../encoding.js';
import { validateOpaqueGenerationId } from '../settlement/generation-claims.js';
import {
  parseStoredPartialFactsStrict,
  validateDeliveredResult,
  validateKnownUsage,
} from '../settlement/observation-validation.js';
import {
  parseSettlementReceiptV1,
  validateStoredTerminalCommitment,
} from '../settlement/terminal-receipts.js';
import { inferenceGenerationClaim } from '../schema/allocations.js';
import type { inferenceAttempt, inferenceOperation } from '../schema/operations.js';

type OperationRow = typeof inferenceOperation.$inferSelect;
type AttemptRow = typeof inferenceAttempt.$inferSelect;

export type NewSettledFact = Readonly<{
  attemptId: string;
  classification: UsageClassificationV1;
  dispatchAtMs: number;
  actual: MetricVectorBigint;
}>;

const DIGEST = /^[0-9a-f]{64}$/;
const PARTIAL_KEYS = [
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
const NULLABLE_KEYS = [
  'reasoningTokens',
  'cachedRead',
  'cachedWrite',
  'calculatedMicrousd',
] as const;
const REQUIRED_KEYS = [
  'issuer',
  'externalGenerationId',
  'reportedModel',
  'reportedProvider',
  'inputTokens',
  'generatedTokens',
  'totalTokens',
  'costLexeme',
  'chargedMicrousd',
] as const;
const PROVENANCE_KEYS = [
  'schemaVersion',
  'transport',
  'wireHash',
  'attemptId',
  'observationDigest',
  'partial',
];

function refused(code: CustodyCode): Result<never> {
  return { kind: 'refused', code };
}

/** Historical classification from the operation's own persisted, hash-verified plan. */
export function classificationFromOperationPlan(
  operation: OperationRow,
): UsageClassificationV1 | null {
  if (typeof operation.plan !== 'object' || operation.plan === null) {
    return null;
  }
  try {
    const plan = operation.plan as { classification?: unknown };
    if (computePlanHash(operation.plan as never) !== operation.planHash) {
      return null;
    }
    const parsed = usageClassificationV1Schema.safeParse(plan.classification);
    if (!parsed.success) {
      return null;
    }
    const c = parsed.data;
    if (
      c.accountId !== operation.accountId ||
      c.storyId !== operation.storyId ||
      c.purpose !== operation.purpose ||
      c.route !== operation.routeId
    ) {
      return null;
    }
    return Object.freeze({
      capability: c.capability,
      route: c.route,
      model: c.model,
      provider: c.provider,
      purpose: c.purpose,
      accountId: c.accountId,
      storyId: c.storyId,
    });
  } catch {
    return null;
  }
}

function exactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length && actual.every((k, i) => k === expected[i])
  );
}

function boundedCanonical(value: unknown): string | null {
  try {
    const bytes = canonicalJsonUtf8(value);
    if (bytes.length === 0 || bytes.length > MAX_FACT_OR_RESULT_JSON_BYTES) {
      return null;
    }
    return bytes.toString('utf8');
  } catch {
    return null;
  }
}

function parseStrictPartial(value: unknown): PartialFacts | null {
  if (!exactKeys(value, PARTIAL_KEYS) || boundedCanonical(value) === null) {
    return null;
  }
  return parseStoredPartialFactsStrict(value);
}

function toKnownFacts(partial: PartialFacts): KnownFacts | null {
  for (const key of REQUIRED_KEYS) {
    if (partial[key] === null) {
      return null;
    }
  }
  const facts = partial as unknown as KnownFacts;
  if (
    facts.issuer.length === 0 ||
    facts.externalGenerationId.length === 0 ||
    !validateOpaqueGenerationId(facts.externalGenerationId) ||
    !validateKnownUsage(facts)
  ) {
    return null;
  }
  return facts;
}

function lookupCandidates(stored: PartialFacts): PartialFacts[] {
  const out = new Map<string, PartialFacts>();
  const present = NULLABLE_KEYS.filter((key) => stored[key] !== null);
  for (let mask = 0; mask < 1 << present.length; mask += 1) {
    const candidate: Record<string, unknown> = { ...stored };
    present.forEach((key, index) => {
      if ((mask & (1 << index)) !== 0) {
        candidate[key] = null;
      }
    });
    out.set(JSON.stringify(candidate), candidate as unknown as PartialFacts);
  }
  return [...out.values()];
}

export async function validateNewSettledFactLocked(
  tx: Transaction,
  attempt: AttemptRow,
  operation: OperationRow,
  dbNowMs: number,
): Promise<Result<NewSettledFact>> {
  // 1. state, plan classification, dispatch time, terminal commitment, dispatch identity.
  if (
    attempt.state !== 'settled' ||
    attempt.operationId !== operation.id ||
    !Number.isSafeInteger(dbNowMs)
  ) {
    return refused('invalid-history');
  }
  const classification = classificationFromOperationPlan(operation);
  if (classification === null) {
    return refused('invalid-history');
  }
  const dispatchAtMs = attempt.dispatchAt?.getTime();
  if (
    dispatchAtMs === undefined ||
    !Number.isSafeInteger(dispatchAtMs) ||
    dispatchAtMs < 0 ||
    dispatchAtMs > dbNowMs
  ) {
    return refused('invalid-history');
  }
  if (
    (attempt.outcome !== 'delivered' && attempt.outcome !== 'failed-known-usage') ||
    validateStoredTerminalCommitment(attempt).kind !== 'ok'
  ) {
    return refused('invalid-history');
  }
  const receipt = parseSettlementReceiptV1(attempt.receipt);
  if (
    receipt === null ||
    receipt.factsDigest === null ||
    !DIGEST.test(receipt.factsDigest) ||
    !DIGEST.test(receipt.observationDigest) ||
    !DIGEST.test(receipt.wireHash) ||
    !DIGEST.test(receipt.dispatchHash) ||
    attempt.dispatchHash === null ||
    !DIGEST.test(attempt.dispatchHash) ||
    attempt.receiptHash === null ||
    !DIGEST.test(attempt.receiptHash) ||
    !DIGEST.test(attempt.wireHash) ||
    receipt.wireHash !== attempt.wireHash ||
    receipt.dispatchHash !== attempt.dispatchHash ||
    !validateStoredDispatchIdentity(operation, attempt)
  ) {
    return refused('invalid-history');
  }

  // 2. exactly one owner claim and its provenance.
  const claims = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.attemptId, attempt.id))
    .limit(2);
  if (claims.length !== 1) {
    return refused('invalid-history');
  }
  const claim = claims[0]!;
  const provenance = claim.provenance as Record<string, unknown>;
  if (
    claim.legacyAttemptId !== null ||
    claim.attemptId !== attempt.id ||
    attempt.conflictEvidence != null ||
    !exactKeys(provenance, PROVENANCE_KEYS) ||
    boundedCanonical(provenance) === null ||
    !DIGEST.test(claim.correlationHash) ||
    sha256CanonicalJson(provenance) !== claim.correlationHash ||
    provenance.schemaVersion !== 1 ||
    provenance.transport !== 'completion' ||
    provenance.wireHash !== attempt.wireHash ||
    provenance.attemptId !== attempt.id ||
    typeof provenance.observationDigest !== 'string' ||
    !DIGEST.test(provenance.observationDigest)
  ) {
    return refused('invalid-history');
  }
  const provPartial = parseStrictPartial(provenance.partial);
  const stored = parseStrictPartial(attempt.partialEvidence);
  if (
    provPartial === null ||
    stored === null ||
    provPartial.issuer === null ||
    provPartial.externalGenerationId === null ||
    stored.issuer === null ||
    stored.externalGenerationId === null ||
    provPartial.issuer !== stored.issuer ||
    provPartial.externalGenerationId !== stored.externalGenerationId ||
    claim.issuerNamespace !== stored.issuer ||
    !validateOpaqueGenerationId(stored.externalGenerationId) ||
    !claim.externalGenerationId.equals(
      Buffer.from(stored.externalGenerationId, 'utf8'),
    )
  ) {
    return refused('invalid-history');
  }
  for (const key of PARTIAL_KEYS) {
    if (provPartial[key] !== null && provPartial[key] !== stored[key]) {
      return refused('invalid-history');
    }
  }

  // 3. exact final KnownFacts.
  let finalFacts: KnownFacts | null = null;
  try {
    if (receipt.transport === 'completion') {
      if (
        receipt.observationDigest !== provenance.observationDigest ||
        boundedCanonical(provPartial) !== boundedCanonical(stored) ||
        sha256CanonicalJson(stored) !== receipt.factsDigest
      ) {
        return refused('invalid-history');
      }
      finalFacts = toKnownFacts(stored);
    } else {
      if (attempt.outcome !== 'failed-known-usage') {
        return refused('invalid-history');
      }
      const matches = lookupCandidates(stored).filter(
        (candidate) => sha256CanonicalJson(candidate) === receipt.factsDigest,
      );
      if (matches.length !== 1) {
        return refused('invalid-history');
      }
      finalFacts = toKnownFacts(matches[0]!);
    }
  } catch {
    return refused('invalid-history');
  }
  if (finalFacts === null) {
    return refused('invalid-history');
  }

  // 4. exact actual vector.
  if (attempt.outcome === 'delivered') {
    if (
      typeof attempt.result !== 'object' ||
      attempt.result === null ||
      !validateDeliveredResult(
        attempt.result as StoredResult,
        attempt.phase,
        finalFacts,
      )
    ) {
      return refused('invalid-history');
    }
  }
  let money: bigint;
  try {
    money = parseCanonicalUnsignedDecimal(finalFacts.chargedMicrousd);
  } catch {
    return refused('invalid-history');
  }
  return {
    kind: 'ok',
    value: Object.freeze({
      attemptId: attempt.id,
      classification,
      dispatchAtMs,
      actual: Object.freeze({
        requests: 1n,
        input_tokens: BigInt(finalFacts.inputTokens),
        generated_tokens: BigInt(finalFacts.generatedTokens),
        microusd: money,
        background_jobs: 0n,
      }),
    }),
  };
}
