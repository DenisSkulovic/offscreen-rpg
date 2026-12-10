// Provider-free live exchange receipt finality contract.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// Legacy exchange receipt, kept verified until Story Play stops using it (README, known gaps).
import {
  createLiveExchangeReceipt,
  runtimeObservationAuthentic,
  type OpenRouterGenerationReceipt,
} from '../../dist/execution/index.js';
import { runtimeEvidenceDigest } from '../../dist/execution/live-receipt.js';

const QUALIFIED: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }> = {
  kind: 'ok',
  generationId: 'gen-qualified',
  model: 'openai/gpt-4o-mini',
  providerName: 'OpenAI',
  totalCostLexeme: '0.00046365',
  cancelled: false,
  finishReason: 'tool_calls',
  tokens: { prompt: 3031, completion: 15 },
  operationalFinality: 'qualified',
};

const BINDING = {
  operationId: '00000000-0000-4000-8000-000000000011',
  physicalDispatchKey: 'story-play/a/s/1',
  logicalAttemptId: '1',
  executionInvocationId: '00000000-0000-4000-8000-000000000022',
  routeId: 'live',
  routeVersion: '1',
  issuer: 'issuer',
  billingNamespace: 'billing',
  priceDigest: 'p',
  wireSha256: 'w'.repeat(64),
  wireSize: 12,
};

const CORRELATION = {
  operationId: BINDING.operationId,
  physicalDispatchKey: BINDING.physicalDispatchKey,
  logicalAttemptId: BINDING.logicalAttemptId,
  executionInvocationId: BINDING.executionInvocationId,
  routeId: BINDING.routeId,
  issuer: BINDING.issuer,
  billingNamespace: BINDING.billingNamespace,
};

const MATCHING_MEASUREMENTS = [
  { state: 'known' as const, name: 'input_tokens', value: '3031' },
  { state: 'known' as const, name: 'output_tokens', value: '15' },
];

test('runtime observation commitment rejects unmatched final-charge fields', () => {
  const builder = createLiveExchangeReceipt(BINDING)
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED);
  assert.throws(
    () =>
      builder.commitRuntimeObservation({
        kind: 'final_charge',
        correlation: CORRELATION,
        providerEffectId: 'gen-qualified',
        amountLexeme: '9.99',
        measurements: MATCHING_MEASUREMENTS,
      }),
    /must match qualified supplier receipt/,
  );
});

test('qualified supplier metadata marks the receipt operationally final', () => {
  const receipt = createLiveExchangeReceipt(BINDING)
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED)
    .build();
  assert.equal(receipt.classification.stage, 'metadata');
  if (receipt.classification.stage === 'metadata') {
    assert.equal(receipt.classification.finality, 'qualified');
    assert.equal(receipt.classification.amountLexeme, '0.00046365');
  }
});

test('runtime authentication rejects a digest of a different qualified charge', () => {
  const builder = createLiveExchangeReceipt(BINDING)
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED);
  builder.commitRuntimeObservation({
    kind: 'final_charge',
    correlation: CORRELATION,
    providerEffectId: 'gen-qualified',
    amountLexeme: '0.00046365',
    measurements: MATCHING_MEASUREMENTS,
  });
  const receipt = builder.build();
  const otherChargeDigest = runtimeEvidenceDigest({
    version: 1,
    correlation: CORRELATION,
    providerEffectId: 'gen-qualified',
    amountLexeme: '9.99',
    final: true,
    measurements: MATCHING_MEASUREMENTS,
  });
  assert.equal(
    runtimeObservationAuthentic(receipt, CORRELATION, otherChargeDigest),
    false,
  );
});

test('uncertain registration cannot authenticate a fabricated final-charge digest', () => {
  const builder = createLiveExchangeReceipt(BINDING)
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED);
  builder.commitRuntimeObservation({
    kind: 'uncertain',
    correlation: CORRELATION,
    providerEffectId: 'gen-qualified',
    amountLexeme: null,
    measurements: [],
  });
  const receipt = builder.build();
  const forgedFinalDigest = runtimeEvidenceDigest({
    version: 1,
    correlation: CORRELATION,
    providerEffectId: 'gen-qualified',
    amountLexeme: '0.00046365',
    final: true,
    measurements: MATCHING_MEASUREMENTS,
  });
  assert.equal(
    runtimeObservationAuthentic(receipt, CORRELATION, forgedFinalDigest),
    false,
  );
});
