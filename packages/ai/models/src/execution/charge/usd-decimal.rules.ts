/**
 * Exact decimal USD lexeme validation (same rules as `@offscreen/usage` money).
 * Used for supplier `total_cost` text before any arithmetic.
 */

import { DecimalLexemeError } from './usd-decimal.errors.js';

const DECIMAL_PATTERN = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;
const MAX_LEXEME_LENGTH = 64;
const MAX_MANTISSA_DIGITS = 32;
const MAX_EXPONENT = 18;

/** Returns the validated lexeme unchanged; never derives from a number. */
export function validateUsdDecimalLexeme(lexeme: string): string {
  if (lexeme.length === 0 || lexeme.length > MAX_LEXEME_LENGTH) {
    throw new DecimalLexemeError('length');
  }
  if (!DECIMAL_PATTERN.test(lexeme)) {
    throw new DecimalLexemeError('syntax');
  }
  const mantissa = readMantissa(lexeme);
  const [whole = '', fraction = ''] = mantissa.split('.');
  if (whole.length + fraction.length > MAX_MANTISSA_DIGITS) {
    throw new DecimalLexemeError('mantissa');
  }
  const coefficient = BigInt(whole + fraction);
  if (coefficient < 0n) {
    throw new DecimalLexemeError('negative');
  }
  return lexeme;
}

/** The lexeme without its exponent, whose own size is bounded. */
function readMantissa(lexeme: string): string {
  const exponentAt = lexeme.search(/[eE]/);
  if (exponentAt === -1) {
    return lexeme;
  }
  const written = BigInt(lexeme.slice(exponentAt + 1));
  if (written > BigInt(MAX_EXPONENT) || written < -BigInt(MAX_EXPONENT)) {
    throw new DecimalLexemeError('exponent');
  }
  return lexeme.slice(0, exponentAt);
}
