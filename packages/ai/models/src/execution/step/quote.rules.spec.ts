import { expect, test } from 'vitest';
import { SETTINGS } from '../../../test/fixtures/settings.js';
import { quoteMicrousd } from './quote.rules.js';

function makeWire(size: number) {
  return { bytes: new Uint8Array(size) };
}

const ONE_EACH = {
  inputMicrousdPerMillionTokens: '1',
  outputMicrousdPerMillionTokens: '1',
};

test.each([
  { size: 999, quoted: 7992n },
  { size: 1000, quoted: 7995n },
  { size: 1001, quoted: 7995n },
])(
  'MOD-39 MOD-63 a wire of $size bytes under an input limit of 1000 tokens quotes $quoted',
  ({ size, quoted }) => {
    const quote = quoteMicrousd({ ...SETTINGS, maxInputTokensPerStep: 1000 });

    const microusd = quote(makeWire(size));

    expect(microusd).toBe(quoted);
  },
);

test.each([
  { size: 1, quoted: 18n },
  { size: 1001, quoted: 3018n },
])(
  'MOD-39 MOD-158 without an input limit a wire of $size bytes quotes $quoted',
  ({ size, quoted }) => {
    const quote = quoteMicrousd({ ...SETTINGS, maxOutputTokensPerStep: 1 });

    const microusd = quote(makeWire(size));

    expect(microusd).toBe(quoted);
  },
);

test.each([
  { maxOutputTokensPerStep: 1, quoted: 2n },
  { maxOutputTokensPerStep: 1_000_000, quoted: 2n },
  { maxOutputTokensPerStep: 1_000_001, quoted: 3n },
])(
  'MOD-64 the parts of one input and $maxOutputTokensPerStep output tokens are each rounded up, to $quoted',
  ({ maxOutputTokensPerStep, quoted }) => {
    const quote = quoteMicrousd({
      ...SETTINGS,
      unitPrices: ONE_EACH,
      maxInputTokensPerStep: 1,
      maxOutputTokensPerStep,
    });

    const microusd = quote(makeWire(1));

    expect(microusd).toBe(quoted);
  },
);

test('MOD-39 a zero price quotes zero', () => {
  const quote = quoteMicrousd({
    ...SETTINGS,
    unitPrices: {
      inputMicrousdPerMillionTokens: '0',
      outputMicrousdPerMillionTokens: '0',
    },
  });

  const microusd = quote(makeWire(50));

  expect(microusd).toBe(0n);
});

test('MOD-157 a price beyond the exact numbers is taken digit for digit', () => {
  const quote = quoteMicrousd({
    ...SETTINGS,
    unitPrices: {
      inputMicrousdPerMillionTokens: '0',
      outputMicrousdPerMillionTokens: '9007199254740993',
    },
    maxOutputTokensPerStep: 1_000_000,
  });

  const microusd = quote(makeWire(1));

  expect(microusd).toBe(9_007_199_254_740_993n);
});
