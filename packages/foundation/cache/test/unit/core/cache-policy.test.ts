import assert from 'node:assert/strict';
import test from 'node:test';

import {
  defineCache,
  makeCacheKey,
  validateCacheDefinition,
} from '../../../src/core/index.js';
import type { CacheCodec, CacheDefinition } from '../../../src/core/index.js';

const passthroughCodec: CacheCodec<unknown> = {
  encode(value) {
    return new TextEncoder().encode(String(value));
  },
  decode(bytes) {
    return new TextDecoder().decode(bytes);
  },
};

function validPolicy() {
  return {
    ttlMs: 60_000,
    maxEntryBytes: 4096,
    jitterRatio: 0.1,
    maxActiveKeys: 128,
    maxWaitersPerKey: 8,
    originConcurrency: 4,
    originQueueLimit: 32,
    originQueueTimeoutMs: 5_000,
  } as const;
}

function validDefinition(
  overrides: Partial<CacheDefinition<unknown>> = {},
): CacheDefinition<unknown> {
  return {
    namespace: 'story',
    version: 1,
    consistency: 'expiring',
    codec: passthroughCodec,
    policy: validPolicy(),
    ...overrides,
  };
}

test('invalid config: ttl, maxEntryBytes ceiling, and jitter', () => {
  assert.throws(
    () =>
      validateCacheDefinition(
        validDefinition({ policy: { ...validPolicy(), ttlMs: 0 } }),
      ),
    /ttlMs/,
  );
  assert.throws(
    () =>
      validateCacheDefinition(
        validDefinition({
          policy: { ...validPolicy(), maxEntryBytes: 1_048_577 },
        }),
      ),
    /maxEntryBytes/,
  );
  assert.throws(
    () =>
      validateCacheDefinition(
        validDefinition({ policy: { ...validPolicy(), jitterRatio: 1.01 } }),
      ),
    /jitterRatio/,
  );
  assert.throws(
    () =>
      validateCacheDefinition(
        validDefinition({ policy: { ...validPolicy(), jitterRatio: -0.01 } }),
      ),
    /jitterRatio/,
  );
});

test('defineCache returns the same definition after validation', () => {
  const definition = validDefinition();
  assert.equal(defineCache(definition), definition);
});
