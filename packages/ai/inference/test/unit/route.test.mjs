import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkEffectiveBounds,
  envelopeForRecipe,
  inferenceRoute,
  inferenceRouteHash,
  validateRouteObservation,
} from '../../dist/index.js';

/** @returns {import('../../dist/index.js').EffectiveUsageLimits} */
function permissiveLimits(overrides = {}) {
  return {
    maxInputTokensPerRequest: 128_000,
    maxSerializedBytesPerRequest: 32_768,
    maxGeneratedTokensPerRequest: 1024,
    maxReasoningTokensPerRequest: 0,
    maxInputTokensPerOperation: 256_000,
    maxGeneratedTokensPerOperation: 2048,
    maxModelRoundsPerOperation: 2,
    maxReadsPerOperation: 1,
    maxRetainedReadBytes: 8192,
    maxMicrousdPerOperation: '39630',
    maxInFlightDispatches: 1,
    maxBackgroundJobsPerWindow: 0,
    ...overrides,
  };
}

function completeObservation(overrides = {}) {
  return {
    routeHash: inferenceRouteHash,
    effectiveAtMs: 1_000,
    expiresAtMs: 9_000,
    catalog: {
      rowName: 'OpenAI | openai/gpt-4o-mini',
      model: 'openai/gpt-4o-mini',
      baseProvider: 'openai',
      supported: {
        tools: true,
        tool_choice: true,
        structured_outputs: true,
        response_format: true,
        max_tokens: true,
        implicit_cache: true,
      },
      maxInputTokens: 128_000,
      maxOutputTokens: 1024,
      priceMicrousdPerMillion: {
        prompt: 150_000,
        output: 600_000,
        cacheRead: 75_000,
      },
      cacheWriteSurchargeMicrousdPerMillion: null,
      requestFeeMicrousd: 0,
    },
    eligibility: {
      publicEligibleRowCount: 1,
      additionalPrivateEligibleVariantKnownAbsent: true,
    },
    account: {
      zdrEnforced: true,
      zdrSafetyRetentionException: false,
      promptLogging: false,
      responseCache: false,
      byok: false,
      extraServices: false,
      autoTopUp: false,
      isolatedCredential: true,
      externalCreditGuard: true,
    },
    observedIdentity: {
      routeId: 'openrouter:gpt-4o-mini-openai-e1',
      routeRevision: 'if-text-e1.v1',
      priceVersion: 'openrouter-4o-mini-e1.v1',
      model: 'openai/gpt-4o-mini',
      baseProvider: 'openai',
      returnedModel: 'openai/gpt-4o-mini',
      returnedProvider: 'OpenAI',
      issuer: 'openrouter:production',
    },
    ...overrides,
  };
}

test('direct envelope vector', () => {
  const envelope = envelopeForRecipe('direct');
  assert.deepEqual(envelope, {
    requests: '1',
    input_tokens: '128000',
    generated_tokens: '1024',
    microusd: '19815',
    background_jobs: '0',
  });
});

test('read envelope vector', () => {
  const envelope = envelopeForRecipe('read');
  assert.deepEqual(envelope, {
    requests: '2',
    input_tokens: '256000',
    generated_tokens: '2048',
    microusd: '39630',
    background_jobs: '0',
  });
});

test('complete observation allowed inside effective window', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation(),
    5_000,
  );
  assert.equal(result.kind, 'allowed');
  assert.ok(result.semanticObservationBytes instanceof Uint8Array);
  assert.ok(result.semanticObservationBytes.length > 0);
});

test('expired observation refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation(),
    10_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'observation-not-effective');
});

test('missing account flag refused', () => {
  const observation = completeObservation();
  const { zdrEnforced: _removed, ...accountRest } = observation.account;
  const result = validateRouteObservation(
    inferenceRoute,
    { ...observation, account: accountRest },
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('second eligible row count refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      eligibility: {
        publicEligibleRowCount: 2,
        additionalPrivateEligibleVariantKnownAbsent: true,
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('private eligible variant not absent refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      eligibility: {
        publicEligibleRowCount: 1,
        additionalPrivateEligibleVariantKnownAbsent: false,
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('price above ceiling refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      catalog: {
        ...completeObservation().catalog,
        priceMicrousdPerMillion: {
          prompt: 150_001,
          output: 600_000,
          cacheRead: 75_000,
        },
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'price-above-ceiling');
});

test('route hash mismatch refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({ routeHash: 'a'.repeat(64) }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'route-hash-mismatch');
});

test('catalog model mismatch refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      catalog: {
        ...completeObservation().catalog,
        model: 'openai/gpt-4o',
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('unsupported catalog feature refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      catalog: {
        ...completeObservation().catalog,
        supported: {
          ...completeObservation().catalog.supported,
          tools: false,
        },
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('requiresExactPhysicalEndpoint true refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({ requiresExactPhysicalEndpoint: true }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'exact-physical-endpoint-required');
});

test('serialized byte cap below 32768 denies envelope', () => {
  const envelope = envelopeForRecipe('direct');
  const result = checkEffectiveBounds(
    envelope,
    permissiveLimits({ maxSerializedBytesPerRequest: 32_767 }),
  );
  assert.equal(result.kind, 'denied');
  assert.equal(result.code, 'insufficient-serialized-bytes');
});

test('maxMicrousdPerOperation 19814 denies direct envelope', () => {
  const envelope = envelopeForRecipe('direct');
  const result = checkEffectiveBounds(
    envelope,
    permissiveLimits({
      maxMicrousdPerOperation: '19814',
      maxInputTokensPerOperation: 128_000,
      maxGeneratedTokensPerOperation: 1024,
      maxModelRoundsPerOperation: 1,
      maxReadsPerOperation: 0,
      maxRetainedReadBytes: 0,
    }),
  );
  assert.equal(result.kind, 'denied');
  assert.equal(result.code, 'insufficient-microusd');
});

test('maxMicrousdPerOperation 19815 allows direct envelope', () => {
  const envelope = envelopeForRecipe('direct');
  const result = checkEffectiveBounds(
    envelope,
    permissiveLimits({
      maxMicrousdPerOperation: '19815',
      maxInputTokensPerOperation: 128_000,
      maxGeneratedTokensPerOperation: 1024,
      maxModelRoundsPerOperation: 1,
      maxReadsPerOperation: 0,
      maxRetainedReadBytes: 0,
    }),
  );
  assert.equal(result.kind, 'allowed');
});

test('unknown ZDR absent refused', () => {
  const observation = completeObservation();
  const { zdrEnforced: _zdr, ...accountWithoutZdr } = observation.account;
  const result = validateRouteObservation(
    inferenceRoute,
    { ...observation, account: accountWithoutZdr },
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});

test('unknown ZDR wrong literal refused', () => {
  const result = validateRouteObservation(
    inferenceRoute,
    completeObservation({
      account: {
        ...completeObservation().account,
        zdrEnforced: false,
      },
    }),
    5_000,
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-observation');
});