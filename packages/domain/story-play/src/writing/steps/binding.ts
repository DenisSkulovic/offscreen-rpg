import {
  type LiveExchangeBinding,
  type LiveExchangeReceipt,
  type LiveExchangeReceiptBuilder,
  type LiveReceiptMeasurement,
  type PreparedWire,
} from '@offscreen/models/execution';
import type { Outcome } from '@offscreen/usage/composition';
import { sha256Hex } from '../../commands/intent.js';
import {
  quoteInputTokenCeiling,
  type WriterPurposePolicy,
} from '../route-policy.js';

/*
 * Pure builders of what Story Play records about one paid step: the quote it reserved,
 * the binding of the step to that quote and wire, and the outcome it reports to Usage.
 * Every field comes from a named source; digests use sorted keys, no ASCII escaping.
 */

/** The request a quote covers: the exact wire, for the operation it is sent under. */
export interface ExecutionBinding {
  /** The Usage operation id. */
  readonly executionInvocationId: string;
  readonly method: string;
  readonly endpoint: string;
  readonly headerDigest: string;
  readonly bytesDigest: string;
}

export type NativeUnitMaximum =
  | { readonly state: 'known'; readonly unit: string; readonly maximum: string }
  | { readonly state: 'unavailable'; readonly unit: string };

/** The conservative cost of one step: price times the route's native maxima, rounded up. */
export interface Quote {
  readonly version: 1;
  readonly currency: 'USD';
  readonly priceDigest: string;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly issuer: string;
  readonly billingNamespace: string;
  readonly boundMicrousd: string;
  readonly expiresAt: string;
  readonly nativeUnitMaxima: readonly NativeUnitMaximum[];
  readonly wireDigest: string;
  readonly executionBinding: ExecutionBinding;
}

/** The step's reservation: stored in its input manifest and checked before the send. */
export interface AttemptBinding {
  readonly taskNamespace: string;
  readonly taskId: string;
  readonly operationId: string;
  readonly logicalAttemptId: string;
  readonly physicalDispatchKey: string;
  readonly execution: ExecutionBinding;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly priceDigest: string;
  readonly issuer: string;
  readonly billingNamespace: string;
  readonly quoteDigest: string;
  readonly deadline: string;
}

export interface Correlation {
  readonly operationId: string;
  readonly physicalDispatchKey: string;
  readonly logicalAttemptId: string;
  readonly executionInvocationId: string;
  readonly routeId: string;
  readonly issuer: string;
  readonly billingNamespace: string;
}

export type EvidenceMeasurement =
  | { readonly state: 'known'; readonly name: string; readonly value: string }
  | { readonly state: 'unavailable'; readonly name: string };

const sortKeys = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => {
          if (a === b) {
            return 0;
          }
          return a < b ? -1 : 1;
        }),
      )
    : value;

export const canonicalDigest = (value: unknown): string =>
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
      headerDigest: canonicalDigest(FIXED_HEADERS),
      bytesDigest: wire.sha256,
    },
  };
}

export const physicalDispatchKey = (
  attemptId: string,
  stepId: string,
  tryNumber: number,
): string => `story-play/${attemptId}/${stepId}/${String(tryNumber)}`;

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
    quoteDigest: canonicalDigest(quote),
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
export interface StepEvidence {
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly measurements: readonly EvidenceMeasurement[];
}

export interface ObservationInput {
  readonly kind: 'final_charge' | 'uncertain';
  readonly binding: AttemptBinding;
  readonly evidence: StepEvidence;
}

/** The known measurements, by name, as Usage records them. */
const measurementsOf = (evidence: StepEvidence): Record<string, number> =>
  Object.fromEntries(
    evidence.measurements.flatMap((m) =>
      m.state === 'known' && /^[0-9]{1,15}$/.test(m.value)
        ? [[m.name, Number(m.value)]]
        : [],
    ),
  );

/**
 * What Story Play reports to Usage about one sent step. A final charge needs the
 * provider's effect identity; anything less is unknown and stays held.
 */
export function outcomeOf(
  kind: 'final_charge' | 'uncertain',
  evidence: StepEvidence,
): Outcome {
  const { providerEffectId, amountLexeme } = evidence;
  if (kind !== 'final_charge' || providerEffectId === null || amountLexeme === null) {
    return { kind: 'unknown', effectId: providerEffectId };
  }
  return {
    kind: 'charged',
    costUsd: amountLexeme,
    effectId: providerEffectId,
    measurements: measurementsOf(evidence),
  };
}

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

export function registerObservationOnReceipt(
  receipt: LiveExchangeReceiptBuilder,
  input: ObservationInput,
): void {
  receipt.commitRuntimeObservation({
    kind: input.kind,
    correlation: correlationOf(input.binding),
    providerEffectId: input.evidence.providerEffectId,
    amountLexeme: input.evidence.amountLexeme,
    measurements: input.evidence.measurements.filter(
      (measurement): measurement is LiveReceiptMeasurement =>
        measurement.state === 'known',
    ),
  });
}
