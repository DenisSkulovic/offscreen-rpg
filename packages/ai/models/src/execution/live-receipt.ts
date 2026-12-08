// Immutable exchange-bound receipt for one live physical send.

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

/** Supplier operational finality is not established by this implementation. */
export type LiveSupplierFinality = 'unqualified';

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

export type LiveExchangeReceipt = {
  readonly binding: LiveExchangeBinding;
  readonly classification: LiveReceiptClassification;
  /** Registered observation digests authenticated for this exchange. */
  readonly allowedEvidenceDigests: ReadonlySet<string>;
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
  registerEvidenceDigest(digest: string): void;
  build(): LiveExchangeReceipt;
};

export function createLiveExchangeReceipt(
  binding: LiveExchangeBinding,
): LiveExchangeReceiptBuilder {
  const allowed = new Set<string>();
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
      if (metadata.tokens.prompt !== undefined) {
        measurements.push({
          state: 'known',
          name: 'input_tokens',
          value: String(metadata.tokens.prompt),
        });
      }
      if (metadata.tokens.completion !== undefined) {
        measurements.push({
          state: 'known',
          name: 'output_tokens',
          value: String(metadata.tokens.completion),
        });
      }
      classification = {
        stage: 'metadata',
        providerEffectId: metadata.generationId,
        amountLexeme: metadata.totalCostLexeme,
        measurements,
        finality: 'unqualified',
      };
      return api;
    },
    withUnresolved(input) {
      classification = input;
      return api;
    },
    registerEvidenceDigest(digest) {
      allowed.add(digest);
    },
    build() {
      return {
        binding,
        classification,
        allowedEvidenceDigests: new Set(allowed),
      };
    },
  };
  return api;
}