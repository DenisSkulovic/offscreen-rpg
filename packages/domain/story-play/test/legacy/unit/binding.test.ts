import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { writerAdmissionPolicy } from '../../../src/legacy/writing/route-policy.js';
import {
  buildAttemptBinding,
  buildStepQuote,
  canonicalDigest,
  liveExchangeBindingOf,
  outcomeOf,
  registerObservationOnReceipt,
  settlementObservationKind,
  type StepEvidence,
} from '../../../src/legacy/writing/steps/binding.js';
import {
  createLiveExchangeReceipt,
  type OpenRouterGenerationReceipt,
} from '@offscreen/models/execution';

// A non-ASCII route id shows the digest does not escape it.
const POLICY = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route-ü',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '3000000',
    outputMicrousdPerMillionTokens: '1',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
}).initialization;

const ID = '00000000-0000-4000-8000-000000000001';
const WIRE = { sha256: 'a'.repeat(64), size: 100 };
const quote = buildStepQuote({
  wire: WIRE,
  maxOutputTokens: 7,
  policy: POLICY,
  executionInvocationId: ID,
  expiresAt: '2030-01-01T00:00:00.000Z',
});
const binding = buildAttemptBinding({
  operation: { operationId: ID, expiresAt: '2029-01-01T00:00:00.000Z' },
  attemptId: 'attempt',
  stepId: 'step',
  try: 2,
  quote,
  deadline: '2031-01-01T00:00:00.000Z',
});

const known = (name: string, value: string) =>
  ({ state: 'known', name, value }) as const;
const TOKENS = [known('input_tokens', '4'), known('output_tokens', '2')];

test('the quote bounds the money upwards and the binding digests that quote', () => {
  // 100 * 3 + 7 / 1e6 microdollars, rounded up.
  assert.equal(quote.boundMicrousd, '301');
  assert.equal(quote.executionBinding.bytesDigest, quote.wireDigest);
  // The earliest of the step, operation and quote deadlines.
  assert.equal(binding.deadline, '2029-01-01T00:00:00.000Z');
  assert.equal(binding.physicalDispatchKey, 'story-play/attempt/step/2');
  assert.equal(binding.logicalAttemptId, '2');
  assert.equal(binding.quoteDigest, canonicalDigest(quote));
  assert.equal(binding.priceDigest, POLICY.priceDigest);
  // Sorted keys, no ASCII escaping.
  assert.equal(
    canonicalDigest({ b: 1, a: 'route-ü' }),
    canonicalDigest({ a: 'route-ü', b: 1 }),
  );
  assert.equal(
    canonicalDigest({ b: 1, a: 'route-ü' }),
    createHash('sha256').update('{"a":"route-ü","b":1}').digest('hex'),
  );
});

test('only a final charge with an effect identity and an amount settles as charged', () => {
  const final: StepEvidence = {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [
      ...TOKENS,
      { state: 'unavailable', name: 'reasoning_tokens' },
      known('cached_tokens', 'not-a-count'),
    ],
  };
  assert.deepEqual(outcomeOf('final_charge', final), {
    kind: 'charged',
    costUsd: '0.01',
    effectId: 'gen-1',
    measurements: { input_tokens: 4, output_tokens: 2 },
  });
  // Unknown is never zero: anything less stays held, with the identity that is known.
  assert.deepEqual(outcomeOf('uncertain', final), {
    kind: 'unknown',
    effectId: 'gen-1',
  });
  assert.deepEqual(
    outcomeOf('final_charge', { ...final, providerEffectId: null }),
    { kind: 'unknown', effectId: null },
  );
  assert.deepEqual(
    outcomeOf('final_charge', { ...final, amountLexeme: null }),
    {
      kind: 'unknown',
      effectId: 'gen-1',
    },
  );
});

const QUALIFIED_METADATA: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }> =
  {
    kind: 'ok',
    generationId: 'gen-1',
    model: 'model-a',
    providerName: 'provider-a',
    totalCostLexeme: '0.01',
    cancelled: false,
    finishReason: 'tool_calls',
    tokens: { prompt: 4, completion: 2 },
    operationalFinality: 'qualified',
  };

const exchange = () =>
  createLiveExchangeReceipt(liveExchangeBindingOf(binding, WIRE)).withIdentity(
    'gen-1',
  );

test('live final charge requires qualified supplier metadata matching the evidence', () => {
  const evidence: StepEvidence = {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: TOKENS,
  };
  const live = { transport: 'live' } as const;
  const qualified = exchange().withMetadata(QUALIFIED_METADATA);
  assert.equal(
    settlementObservationKind(live, evidence, qualified.build()),
    'final_charge',
  );
  for (const [receipt, reported] of [
    // No receipt, or an identity without supplier metadata.
    [undefined, evidence],
    [exchange().build(), evidence],
    // Evidence that differs from the qualified receipt.
    [qualified.build(), { ...evidence, amountLexeme: '0.02' }],
    [qualified.build(), { ...evidence, providerEffectId: 'gen-2' }],
    [qualified.build(), { ...evidence, amountLexeme: null }],
  ] as const) {
    assert.equal(
      settlementObservationKind(live, reported, receipt),
      'uncertain',
    );
  }
  // Scripted: a known amount is final; none is unknown.
  const scripted = { transport: 'scripted' } as const;
  assert.equal(settlementObservationKind(scripted, evidence), 'final_charge');
  assert.equal(
    settlementObservationKind(scripted, { ...evidence, amountLexeme: null }),
    'uncertain',
  );

  // The receipt refuses to commit a final charge it does not qualify.
  assert.throws(() => {
    registerObservationOnReceipt(qualified, {
      kind: 'final_charge',
      binding,
      evidence: { ...evidence, amountLexeme: '0.02' },
    });
  }, /must match qualified supplier receipt/);
  assert.throws(() => {
    registerObservationOnReceipt(exchange(), {
      kind: 'final_charge',
      binding,
      evidence,
    });
  }, /requires qualified supplier metadata/);
  registerObservationOnReceipt(qualified, {
    kind: 'final_charge',
    binding,
    evidence,
  });
  assert.equal(qualified.build().runtimeObservationCommitments.size, 1);
});
