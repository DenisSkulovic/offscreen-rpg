// MOD-22: a supplier cost is accepted only as a nonnegative exact decimal lexeme, and two lexemes
// agree only when they denote the same exact value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usdDecimalLexemesEqual } from '../../dist/execution/index.js';
import {
  DecimalLexemeError,
  validateUsdDecimalLexeme,
} from '../../dist/execution/usd-decimal.js';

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
  refused('-1', 'syntax');
  refused('1.', 'syntax');
  refused('0x10', 'syntax');
  refused('1e19', 'exponent');
  refused('1e-19', 'exponent');
  refused('1'.repeat(33), 'mantissa');
  assert.equal(validateUsdDecimalLexeme('0.00012'), '0.00012');
  assert.equal(validateUsdDecimalLexeme('1.5e-18'), '1.5e-18');
});

test('MOD-22 two lexemes agree exactly when they denote the same decimal value; an invalid one never agrees', () => {
  assert.ok(usdDecimalLexemesEqual('0.0100', '1e-2'));
  assert.ok(usdDecimalLexemesEqual('0', '0.000'));
  assert.ok(usdDecimalLexemesEqual('100', '1e2'));
  assert.ok(!usdDecimalLexemesEqual('0.01', '0.011'));
  assert.ok(!usdDecimalLexemesEqual('1', '10'));
  assert.ok(!usdDecimalLexemesEqual('-1', '-1'));
  assert.ok(!usdDecimalLexemesEqual('1e99', '1e99'));
});
