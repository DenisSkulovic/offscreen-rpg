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
  assert.throws(() => {
    builder.commitRuntimeObservation({
      kind: 'final_charge',
      correlation: CORRELATION,
      providerEffectId: 'gen-qualified',
      amountLexeme: '9.99',
      measurements: MATCHING_MEASUREMENTS,
    });
  }, /must match qualified supplier receipt/);
});

test('qualified supplier metadata marks the receipt operationally final', () => {
  const receipt = createLiveExchangeReceipt(BINDING)
    .withIdentity('gen-qualified')
    .withMetadata(QUALIFIED)
    .build();
  assert.equal(receipt.classification.stage, 'metadata');
  assert.equal(receipt.classification.finality, 'qualified');
  assert.equal(receipt.classification.amountLexeme, '0.00046365');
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

const finalDigest = (correlation = CORRELATION) =>
  runtimeEvidenceDigest({
    version: 1,
    correlation,
    providerEffectId: 'gen-qualified',
    amountLexeme: '0.00046365',
    final: true,
    measurements: MATCHING_MEASUREMENTS,
  });

function committedFinalReceipt() {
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
  return builder;
}

test('runtime authentication accepts the committed final charge and a committed uncertain observation, and nothing else', () => {
  const receipt = committedFinalReceipt().build();
  assert.equal(
    runtimeObservationAuthentic(receipt, CORRELATION, finalDigest()),
    true,
  );
  assert.equal(
    runtimeObservationAuthentic(receipt, CORRELATION, 'f'.repeat(64)),
    false,
  );
  const otherCorrelation = { ...CORRELATION, routeId: 'other' };
  assert.equal(
    runtimeObservationAuthentic(
      receipt,
      otherCorrelation,
      finalDigest(otherCorrelation),
    ),
    false,
  );
  const uncertain = createLiveExchangeReceipt(BINDING).withIdentity('gen-x');
  uncertain.commitRuntimeObservation({
    kind: 'uncertain',
    correlation: CORRELATION,
    providerEffectId: null,
    amountLexeme: null,
    measurements: [],
  });
  const uncertainDigest = runtimeEvidenceDigest({
    version: 1,
    correlation: CORRELATION,
    providerEffectId: null,
    amountLexeme: null,
    final: false,
    measurements: [],
  });
  assert.equal(
    runtimeObservationAuthentic(
      uncertain.build(),
      CORRELATION,
      uncertainDigest,
    ),
    true,
  );
});

test('a final charge cannot be committed without qualified metadata, for another correlation, or with other measurements', () => {
  const commit = (
    builder: ReturnType<typeof createLiveExchangeReceipt>,
    measurements = MATCHING_MEASUREMENTS,
    correlation = CORRELATION,
  ) => {
    builder.commitRuntimeObservation({
      kind: 'final_charge',
      correlation,
      providerEffectId: 'gen-qualified',
      amountLexeme: '0.00046365',
      measurements,
    });
  };
  assert.throws(() => {
    commit(createLiveExchangeReceipt(BINDING));
  }, /requires qualified supplier metadata/);
  const qualified = () =>
    createLiveExchangeReceipt(BINDING)
      .withIdentity('gen-qualified')
      .withMetadata(QUALIFIED);
  assert.throws(() => {
    commit(qualified(), [], CORRELATION);
  }, /must match qualified supplier receipt/);
  assert.throws(() => {
    commit(qualified(), MATCHING_MEASUREMENTS, {
      ...CORRELATION,
      routeId: 'other',
    });
  }, /correlation must match exchange binding/);
});

test('a committed final charge no longer authenticates once the receipt is not the qualified charge it committed', () => {
  const changes = [
    (b: ReturnType<typeof createLiveExchangeReceipt>) =>
      b.withUnresolved({
        stage: 'unresolved',
        providerEffectId: null,
        reason: 'lookup_failed',
      }),
    (b: ReturnType<typeof createLiveExchangeReceipt>) =>
      b.withIdentity('gen-other').withMetadata({
        ...QUALIFIED,
        generationId: 'gen-other',
      }),
    (b: ReturnType<typeof createLiveExchangeReceipt>) =>
      b.withMetadata({ ...QUALIFIED, totalCostLexeme: '0.5' }),
    (b: ReturnType<typeof createLiveExchangeReceipt>) =>
      b.withMetadata({ ...QUALIFIED, tokens: { prompt: 1, completion: 1 } }),
  ];
  for (const change of changes) {
    const builder = committedFinalReceipt();
    change(builder);
    assert.equal(
      runtimeObservationAuthentic(builder.build(), CORRELATION, finalDigest()),
      false,
    );
  }
});
