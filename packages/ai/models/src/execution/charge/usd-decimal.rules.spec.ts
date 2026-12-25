import { expect, test } from 'vitest';
import { DecimalLexemeError } from './usd-decimal.errors.js';
import { validateUsdDecimalLexeme } from './usd-decimal.rules.js';

test.each([
  { lexeme: '', reason: 'length' },
  { lexeme: '1'.repeat(65), reason: 'length' },
  { lexeme: `1e${'0'.repeat(62)}1`, reason: 'length' },
  { lexeme: '-1', reason: 'syntax' },
  { lexeme: '1.', reason: 'syntax' },
  { lexeme: '.5', reason: 'syntax' },
  { lexeme: '0x10', reason: 'syntax' },
  { lexeme: ' 1', reason: 'syntax' },
  { lexeme: '1e19', reason: 'exponent' },
  { lexeme: '1e-19', reason: 'exponent' },
  { lexeme: '1'.repeat(33), reason: 'mantissa' },
  { lexeme: `${'1'.repeat(16)}.${'1'.repeat(17)}`, reason: 'mantissa' },
])(
  'MOD-167 the text "$lexeme" is no USD decimal for its $reason',
  ({ lexeme, reason }) => {
    expect(() => validateUsdDecimalLexeme(lexeme)).toThrow(
      new DecimalLexemeError(reason),
    );
  },
);

test.each([
  { lexeme: '0' },
  { lexeme: '0.00012' },
  { lexeme: '0.0001230' },
  { lexeme: '1.5e-18' },
  { lexeme: '1E+18' },
  { lexeme: `1e${'0'.repeat(61)}1` },
  { lexeme: '1'.repeat(32) },
  { lexeme: `${'1'.repeat(16)}.${'1'.repeat(16)}` },
])(
  'MOD-130 MOD-167 the USD decimal $lexeme is kept as written',
  ({ lexeme }) => {
    const kept = validateUsdDecimalLexeme(lexeme);

    expect(kept).toBe(lexeme);
  },
);
