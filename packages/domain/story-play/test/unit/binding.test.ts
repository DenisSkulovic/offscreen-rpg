import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import {
  buildAttemptBinding,
  buildObservation,
  buildStepQuote,
  buildTrustedClose,
  correlationOf,
  liveEvidenceSource,
  registerObservationOnReceipt,
  scriptedEvidenceSource,
} from '../../src/writing/steps/binding.js';
import {
  createLiveExchangeReceipt,
  type OpenRouterGenerationReceipt,
} from '@offscreen/models/execution';
import { settlementObservationKind } from '../../src/writing/steps/binding.js';

// Usage's own parsers and digest, loaded beside the composition entry.
const load = createRequire(__filename);
const usage = <T>(file: string): T =>
  load(
    join(dirname(load.resolve('@offscreen/usage/composition')), '..', file),
  ) as T;
const { canonicalDigest } = usage<{
  canonicalDigest(value: unknown): string;
}>('schemas.js');
const { parseReserve } = usage<{
  parseReserve(id: string, binding: unknown, quote: unknown): object;
}>('operations.js');
const { parseObservation, planNonFinal } = usage<{
  parseObservation(id: string, c: unknown, o: unknown): object;
  planNonFinal(facts: object): { toUncertain: boolean; reasons: string[] };
}>('settlement.js');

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
const quote = buildStepQuote({
  wire: { sha256: 'a'.repeat(64), size: 100 },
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

test('the quote bounds the money upwards and Usage accepts quote and binding', () => {
  // 100 * 3 + 7 / 1e6 microdollars, rounded up.
  assert.equal(quote.boundMicrousd, '301');
  assert.equal(quote.executionBinding.bytesDigest, quote.wireDigest);
  assert.equal(binding.deadline, '2029-01-01T00:00:00.000Z');
  assert.equal(binding.physicalDispatchKey, 'story-play/attempt/step/2');
  const parsed = parseReserve(ID, binding, quote) as { quoteDigest: string };
  assert.equal(parsed.quoteDigest, binding.quoteDigest);
  assert.equal(
    buildTrustedClose({ executionInvocationId: ID }).expectedBindingDigest,
    canonicalDigest({ executionInvocationId: ID }),
  );
});

test('an uncertain observation parses, requests no hold and retains the reservation', () => {
  const observation = buildObservation({
    kind: 'uncertain',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: null,
      measurements: [],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.equal(observation.requiresHold, false);
  assert.equal(observation.evidence.final, false);
  assert.ok(
    !('status' in parseObservation(ID, correlationOf(binding), observation)),
  );
  const plan = planNonFinal({ state: 'dispatch_committed', claim: 'assign' });
  assert.equal(plan.toUncertain, true);
});

test('the live source authenticates only registered exchange-bound digests', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const request = {
    source: 'runtime' as const,
    actorId: 'user',
    attemptId: ID,
    correlation: correlationOf(binding),
    evidenceDigest: 'b'.repeat(64),
  };
  const receipt = createLiveExchangeReceipt({
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  })
    .withIdentity('gen-1')
    .build();
  assert.deepEqual(
    await liveEvidenceSource(receipt).authenticate(tx(binding), request),
    {
      ok: false,
    },
  );
  const registered = createLiveExchangeReceipt({
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  });
  const observation = registerObservationOnReceipt(registered, {
    kind: 'uncertain',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: null,
      measurements: [],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.deepEqual(
    await liveEvidenceSource(registered.build()).authenticate(tx(binding), {
      ...request,
      evidenceDigest: observation.evidence.evidenceDigest,
    }),
    { ok: true },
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

test('live source rejects a qualified charge digest that does not match committed evidence', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const exchange = {
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  };
  const builder = createLiveExchangeReceipt(exchange)
    .withIdentity('gen-1')
    .withMetadata(QUALIFIED_METADATA);
  registerObservationOnReceipt(builder, {
    kind: 'final_charge',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: '0.01',
      measurements: [
        { state: 'known', name: 'input_tokens', value: '4' },
        { state: 'known', name: 'output_tokens', value: '2' },
      ],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  const otherCharge = buildObservation({
    kind: 'final_charge',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: '9.99',
      measurements: [
        { state: 'known', name: 'input_tokens', value: '4' },
        { state: 'known', name: 'output_tokens', value: '2' },
      ],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.deepEqual(
    await liveEvidenceSource(builder.build()).authenticate(tx(binding), {
      source: 'runtime',
      actorId: 'user',
      attemptId: ID,
      correlation: correlationOf(binding),
      evidenceDigest: otherCharge.evidence.evidenceDigest,
    }),
    { ok: false },
  );
});

test('live source rejects a final-charge digest after only uncertain registration', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const exchange = {
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  };
  const builder = createLiveExchangeReceipt(exchange)
    .withIdentity('gen-1')
    .withMetadata(QUALIFIED_METADATA);
  registerObservationOnReceipt(builder, {
    kind: 'uncertain',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: null,
      measurements: [],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  const forgedFinal = buildObservation({
    kind: 'final_charge',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: '0.01',
      measurements: [
        { state: 'known', name: 'input_tokens', value: '4' },
        { state: 'known', name: 'output_tokens', value: '2' },
      ],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.deepEqual(
    await liveEvidenceSource(builder.build()).authenticate(tx(binding), {
      source: 'runtime',
      actorId: 'user',
      attemptId: ID,
      correlation: correlationOf(binding),
      evidenceDigest: forgedFinal.evidence.evidenceDigest,
    }),
    { ok: false },
  );
});

test('live source rejects a fabricated final-charge digest without runtime observation commitment', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const exchange = {
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  };
  const receipt = createLiveExchangeReceipt(exchange)
    .withIdentity('gen-1')
    .withMetadata(QUALIFIED_METADATA)
    .build();
  const forged = buildObservation({
    kind: 'final_charge',
    binding,
    evidence: {
      providerEffectId: 'gen-1',
      amountLexeme: '9.99',
      measurements: [],
    },
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.deepEqual(
    await liveEvidenceSource(receipt).authenticate(tx(binding), {
      source: 'runtime',
      actorId: 'user',
      attemptId: ID,
      correlation: correlationOf(binding),
      evidenceDigest: forged.evidence.evidenceDigest,
    }),
    { ok: false },
  );
});

test('live final charge requires qualified supplier metadata on the receipt', () => {
  const exchange = {
    operationId: binding.operationId,
    physicalDispatchKey: binding.physicalDispatchKey,
    logicalAttemptId: binding.logicalAttemptId,
    executionInvocationId: binding.execution.executionInvocationId,
    routeId: binding.routeId,
    routeVersion: binding.routeVersion,
    issuer: binding.issuer,
    billingNamespace: binding.billingNamespace,
    priceDigest: binding.priceDigest,
    wireSha256: quote.wireDigest,
    wireSize: 100,
  };
  const builder = createLiveExchangeReceipt(exchange)
    .withIdentity('gen-1')
    .withMetadata(QUALIFIED_METADATA);
  const evidence = {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [
      { state: 'known' as const, name: 'input_tokens', value: '4' },
      { state: 'known' as const, name: 'output_tokens', value: '2' },
    ],
  };
  assert.equal(
    settlementObservationKind({ transport: 'live' }, evidence, builder.build()),
    'final_charge',
  );
  assert.throws(
    () =>
      registerObservationOnReceipt(builder, {
        kind: 'final_charge',
        binding,
        evidence: { ...evidence, amountLexeme: '0.02' },
        actorId: 'user',
        source: 'runtime',
        observedAt: '2028-01-01T00:00:00.000Z',
      }),
    /must match qualified supplier receipt/,
  );
  const observation = registerObservationOnReceipt(builder, {
    kind: 'final_charge',
    binding,
    evidence,
    actorId: 'user',
    source: 'runtime',
    observedAt: '2028-01-01T00:00:00.000Z',
  });
  assert.equal(observation.kind, 'final_charge');
  assert.equal(observation.evidence.final, true);
});

test('the live source rejects a mismatched wire or route revision', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const observation = registerObservationOnReceipt(
    createLiveExchangeReceipt({
      operationId: binding.operationId,
      physicalDispatchKey: binding.physicalDispatchKey,
      logicalAttemptId: binding.logicalAttemptId,
      executionInvocationId: binding.execution.executionInvocationId,
      routeId: binding.routeId,
      routeVersion: 'other',
      issuer: binding.issuer,
      billingNamespace: binding.billingNamespace,
      priceDigest: binding.priceDigest,
      wireSha256: quote.wireDigest,
      wireSize: 100,
    }),
    {
      kind: 'uncertain',
      binding,
      evidence: {
        providerEffectId: 'gen-1',
        amountLexeme: null,
        measurements: [],
      },
      actorId: 'user',
      source: 'runtime',
      observedAt: '2028-01-01T00:00:00.000Z',
    },
  );
  assert.deepEqual(
    await liveEvidenceSource(
      createLiveExchangeReceipt({
        operationId: binding.operationId,
        physicalDispatchKey: binding.physicalDispatchKey,
        logicalAttemptId: binding.logicalAttemptId,
        executionInvocationId: binding.execution.executionInvocationId,
        routeId: binding.routeId,
        routeVersion: 'other',
        issuer: binding.issuer,
        billingNamespace: binding.billingNamespace,
        priceDigest: binding.priceDigest,
        wireSha256: quote.wireDigest,
        wireSize: 100,
      }).build(),
    ).authenticate(tx(binding), {
      source: 'runtime',
      actorId: 'user',
      attemptId: ID,
      correlation: correlationOf(binding),
      evidenceDigest: observation.evidence.evidenceDigest,
    }),
    { ok: false },
  );
});

test('the scripted source authenticates only the stored binding of a runtime observation', async () => {
  const tx = (stored: unknown) =>
    ({
      execute: async () => ({ rows: [{ binding: stored }] }),
    }) as unknown as Tx;
  const request = {
    source: 'runtime' as const,
    actorId: 'user',
    attemptId: ID,
    correlation: correlationOf(binding),
    evidenceDigest: 'b'.repeat(64),
  };
  const source = scriptedEvidenceSource();
  assert.deepEqual(await source.authenticate(tx(binding), request), {
    ok: true,
  });
  for (const [stored, asked] of [
    [{ ...binding, physicalDispatchKey: 'other' }, request],
    [null, request],
    [binding, { ...request, source: 'operator' as const }],
  ] as const) {
    assert.deepEqual(await source.authenticate(tx(stored), asked), {
      ok: false,
    });
  }
});
