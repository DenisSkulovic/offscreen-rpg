import { sql } from 'drizzle-orm';
import type {
  LiveExchangeBinding,
  LiveExchangeReceipt,
  LiveExchangeReceiptBuilder,
  LiveReceiptClassification,
  LiveReceiptMeasurement,
  PreparedWire,
} from '@offscreen/models/execution';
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
export function liveExchangeBindingOf(
  binding: AttemptBinding,
  wire: Pick<PreparedWire, 'sha256' | 'size'>,
): LiveExchangeBinding {
  return {
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: wire.sha256,
    wireSize: wire.size,
  };
}

/** Live final charges require qualified supplier metadata bound to the same exchange evidence. */
export function settlementObservationKind(
  policy: Pick<WriterPurposePolicy, 'transport'>,
  evidence: StepEvidence,
  liveReceipt?: LiveExchangeReceipt,
): 'final_charge' | 'uncertain' {
  if (policy.transport !== 'live') {
    return evidence.amountLexeme === null ? 'uncertain' : 'final_charge';
  }
  const classification = liveReceipt?.classification;
  if (
    classification?.stage !== 'metadata' ||
    classification.finality !== 'qualified' ||
    evidence.providerEffectId === null ||
    evidence.amountLexeme === null ||
    classification.providerEffectId !== evidence.providerEffectId ||
    classification.amountLexeme !== evidence.amountLexeme
  ) {
    return 'uncertain';
  }
  return 'final_charge';
}

type QualifiedLiveMetadata = {
  readonly stage: 'metadata';
  readonly providerEffectId: string;
  readonly amountLexeme: string;
  readonly measurements: readonly LiveReceiptMeasurement[];
  readonly finality: 'qualified';
};

function isQualifiedLiveMetadata(
  classification: LiveReceiptClassification,
): classification is QualifiedLiveMetadata {
  return classification.stage === 'metadata' && classification.finality === 'qualified';
}

export function registerObservationOnReceipt(
  receipt: LiveExchangeReceiptBuilder,
  input: ObservationInput,
): Observation {
  if (input.kind === 'final_charge') {
    const classification = receipt.build().classification;
    if (!isQualifiedLiveMetadata(classification)) {
      throw new Error('live final charge requires qualified supplier metadata');
    }
    const metadata = classification;
    if (
      input.evidence.providerEffectId !== metadata.providerEffectId ||
      input.evidence.amountLexeme !== metadata.amountLexeme
    ) {
      throw new Error('live final charge evidence must match qualified supplier receipt');
    }
  }
  const observation = buildObservation(input);
  receipt.registerEvidenceDigest(observation.evidence.evidenceDigest);
  return observation;
}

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
async function storedAttemptBinding(
  tx: Parameters<TrustedEvidenceSource['authenticate']>[0],
  attemptId: string,
): Promise<AttemptBinding | undefined> {
  const { rows } = await tx.execute<{ binding: AttemptBinding | null }>(sql`
    select input_manifest -> 'binding' as binding from story_play_step
    where usage_attempt_id = ${attemptId}`);
  const binding = rows[0]?.binding;
  return binding ?? undefined;
}

const bindingMatchesReceipt = (
  stored: AttemptBinding,
  receipt: LiveExchangeBinding,
): boolean =>
  stored.operationId === receipt.operationId &&
  stored.physicalDispatchKey === receipt.physicalDispatchKey &&
  stored.logicalAttemptId === receipt.logicalAttemptId &&
  stored.execution.executionInvocationId === receipt.executionInvocationId &&
  stored.routeId === receipt.routeId &&
  stored.routeVersion === receipt.routeVersion &&
  stored.priceDigest === receipt.priceDigest &&
  stored.issuer === receipt.issuer &&
  stored.billingNamespace === receipt.billingNamespace &&
  stored.execution.bytesDigest === receipt.wireSha256;

/** Script-only correlation check; never authenticates live final charges. */
export function scriptedEvidenceSource(): TrustedEvidenceSource {
  return {
    async authenticate(tx, request) {
      if (request.source !== 'runtime') return { ok: false };
      const stored = await storedAttemptBinding(tx, request.attemptId);
      return stored &&
        usageDigest(correlationOf(stored)) === usageDigest(request.correlation)
        ? { ok: true }
        : { ok: false };
    },
  };
}

/** Exchange-bound receipt for one live send. Caller-observed digests never authenticate themselves. */
export function liveEvidenceSource(
  receipt: LiveExchangeReceipt,
): TrustedEvidenceSource {
  return {
    async authenticate(tx, request) {
      if (request.source !== 'runtime') return { ok: false };
      const stored = await storedAttemptBinding(tx, request.attemptId);
      if (
        stored === undefined ||
        usageDigest(correlationOf(stored)) !== usageDigest(request.correlation) ||
        !bindingMatchesReceipt(stored, receipt.binding)
      ) {
        return { ok: false };
      }
      return receipt.allowedEvidenceDigests.has(request.evidenceDigest)
        ? { ok: true }
        : { ok: false };
    },
  };
}

export function evidenceSourceForTransport(
  policy: Pick<WriterPurposePolicy, 'transport'>,
  receipt?: LiveExchangeReceipt,
): TrustedEvidenceSource {
  if (policy.transport === 'scripted') return scriptedEvidenceSource();
  if (receipt === undefined) {
    throw new Error('live step requires an exchange-bound receipt');
  }
  return liveEvidenceSource(receipt);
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
