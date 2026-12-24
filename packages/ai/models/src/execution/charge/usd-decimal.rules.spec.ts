// MOD-22: a supplier cost is accepted only as a nonnegative exact decimal lexeme.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { DecimalLexemeError } from './usd-decimal.errors.js';
import { validateUsdDecimalLexeme } from './usd-decimal.rules.js';

test('MOD-22 a cost lexeme that is empty, too long, malformed, negative, or beyond the exponent or digit bounds is refused', () => {
  const refused = (lexeme: string, reason: string) => {
    assert.throws(
      () => validateUsdDecimalLexeme(lexeme),
      (error) =>
        error instanceof DecimalLexemeError && error.message.endsWith(reason),
      lexeme,
    );
  };
  refused('', 'length');
  refused('1'.repeat(65), 'length');
  refused(`1e${'0'.repeat(62)}1`, 'length');
  refused('-1', 'syntax');
  refused('1.', 'syntax');
  refused('.5', 'syntax');
  refused('0x10', 'syntax');
  refused(' 1', 'syntax');
  refused('1e19', 'exponent');
  refused('1e-19', 'exponent');
  refused('1'.repeat(33), 'mantissa');
  refused(`${'1'.repeat(16)}.${'1'.repeat(17)}`, 'mantissa');
});

test('MOD-22 a lexeme at each bound is kept exactly as written', () => {
  for (const lexeme of [
    '0',
    '0.00012',
    '0.0001230',
    '1.5e-18',
    '1E+18',
    `1e${'0'.repeat(61)}1`,
    '1'.repeat(32),
    `${'1'.repeat(16)}.${'1'.repeat(16)}`,
  ]) {
    assert.equal(validateUsdDecimalLexeme(lexeme), lexeme);
  }
});
