import assert from 'node:assert/strict';
import test from 'node:test';

import { createTransport } from '../../dist/execution/index.js';
import {
  costFromMetadata,
  quantityFromUsage,
} from '../../dist/execution/native-mapping.js';
import {
  isLaneJson,
  sanitizeCost,
  sanitizeQuantity,
} from '../../dist/execution/result.js';
import { createStreamGuard } from '../../dist/execution/stream-guard.js';

const BASE = 'https://provider.invalid/api/v1';
const URL_OK = `${BASE}/chat/completions`;
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: ['x-generation-id'],
};
const ctx = () => ({
  consume: () => true,
  onEffectId: () => undefined,
  signal: new AbortController().signal,
});
const post = { method: 'POST', body: '{"a":1}' };

test('MOD-19: a token count that is unsafe or negative is unresolved, and a zero the provider did not report is absent, never zero', () => {
  assert.deepEqual(quantityFromUsage({ totalTokens: -1 }), {
    state: 'unresolved',
  });
  assert.deepEqual(quantityFromUsage({ totalTokens: 2 ** 53 }), {
    state: 'unresolved',
  });
  assert.deepEqual(quantityFromUsage({ totalTokens: 0 }), { state: 'absent' });
  assert.deepEqual(quantityFromUsage({ totalTokens: 0, raw: {} }), {
    state: 'known',
    value: 0,
  });
  assert.deepEqual(quantityFromUsage({ totalTokens: 7 }), {
    state: 'known',
    value: 7,
  });
});

test('MOD-26: a malformed provider cost is unresolved, a missing or non-object one absent, a good one known', () => {
  const meta = (usage) => ({ openrouter: { usage } });
  assert.deepEqual(costFromMetadata(meta('x')), { state: 'absent' });
  assert.deepEqual(costFromMetadata(meta({ cost: null })), {
    state: 'absent',
  });
  assert.deepEqual(costFromMetadata(meta({ cost: -1 })), {
    state: 'unresolved',
  });
  assert.deepEqual(costFromMetadata(meta({ cost: 'abc' })), {
    state: 'unresolved',
  });
  assert.deepEqual(costFromMetadata(meta({ cost: 0.5 })), {
    state: 'known',
    value: '0.5',
  });
});

test('MOD-27: an outcome is plain data: only finite JSON within depth 32 is accepted, and malformed quantity and cost are unresolved', () => {
  assert.equal(isLaneJson({ a: [1, 'x', null, true] }), true);
  assert.equal(isLaneJson(Number.NaN), false);
  assert.equal(
    isLaneJson(() => 1),
    false,
  );
  assert.equal(isLaneJson(new Date()), false);
  let deep = 1;
  for (let i = 0; i < 40; i += 1) deep = [deep];
  assert.equal(isLaneJson(deep), false);
  assert.deepEqual(sanitizeQuantity('x'), { state: 'unresolved' });
  assert.deepEqual(sanitizeQuantity({ state: 'known', value: -1 }), {
    state: 'unresolved',
  });
  assert.deepEqual(sanitizeCost(null), { state: 'unresolved' });
  assert.deepEqual(sanitizeCost({ state: 'known', value: 3 }), {
    state: 'unresolved',
  });
  assert.deepEqual(sanitizeCost({ state: 'known', value: '3' }), {
    state: 'known',
    value: '3',
  });
});

test('MOD-29: an unmeasurable raw byte count stops the stream and a later invocation is refused as stopped', async () => {
  const guard = createStreamGuard({
    events: 10,
    textUnits: 5,
    metadataBytes: 400,
    rawBytes: 1000,
  });
  guard.recordRawBytes(-1);
  assert.equal(guard.state().stopReason, 'unmeasurable');
  await assert.rejects(
    guard.middleware.wrapStream({
      doStream: () => Promise.reject(new Error('must not be called')),
      params: {},
      model: {},
    }),
    (error) => error.code === 'unmeasurable',
  );
});

test('MOD-6: a scripted transport needs a script function that returns a Response, and refuses a redirect', async () => {
  await assert.rejects(
    createTransport({ kind: 'scripted', script: 'x', ...bounds }),
    TypeError,
  );
  const bad = await createTransport({
    kind: 'scripted',
    script: () => ({}),
    ...bounds,
  });
  await assert.rejects(bad.fetchFor(ctx())(URL_OK, post), /Response/);
  const redirect = await createTransport({
    kind: 'scripted',
    script: () => new Response(null, { status: 302 }),
    ...bounds,
  });
  await assert.rejects(redirect.fetchFor(ctx())(URL_OK, post), /redirect/);
});
