// Specification tests of the reservation quote (MOD-39).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { quoteMicrousd } from './quote.rules.js';

const prices = {
  inputMicrousdPerMillionTokens: '3000000',
  outputMicrousdPerMillionTokens: '15000000',
};
const wire = (size: number) => ({ bytes: new Uint8Array(size) });

test('MOD-39 MOD-63: the input ceiling and the output bound at their prices', () => {
  const quote = quoteMicrousd(prices, {
    maxInputTokens: 1000,
    maxOutputTokens: 333,
  });
  // 1000 * 3 = 3000; 333 * 15 = 4995; a longer wire does not raise the ceiling.
  assert.equal(quote(wire(1001)), 7995n);
  assert.equal(quote(wire(1000)), 7995n);
  assert.equal(quote(wire(999)), 2997n + 4995n);
});

test('MOD-39 MOD-63: without an input ceiling the wire byte length bounds the input', () => {
  const quote = quoteMicrousd(prices, { maxOutputTokens: 1 });
  assert.equal(quote(wire(1)), 3n + 15n);
  assert.equal(quote(wire(1001)), 3003n + 15n);
});

test('MOD-39 MOD-64: a fraction of a micro-USD rounds up, per part', () => {
  const cheap = {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  };
  const quote = (maxOutputTokens: number) =>
    quoteMicrousd(cheap, { maxInputTokens: 1, maxOutputTokens })(wire(1));
  assert.equal(quote(1_000_000), 1n + 1n);
  assert.equal(quote(1_000_001), 1n + 2n);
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
