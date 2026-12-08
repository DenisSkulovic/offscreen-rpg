// Provider-free live exchange receipt finality contract.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createLiveExchangeReceipt,
  type OpenRouterGenerationReceipt,
} from '../../dist/execution/index.js';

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

test('runtime observation commitment rejects unmatched final-charge fields', () => {
  const builder = createLiveExchangeReceipt({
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
  })
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED);
  assert.throws(
    () =>
      builder.commitRuntimeObservation({
        kind: 'final_charge',
        evidenceDigest: 'a'.repeat(64),
        providerEffectId: 'gen-qualified',
        amountLexeme: '9.99',
        measurements: [
          { state: 'known', name: 'input_tokens', value: '3031' },
          { state: 'known', name: 'output_tokens', value: '15' },
        ],
      }),
    /must match qualified supplier receipt/,
  );
});

test('qualified supplier metadata marks the receipt operationally final', () => {
  const receipt = createLiveExchangeReceipt({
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
  })
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED)
    .build();
  assert.equal(receipt.classification.stage, 'metadata');
  if (receipt.classification.stage === 'metadata') {
    assert.equal(receipt.classification.finality, 'qualified');
    assert.equal(receipt.classification.amountLexeme, '0.00046365');
  }
});