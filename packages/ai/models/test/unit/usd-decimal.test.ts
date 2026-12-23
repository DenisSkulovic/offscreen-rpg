// MOD-22: a supplier cost is accepted only as a nonnegative exact decimal lexeme.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DecimalLexemeError } from '../../dist/execution/charge/usd-decimal.errors.js';
import { validateUsdDecimalLexeme } from '../../dist/execution/charge/usd-decimal.rules.js';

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
