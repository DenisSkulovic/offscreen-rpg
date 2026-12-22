/**
 * Exact decimal USD lexeme validation (same rules as `@offscreen/usage` money).
 * Used for supplier `total_cost` text before any arithmetic.
 */

const DECIMAL_PATTERN = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;
const MAX_LEXEME_LENGTH = 64;
const MAX_MANTISSA_DIGITS = 32;
const MAX_EXPONENT = 18;

export class DecimalLexemeError extends Error {
  constructor(reason: string) {
    super(`invalid USD decimal lexeme: ${reason}`);
    this.name = 'DecimalLexemeError';
  }
}

/** Returns the validated lexeme unchanged; never derives from a number. */
export function validateUsdDecimalLexeme(lexeme: string): string {
  if (lexeme.length === 0 || lexeme.length > MAX_LEXEME_LENGTH) {
    throw new DecimalLexemeError('length');
  }
  if (!DECIMAL_PATTERN.test(lexeme)) {
    throw new DecimalLexemeError('syntax');
  }
  const exponentAt = lexeme.search(/[eE]/);
  const mantissa = exponentAt === -1 ? lexeme : lexeme.slice(0, exponentAt);
  const written = exponentAt === -1 ? 0n : BigInt(lexeme.slice(exponentAt + 1));
  if (written > BigInt(MAX_EXPONENT) || written < -BigInt(MAX_EXPONENT)) {
    throw new DecimalLexemeError('exponent');
  }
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
