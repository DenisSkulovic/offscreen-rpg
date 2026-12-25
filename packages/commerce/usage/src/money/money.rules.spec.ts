import { expect, test } from 'vitest';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from './money.rules.js';

test.each([
  { text: '1', canonical: '1' },
  { text: '1.0', canonical: '1' },
  { text: '1.000', canonical: '1' },
  { text: '01', canonical: '1' },
  { text: '0.1e1', canonical: '1' },
  { text: '10e-1', canonical: '1' },
  { text: '1E0', canonical: '1' },
  { text: '100e-2', canonical: '1' },
  { text: '0.50', canonical: '0.5' },
  { text: '5e-1', canonical: '0.5' },
  { text: '1.2500', canonical: '1.25' },
  { text: '12e2', canonical: '1200' },
  { text: '1e-7', canonical: '0.0000001' },
])(
  'USG-41 the amount $text is written exactly as $canonical',
  ({ text, canonical }) => {
    expect(canonicalDecimal(parseDecimal(text))).toBe(canonical);
  },
);

test.each([
  { text: '0' },
  { text: '0.000' },
  { text: '0e5' },
  { text: '0.0e-3' },
  { text: '000' },
])(
  'USG-41 USG-253 the amount $text is zero, and zero micro-USD',
  ({ text }) => {
    const amount = parseDecimal(text);

    expect(canonicalDecimal(amount)).toBe('0');
    expect(microusdCeil(amount)).toBe(0n);
  },
);

test('USG-41 an amount keeps the spelling it came in', () => {
  expect(parseDecimal('1.000')).toStrictEqual({
    coefficient: 1n,
    exponent: 0,
    lexeme: '1.000',
  });
});

test.each([
  { text: '1', micro: 1_000_000n },
  { text: '0.000001', micro: 1n },
  { text: '0.0000010', micro: 1n },
  { text: '0.0000011', micro: 2n },
  { text: '0.0000001', micro: 1n },
  { text: '1e-6', micro: 1n },
  { text: '1e-18', micro: 1n },
  { text: '1.5e-6', micro: 2n },
  { text: '2e3', micro: 2_000_000_000n },
])(
  'USG-253 the amount $text is $micro whole micro-USD, rounded up once',
  ({ text, micro }) => {
    expect(microusdCeil(parseDecimal(text))).toBe(micro);
  },
);

test('USG-253 each of two costs is rounded up on its own, not their sum', () => {
  const each = microusdCeil(parseDecimal('0.0000001'));
  const sum = microusdCeil(parseDecimal('0.0000002'));

  expect(each + each).toBe(2n);
  expect(sum).toBe(1n);
});

test.each([
  { text: '9223372036854.775807', micro: 9_223_372_036_854_775_807n },
  { text: '9223372036854.775808', micro: 9_223_372_036_854_775_808n },
  { text: '1e18', micro: 1_000_000_000_000_000_000_000_000n },
])(
  'USG-41 the amount $text beside or beyond the largest storable one is exact, not clipped',
  ({ text, micro }) => {
    expect(microusdCeil(parseDecimal(text))).toBe(micro);
  },
);

test('USG-265 the largest storable amount is 2^63 - 1 micro-USD', () => {
  expect(MAX_BIGINT).toBe(9_223_372_036_854_775_807n);
});

test.each([
  { text: ' 1' },
  { text: '1 ' },
  { text: '-1' },
  { text: '+1' },
  { text: '.5' },
  { text: '1.' },
  { text: '1e' },
  { text: '1e+' },
  { text: '1_0' },
  { text: '0x10' },
  { text: 'NaN' },
  { text: 'Infinity' },
  { text: '1,5' },
  { text: 'secret-9' },
])(
  'USG-41 the text "$text" is refused as no decimal amount, without being repeated',
  ({ text }) => {
    expect(() => parseDecimal(text)).toThrow(
      expect.objectContaining({
        name: 'MoneyFormatError',
        message: 'Invalid decimal amount: syntax',
      }),
    );
  },
);

test.each([
  { fault: 'an exponent of 19', text: '1e19', reason: 'exponent' },
  { fault: 'an exponent of -19', text: '1e-19', reason: 'exponent' },
  {
    fault: '33 whole digits',
    text: `1${'0'.repeat(32)}`,
    reason: 'mantissa',
  },
  {
    fault: '33 digits around the point',
    text: `0.${'0'.repeat(32)}`,
    reason: 'mantissa',
  },
])(
  'USG-41 an amount with $fault is refused, never clipped',
  ({ text, reason }) => {
    expect(() => parseDecimal(text)).toThrow(
      expect.objectContaining({
        name: 'MoneyFormatError',
        message: `Invalid decimal amount: ${reason}`,
      }),
    );
  },
);

test.each([
  { length: 0, text: '' },
  { length: 65, text: `1e${'0'.repeat(63)}` },
])('USG-266 a cost of $length characters is refused', ({ text }) => {
  expect(() => parseDecimal(text)).toThrow(
    expect.objectContaining({
      name: 'MoneyFormatError',
      message: 'Invalid decimal amount: length',
    }),
  );
});

test('USG-266 a cost of 64 characters is read', () => {
  const longest = `1e${'0'.repeat(62)}`;

  expect(longest).toHaveLength(64);
  expect(canonicalDecimal(parseDecimal(longest))).toBe('1');
});

test.each([
  { bound: '32 digits', text: '9'.repeat(32), canonical: '9'.repeat(32) },
  { bound: 'exponent 18', text: '1e18', canonical: '1000000000000000000' },
  { bound: 'exponent +18', text: '1E+18', canonical: '1000000000000000000' },
  { bound: 'exponent -18', text: '1e-18', canonical: '0.000000000000000001' },
])('USG-41 an amount of $bound is exact', ({ text, canonical }) => {
  expect(canonicalDecimal(parseDecimal(text))).toBe(canonical);
});
