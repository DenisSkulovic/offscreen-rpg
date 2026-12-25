// Specification tests of OpenRouter provider routing and the strict-routing refusal (MOD-9, MOD-40).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { openRouterRouting, requireStrictRouting } from './routing.rules.js';

const strict = {
  only: ['anthropic'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};

test('MOD-40: one provider, no fallback, no retention, no price cap unless given', () => {
  assert.deepEqual(openRouterRouting('anthropic'), strict);
});

test('MOD-40 MOD-65: a maximum price is sent in USD per million tokens with no request price', () => {
  assert.deepEqual(
    openRouterRouting('anthropic', {
      inputMicrousdPerMillionTokens: '2500',
      outputMicrousdPerMillionTokens: '15000000',
    }),
    { ...strict, max_price: { prompt: 0.0025, completion: 15, request: 0 } },
  );
});

test('MOD-9: routing that could fall back, collect or retain data, or has no allowlist is refused', () => {
  assert.doesNotThrow(() => {
    requireStrictRouting(strict);
  });
  for (const over of [
    { allow_fallbacks: true },
    { allow_fallbacks: undefined },
    { require_parameters: false },
    { data_collection: 'allow' },
    { zdr: false },
    { zdr: 'true' },
    { only: [] },
    { only: [''] },
    { only: ['openai', ''] },
    { only: [1] },
    { only: 'openai' },
  ]) {
    assert.throws(
      () => {
        requireStrictRouting({ ...strict, ...over });
      },
      TypeError,
      JSON.stringify(over),
    );
  }
});
