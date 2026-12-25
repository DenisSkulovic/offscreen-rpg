import { expect, test } from 'vitest';
import { quoteMicrousd } from './quote.rules.js';

/** 3 micro-USD for an input token and 15 for an output token. */
const PRICES = {
  inputMicrousdPerMillionTokens: '3000000',
  outputMicrousdPerMillionTokens: '15000000',
};

function makeWire(size: number) {
  return { bytes: new Uint8Array(size) };
}

test.each([
  { size: 999, quoted: 7992n },
  { size: 1000, quoted: 7995n },
  { size: 1001, quoted: 7995n },
])(
  'MOD-39 MOD-63 a wire of $size bytes under a ceiling of 1000 input tokens quotes $quoted',
  ({ size, quoted }) => {
    const quote = quoteMicrousd(PRICES, {
      maxInputTokens: 1000,
      maxOutputTokens: 333,
    });

    const microusd = quote(makeWire(size));

    expect(microusd).toBe(quoted);
  },
);

test.each([
  { size: 1, quoted: 18n },
  { size: 1001, quoted: 3018n },
])(
  'MOD-39 MOD-158 without a ceiling a wire of $size bytes quotes $quoted',
  ({ size, quoted }) => {
    const quote = quoteMicrousd(PRICES, { maxOutputTokens: 1 });

    const microusd = quote(makeWire(size));

    expect(microusd).toBe(quoted);
  },
);

test.each([
  { maxOutputTokens: 1, quoted: 2n },
  { maxOutputTokens: 1_000_000, quoted: 2n },
  { maxOutputTokens: 1_000_001, quoted: 3n },
])(
  'MOD-64 the parts of one input and $maxOutputTokens output tokens are each rounded up, to $quoted',
  ({ maxOutputTokens, quoted }) => {
    const quote = quoteMicrousd(
      {
        inputMicrousdPerMillionTokens: '1',
        outputMicrousdPerMillionTokens: '1',
      },
      { maxInputTokens: 1, maxOutputTokens },
    );

    const microusd = quote(makeWire(1));

    expect(microusd).toBe(quoted);
  },
);

test('MOD-39 a zero price quotes zero', () => {
  const quote = quoteMicrousd(
    { inputMicrousdPerMillionTokens: '0', outputMicrousdPerMillionTokens: '0' },
    { maxOutputTokens: 100 },
  );

  const microusd = quote(makeWire(50));

  expect(microusd).toBe(0n);
});

test('MOD-157 a price beyond the exact numbers is taken digit for digit', () => {
  const quote = quoteMicrousd(
    {
      inputMicrousdPerMillionTokens: '0',
      outputMicrousdPerMillionTokens: '9007199254740993',
    },
    { maxOutputTokens: 1_000_000 },
  );

  const microusd = quote(makeWire(1));

  expect(microusd).toBe(9_007_199_254_740_993n);
});

test('MOD-157 a price with a fraction of a micro-USD is refused', () => {
  const prices = { ...PRICES, inputMicrousdPerMillionTokens: '1.5' };

  expect(() => quoteMicrousd(prices, { maxOutputTokens: 1 })).toThrow(
    new SyntaxError('Cannot convert 1.5 to a BigInt'),
  );
});
