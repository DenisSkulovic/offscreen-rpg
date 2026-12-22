// Immutable exchange-bound receipt for one live physical send; qualified supplier metadata may establish finality.

import { createHash } from 'node:crypto';

/** The qualified generation record a receipt is built from. */
export interface OpenRouterGenerationReceipt {
  readonly kind: 'ok';
  readonly generationId: string;
  readonly model: string;
  readonly providerName: string;
  readonly totalCostLexeme: string;
  readonly cancelled: false;
  readonly finishReason:
    'stop' | 'length' | 'tool_calls' | 'content_filter' | 'function_call';
  readonly tokens: { readonly prompt: number; readonly completion: number };
  readonly operationalFinality: 'qualified';
  readonly diagnostic?: Readonly<Record<string, string>>;
}

/** Correlation facts embedded in Usage runtime evidence (schemas evidenceSchema). */
export interface LiveRuntimeEvidenceCorrelation {
  readonly operationId: string;
  readonly physicalDispatchKey: string;
  readonly logicalAttemptId: string;
  readonly executionInvocationId: string;
  readonly routeId: string;
  readonly issuer: string;
  readonly billingNamespace: string;
}

/** Mirrors Usage `canonicalDigest` / `canonicalJson` for evidence bodies (schemas.ts). */
function canonicalJson(value: unknown): string {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === 'bigint') {
    return JSON.stringify(value.toString());
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('Non-integer number is not canonical');
    }
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const members = Object.entries(value)
      .sort(([a], [b]) => {
        if (a === b) {
          return 0;
        }
        return a < b ? -1 : 1;
      })
      .map(([key, entry]) => {
        if (entry === undefined) {
          throw new TypeError('undefined is not canonical');
        }
        return `${JSON.stringify(key)}:${canonicalJson(entry)}`;
      });
    return `{${members.join(',')}}`;
  }
  throw new TypeError('Value is not canonical');
}

export function runtimeEvidenceDigest(body: {
  readonly version: 1;
  readonly correlation: LiveRuntimeEvidenceCorrelation;
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly final: boolean;
  readonly measurements: readonly LiveReceiptMeasurement[];
}): string {
  const { correlation, ...rest } = body;
  return createHash('sha256')
    .update(
      canonicalJson({
        version: rest.version,
        ...correlation,
        providerEffectId: rest.providerEffectId,
        amountLexeme: rest.amountLexeme,
        final: rest.final,
        measurements: rest.measurements,
      }),
      'utf8',
    )
    .digest('hex');
}

export interface LiveReceiptMeasurement {
  readonly state: 'known';
  readonly name: string;
  readonly value: string;
}

export interface LiveExchangeBinding {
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
}

export type LiveSupplierFinality = 'qualified' | 'unqualified';

export interface LiveIdentityConflict {
  readonly first: string;
  readonly second: string;
}

export type LiveReceiptClassification =
  | { readonly stage: 'identity-only'; readonly providerEffectId: string }
  | {
      readonly stage: 'metadata';
      readonly providerEffectId: string;
      readonly amountLexeme: string;
      readonly measurements: readonly LiveReceiptMeasurement[];
      readonly finality: LiveSupplierFinality;
      readonly diagnostic?: Readonly<Record<string, string>>;
    }
  | {
      readonly stage: 'unresolved';
      readonly providerEffectId: string | null;
      readonly reason: string;
      readonly diagnostic?: Readonly<Record<string, string>>;
      readonly identityConflict?: LiveIdentityConflict;
    };

export interface RuntimeObservationCommitment {
  readonly kind: 'final_charge' | 'uncertain';
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly measurements: readonly LiveReceiptMeasurement[];
}

export interface LiveExchangeReceipt {
  readonly binding: LiveExchangeBinding;
  readonly classification: LiveReceiptClassification;
  /** Digests committed through qualified runtime observation registration only. */
  readonly runtimeObservationCommitments: ReadonlyMap<
    string,
    RuntimeObservationCommitment
  >;
}

export interface LiveRuntimeObservationRegistration {
  readonly kind: 'final_charge' | 'uncertain';
  readonly correlation: LiveRuntimeEvidenceCorrelation;
  readonly providerEffectId: string | null;
  readonly amountLexeme: string | null;
  readonly measurements: readonly LiveReceiptMeasurement[];
}

export interface LiveExchangeReceiptBuilder {
  readonly binding: LiveExchangeBinding;
  withIdentity(providerEffectId: string): LiveExchangeReceiptBuilder;
  withMetadata(
    metadata: OpenRouterGenerationReceipt,
    diagnostic?: Readonly<Record<string, string>>,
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
}

function isQualifiedMetadata(
  classification: LiveReceiptClassification,
): classification is Extract<
  LiveReceiptClassification,
  { stage: 'metadata' }
> & {
  readonly finality: 'qualified';
} {
  return (
    classification.stage === 'metadata' &&
    classification.finality === 'qualified'
  );
}

function measurementsMatch(
  expected: readonly LiveReceiptMeasurement[],
  actual: readonly LiveReceiptMeasurement[],
): boolean {
  if (expected.length !== actual.length) {
    return false;
  }
  return expected.every((left, index) => {
    const right = actual[index];
    return right?.name === left.name && right.value === left.value;
  });
}

function correlationMatchesBinding(
  correlation: LiveRuntimeEvidenceCorrelation,
  binding: LiveExchangeBinding,
): boolean {
  return (
    correlation.operationId === binding.operationId &&
    correlation.physicalDispatchKey === binding.physicalDispatchKey &&
    correlation.logicalAttemptId === binding.logicalAttemptId &&
    correlation.executionInvocationId === binding.executionInvocationId &&
    correlation.routeId === binding.routeId &&
    correlation.issuer === binding.issuer &&
    correlation.billingNamespace === binding.billingNamespace
  );
}

function digestForCommitment(
  correlation: LiveRuntimeEvidenceCorrelation,
  commitment: RuntimeObservationCommitment,
): string {
  return runtimeEvidenceDigest({
    version: 1,
    correlation,
    providerEffectId: commitment.providerEffectId,
    amountLexeme: commitment.amountLexeme,
    final: commitment.kind === 'final_charge',
    measurements: commitment.measurements,
  });
}

/** Runtime evidence authentication for live transport (binding + committed observation). */
export function runtimeObservationAuthentic(
  receipt: LiveExchangeReceipt,
  correlation: LiveRuntimeEvidenceCorrelation,
  evidenceDigest: string,
): boolean {
  const commitment = receipt.runtimeObservationCommitments.get(evidenceDigest);
  if (commitment === undefined) {
    return false;
  }
  if (!correlationMatchesBinding(correlation, receipt.binding)) {
    return false;
  }
  if (digestForCommitment(correlation, commitment) !== evidenceDigest) {
    return false;
  }
  if (commitment.kind === 'uncertain') {
    return true;
  }
  const classification = receipt.classification;
  if (!isQualifiedMetadata(classification)) {
    return false;
  }
  if (commitment.providerEffectId !== classification.providerEffectId) {
    return false;
  }
  if (commitment.amountLexeme !== classification.amountLexeme) {
    return false;
  }
  return measurementsMatch(
    classification.measurements,
    commitment.measurements,
  );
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
    withMetadata(metadata, diagnostic) {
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
        finality: metadata.operationalFinality,
        ...(diagnostic === undefined ? {} : { diagnostic }),
      };
      return api;
    },
    withUnresolved(input) {
      classification = input;
      return api;
    },
    commitRuntimeObservation(input) {
      if (!correlationMatchesBinding(input.correlation, binding)) {
        throw new Error(
          'runtime observation correlation must match exchange binding',
        );
      }
      if (input.kind === 'final_charge') {
        if (!isQualifiedMetadata(classification)) {
          throw new Error(
            'live final charge requires qualified supplier metadata',
          );
        }
        if (
          input.providerEffectId !== classification.providerEffectId ||
          input.amountLexeme !== classification.amountLexeme ||
          !measurementsMatch(classification.measurements, input.measurements)
        ) {
          throw new Error(
            'live final charge evidence must match qualified supplier receipt',
          );
        }
      }
      const commitment: RuntimeObservationCommitment = {
        kind: input.kind,
        providerEffectId: input.providerEffectId,
        amountLexeme: input.amountLexeme,
        measurements: input.measurements,
      };
      const evidenceDigest = digestForCommitment(input.correlation, commitment);
      commitments.set(evidenceDigest, commitment);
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
