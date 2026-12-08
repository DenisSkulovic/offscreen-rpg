// Immutable exchange-bound receipt for one live physical send; qualified supplier metadata may establish finality.

import type { OpenRouterGenerationReceipt } from './openrouter-generation.js';

export type LiveReceiptMeasurement = {
  readonly state: 'known';
  readonly name: string;
  readonly value: string;
};

export type LiveExchangeBinding = {
  readonly operationId: string;
  readonly physicalDispatchKey: string;
  readonly logicalAttemptId: string;
  readonly executionInvocationId: string;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly issuer: string;
  readonly billingNamespace: string;
  readonly priceDigest: string;
  readonly wireSha256: string;
  readonly wireSize: number;
};

export type LiveSupplierFinality = 'qualified' | 'unqualified';

export type LiveIdentityConflict = {
  readonly first: string;
  readonly second: string;
};

export type LiveReceiptClassification =
  | { readonly stage: 'identity-only'; readonly providerEffectId: string }
  | {
      readonly stage: 'metadata';
      readonly providerEffectId: string;
      readonly amountLexeme: string;
      readonly measurements: readonly LiveReceiptMeasurement[];
      readonly finality: LiveSupplierFinality;
    }
  | {
      readonly stage: 'unresolved';
      readonly providerEffectId: string | null;
      readonly reason: string;
      readonly diagnostic?: Readonly<Record<string, string>>;
      readonly identityConflict?: LiveIdentityConflict;
    };

export type RuntimeObservationCommitment = {
  readonly kind: 'final_charge' | 'uncertain';
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly measurements: readonly LiveReceiptMeasurement[];
};

export type LiveExchangeReceipt = {
  readonly binding: LiveExchangeBinding;
  readonly classification: LiveReceiptClassification;
  /** Digests committed through qualified runtime observation registration only. */
  readonly runtimeObservationCommitments: ReadonlyMap<
    string,
    RuntimeObservationCommitment
  >;
};

export type LiveRuntimeObservationRegistration = {
  readonly kind: 'final_charge' | 'uncertain';
  readonly evidenceDigest: string;
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly measurements: readonly LiveReceiptMeasurement[];
};

export type LiveExchangeReceiptBuilder = {
  readonly binding: LiveExchangeBinding;
  withIdentity(providerEffectId: string): LiveExchangeReceiptBuilder;
  withMetadata(
    metadata: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }>,
  ): LiveExchangeReceiptBuilder;
  withUnresolved(
    input: Omit<
      Extract<LiveReceiptClassification, { stage: 'unresolved' }>,
      never
    >,
  ): LiveExchangeReceiptBuilder;
  /**
   * Commits one runtime observation digest after validating it against supplier metadata.
   * Callers cannot register a digest without the matching evidence fields.
   */
  commitRuntimeObservation(input: LiveRuntimeObservationRegistration): void;
  build(): LiveExchangeReceipt;
};

function isQualifiedMetadata(
  classification: LiveReceiptClassification,
): classification is Extract<LiveReceiptClassification, { stage: 'metadata' }> & {
  readonly finality: 'qualified';
} {
  return classification.stage === 'metadata' && classification.finality === 'qualified';
}

function measurementsMatch(
  expected: readonly LiveReceiptMeasurement[],
  actual: readonly LiveReceiptMeasurement[],
): boolean {
  if (expected.length !== actual.length) return false;
  return expected.every((left, index) => {
    const right = actual[index]!;
    return (
      left.state === right.state &&
      left.name === right.name &&
      left.value === right.value
    );
  });
}

/** Runtime evidence authentication for live transport (binding + committed observation). */
export function runtimeObservationAuthentic(
  receipt: LiveExchangeReceipt,
  evidenceDigest: string,
): boolean {
  const commitment = receipt.runtimeObservationCommitments.get(evidenceDigest);
  if (commitment === undefined) return false;
  if (commitment.kind === 'uncertain') return true;
  const classification = receipt.classification;
  if (!isQualifiedMetadata(classification)) return false;
  if (commitment.providerEffectId !== classification.providerEffectId) return false;
  if (commitment.amountLexeme !== classification.amountLexeme) return false;
  return measurementsMatch(classification.measurements, commitment.measurements);
}

export function createLiveExchangeReceipt(
  binding: LiveExchangeBinding,
): LiveExchangeReceiptBuilder {
  const commitments = new Map<string, RuntimeObservationCommitment>();
  let classification: LiveReceiptClassification = {
    stage: 'unresolved',
    providerEffectId: null,
    reason: 'pending',
  };
  const api: LiveExchangeReceiptBuilder = {
    binding,
    withIdentity(providerEffectId) {
      classification = { stage: 'identity-only', providerEffectId };
      return api;
    },
    withMetadata(metadata) {
      const measurements: LiveReceiptMeasurement[] = [];
      measurements.push({
        state: 'known',
        name: 'input_tokens',
        value: String(metadata.tokens.prompt),
      });
      measurements.push({
        state: 'known',
        name: 'output_tokens',
        value: String(metadata.tokens.completion),
      });
      classification = {
        stage: 'metadata',
        providerEffectId: metadata.generationId,
        amountLexeme: metadata.totalCostLexeme,
        measurements,
        finality:
          metadata.operationalFinality === 'qualified' ? 'qualified' : 'unqualified',
      };
      return api;
    },
    withUnresolved(input) {
      classification = input;
      return api;
    },
    commitRuntimeObservation(input) {
      if (input.kind === 'final_charge') {
        if (!isQualifiedMetadata(classification)) {
          throw new Error('live final charge requires qualified supplier metadata');
        }
        if (
          input.providerEffectId !== classification.providerEffectId ||
          input.amountLexeme !== classification.amountLexeme ||
          !measurementsMatch(classification.measurements, input.measurements)
        ) {
          throw new Error('live final charge evidence must match qualified supplier receipt');
        }
      }
      commitments.set(input.evidenceDigest, {
        kind: input.kind,
        providerEffectId: input.providerEffectId,
        amountLexeme: input.amountLexeme,
        measurements: input.measurements,
      });
    },
    build() {
      return {
        binding,
        classification,
        runtimeObservationCommitments: new Map(commitments),
      };
    },
  };
  return api;
}