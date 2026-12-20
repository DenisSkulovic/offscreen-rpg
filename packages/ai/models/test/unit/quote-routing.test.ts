// Specification tests of the reservation quote (MOD-39) and OpenRouter provider routing (MOD-40).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  openRouterRouting,
  quoteMicrousd,
} from '../../dist/execution/index.js';

const prices = {
  inputMicrousdPerMillionTokens: '3000000',
  outputMicrousdPerMillionTokens: '15000000',
};
const wire = (size: number) => ({ bytes: new Uint8Array(size) });

test('MOD-39: the input ceiling and the output bound at their prices, each rounded up', () => {
  const quote = quoteMicrousd(prices, {
    maxInputTokens: 1000,
    maxOutputTokens: 333,
  });
  // 1000 * 3 = 3000; 333 * 15 = 4995; the wire size is ignored under a ceiling.
  assert.equal(quote(wire(10_000_000)), 7995n);
});

test('MOD-39: without an input ceiling the wire byte length bounds the input', () => {
  const quote = quoteMicrousd(prices, { maxOutputTokens: 1 });
  assert.equal(quote(wire(1)), 3n + 15n);
  assert.equal(quote(wire(1001)), 3003n + 15n);
});

test('MOD-39: a fraction of a micro-USD rounds up, per part', () => {
  const quote = quoteMicrousd(
    {
      inputMicrousdPerMillionTokens: '1',
      outputMicrousdPerMillionTokens: '1',
    },
    { maxInputTokens: 1, maxOutputTokens: 1_000_001 },
  );
  assert.equal(quote(wire(0)), 1n + 2n);
});

test('MOD-39: a zero price quotes zero', () => {
  const quote = quoteMicrousd(
    {
      inputMicrousdPerMillionTokens: '0',
      outputMicrousdPerMillionTokens: '0',
    },
    { maxOutputTokens: 100 },
  );
  assert.equal(quote(wire(50)), 0n);
});

test('MOD-40: one provider, no fallback, no retention, no price cap unless given', () => {
  assert.deepEqual(openRouterRouting('anthropic'), {
    only: ['anthropic'],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
  });
});

test('MOD-40: a maximum price is sent in USD per million tokens with no request price', () => {
  assert.deepEqual(
    openRouterRouting('anthropic', {
      inputMicrousdPerMillionTokens: '2500',
      outputMicrousdPerMillionTokens: '15000000',
    }),
    {
      only: ['anthropic'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
      max_price: { prompt: 0.0025, completion: 15, request: 0 },
    },
  );
});
