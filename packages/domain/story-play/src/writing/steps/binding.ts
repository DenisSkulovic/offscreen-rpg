import { sql } from 'drizzle-orm';
import type { PreparedWire } from '@offscreen/models/execution';
import type {
  AttemptBinding,
  Correlation,
  Observation,
  Quote,
  TrustedClose,
  TrustedEvidenceSource,
} from '@offscreen/usage/composition';
import { sha256Hex } from '../../commands/intent.js';
import {
  quoteInputTokenCeiling,
  type WriterPurposePolicy,
} from '../route-policy.js';

/*
 * Pure builders of the Usage step inputs; every field comes from a named source. Usage
 * compares the quote, close-binding and correlation digests with its own, so the digest
 * here must equal Usage's canonical digest: sorted keys, no ASCII escaping.
 */

const sortKeys = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      )
    : value;

export const usageDigest = (value: unknown): string =>
  sha256Hex(JSON.stringify(value, sortKeys));

/** The fixed, secret-free headers of the one provider request. */
const FIXED_HEADERS = { 'content-type': 'application/json' } as const;
const MILLION = 1_000_000n;

/** Upper bound of the input tokens: a token covers at least one byte of the wire. */
export const inputUnits = (wireBytes: number): bigint => BigInt(wireBytes);

export interface StepQuoteInput {
  readonly wire: Pick<PreparedWire, 'sha256' | 'size'>;
  readonly maxOutputTokens: number;
  readonly policy: WriterPurposePolicy;
  /** The invocation the operation was opened with. */
  readonly executionInvocationId: string;
  readonly expiresAt: string;
}

export function buildStepQuote(input: StepQuoteInput): Quote {
  const { wire, maxOutputTokens, policy } = input;
  const units = quoteInputTokenCeiling(policy, wire.size);
  const perMillion =
    units * BigInt(policy.unitPrices.inputMicrousdPerMillionTokens) +
    BigInt(maxOutputTokens) *
      BigInt(policy.unitPrices.outputMicrousdPerMillionTokens);
  return {
    version: 1,
    currency: 'USD',
    priceDigest: policy.priceDigest,
    routeId: policy.routeId,
    routeVersion: policy.routeVersion,
    issuer: policy.issuer,
    billingNamespace: policy.billingNamespace,
    boundMicrousd: ((perMillion + MILLION - 1n) / MILLION).toString(),
    expiresAt: input.expiresAt,
    nativeUnitMaxima: [
      { state: 'known', unit: 'input_tokens', maximum: units.toString() },
      {
        state: 'known',
        unit: 'output_tokens',
        maximum: String(maxOutputTokens),
      },
    ],
    wireDigest: wire.sha256,
    executionBinding: {
      executionInvocationId: input.executionInvocationId,
      method: 'POST',
      endpoint: policy.endpoint,
      headerDigest: usageDigest(FIXED_HEADERS),
      bytesDigest: wire.sha256,
    },
  };
}

export const physicalDispatchKey = (
  attemptId: string,
  stepId: string,
  tryNumber: number,
): string => `story-play/${attemptId}/${stepId}/${tryNumber}`;

export interface AttemptBindingInput {
  /** The attempt's Usage operation; its expiry is the attempt deadline. */
  readonly operation: {
    readonly operationId: string;
    readonly expiresAt: string;
  };
  readonly attemptId: string;
  readonly stepId: string;
  readonly try: number;
  readonly quote: Quote;
  /** The step deadline. */
  readonly deadline: string;
}

export function buildAttemptBinding(
  input: AttemptBindingInput,
): AttemptBinding {
  const { operation, quote } = input;
  const deadline = Math.min(
    Date.parse(input.deadline),
    Date.parse(operation.expiresAt),
    Date.parse(quote.expiresAt),
  );
  return {
    taskNamespace: 'story-play',
    taskId: input.attemptId,
    operationId: operation.operationId,
    logicalAttemptId: String(input.try),
    physicalDispatchKey: physicalDispatchKey(
      input.attemptId,
      input.stepId,
      input.try,
    ),
    execution: quote.executionBinding,
    routeId: quote.routeId,
    routeVersion: quote.routeVersion,
    priceDigest: quote.priceDigest,
    issuer: quote.issuer,
    billingNamespace: quote.billingNamespace,
    quoteDigest: usageDigest(quote),
    deadline: new Date(deadline).toISOString(),
  };
}

export const correlationOf = (binding: AttemptBinding): Correlation => ({
  operationId: binding.operationId,
  physicalDispatchKey: binding.physicalDispatchKey,
  logicalAttemptId: binding.logicalAttemptId,
  executionInvocationId: binding.execution.executionInvocationId,
  routeId: binding.routeId,
  issuer: binding.issuer,
  billingNamespace: binding.billingNamespace,
});

/** Correlation facts and measurements only; never a payload. */
export type StepEvidence = Pick<
  Observation['evidence'],
  'providerEffectId' | 'amountLexeme' | 'measurements'
>;

export interface ObservationInput {
  readonly kind: 'final_charge' | 'uncertain';
  readonly binding: AttemptBinding;
  readonly evidence: StepEvidence;
  /** The operation's actor, as Usage records on its own runtime observations. */
  readonly actorId: string;
  readonly source: 'runtime';
  readonly observedAt: string;
}

/** Never requests a hold: Usage decides holds from the kind and the evidence. */
export function buildObservation(input: ObservationInput): Observation {
  const { providerEffectId, amountLexeme, measurements } = input.evidence;
  const evidence = {
    version: 1 as const,
    ...correlationOf(input.binding),
    providerEffectId,
    amountLexeme,
    final: input.kind === 'final_charge',
    measurements,
  };
  return {
    kind: input.kind,
    evidence: { ...evidence, evidenceDigest: usageDigest(evidence) },
    actorId: input.actorId,
    source: input.source,
    observedAt: input.observedAt,
    requiresHold: false,
    holdLaneRevision: null,
  };
}

/**
 * Authenticates a runtime observation only when its correlation equals the binding T1
 * stored for that Usage attempt. The caller holds the attempt lock. The live source is
 * the provider adapter's evidence and is not built.
 */
export function scriptedEvidenceSource(): TrustedEvidenceSource {
  return {
    async authenticate(tx, request) {
      if (request.source !== 'runtime') return { ok: false };
      const { rows } = await tx.execute<{
        binding: AttemptBinding | null;
      }>(sql`
        select input_manifest -> 'binding' as binding from story_play_step
        where usage_attempt_id = ${request.attemptId}`);
      const binding = rows[0]?.binding;
      return binding &&
        usageDigest(correlationOf(binding)) === usageDigest(request.correlation)
        ? { ok: true }
        : { ok: false };
    },
  };
}

export function buildTrustedClose(operation: {
  readonly executionInvocationId: string;
}): TrustedClose {
  const { executionInvocationId } = operation;
  return {
    executionInvocationId,
    // Usage stores exactly this object as the operation's execution binding.
    expectedBindingDigest: usageDigest({ executionInvocationId }),
  };
}
