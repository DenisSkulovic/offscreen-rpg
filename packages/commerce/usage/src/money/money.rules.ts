import { MoneyFormatError } from './money.errors.js';

/**
 * An exact decimal: `coefficient * 10^exponent`, never floating point (USG-41). It is normalized,
 * so equivalent spellings are equal.
 */
export interface Decimal {
  readonly coefficient: bigint;
  readonly exponent: number;
  /** Exact original spelling, kept as evidence and never used for arithmetic. */
  readonly lexeme: string;
}

/** The largest value of a PostgreSQL bigint column, and so of an amount (USG-265). */
export const MAX_BIGINT = 9_223_372_036_854_775_807n;

const DECIMAL_PATTERN = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;
/** The longest text of a cost (USG-266). */
const MAX_LEXEME_LENGTH = 64;
const MAX_MANTISSA_DIGITS = 32;
const MAX_EXPONENT = 18;
const MICROUSD_PER_USD_EXPONENT = 6;

/** Throws `MoneyFormatError` when the text is no decimal within its bounds. */
export function parseDecimal(lexeme: string): Decimal {
  const { whole, fraction, written } = splitLexeme(lexeme);
  let coefficient = BigInt(whole + fraction);
  let exponent = written - fraction.length;
  if (coefficient === 0n) {
    return { coefficient: 0n, exponent: 0, lexeme };
  }
  while (coefficient % 10n === 0n) {
    coefficient /= 10n;
    exponent += 1;
  }
  return { coefficient, exponent, lexeme };
}

/** Canonical plain decimal text: no exponent, no redundant zeros, "0" for zero. */
export function canonicalDecimal(value: Decimal): string {
  if (value.coefficient === 0n) {
    return '0';
  }
  const digits = value.coefficient.toString();
  if (value.exponent >= 0) {
    return digits + '0'.repeat(value.exponent);
  }
  const scale = -value.exponent;
  if (digits.length > scale) {
    return `${digits.slice(0, digits.length - scale)}.${digits.slice(digits.length - scale)}`;
  }
  return `0.${'0'.repeat(scale - digits.length)}${digits}`;
}

/**
 * Micro-USD for one decimal USD amount, rounded up exactly once (USG-253). The result may exceed
 * {@link MAX_BIGINT}.
 */
export function microusdCeil(value: Decimal): bigint {
  const shift = value.exponent + MICROUSD_PER_USD_EXPONENT;
  if (shift >= 0) {
    return value.coefficient * 10n ** BigInt(shift);
  }
  const divisor = 10n ** BigInt(-shift);
  return (value.coefficient + divisor - 1n) / divisor;
}

/** The mantissa's digits on each side of the point, and the written exponent. */
function splitLexeme(lexeme: string): {
  readonly whole: string;
  readonly fraction: string;
  readonly written: number;
} {
  assertDecimalText(lexeme);
  const exponentAt = lexeme.search(/[eE]/);
  const mantissa = exponentAt === -1 ? lexeme : lexeme.slice(0, exponentAt);
  const written = exponentAt === -1 ? 0n : BigInt(lexeme.slice(exponentAt + 1));
  if (written > BigInt(MAX_EXPONENT) || written < -BigInt(MAX_EXPONENT)) {
    throw new MoneyFormatError('exponent');
  }
  const [whole = '', fraction = ''] = mantissa.split('.');
  if (whole.length + fraction.length > MAX_MANTISSA_DIGITS) {
    throw new MoneyFormatError('mantissa');
  }
  return { whole, fraction, written: Number(written) };
}

function assertDecimalText(lexeme: string): void {
  if (lexeme.length === 0 || lexeme.length > MAX_LEXEME_LENGTH) {
    throw new MoneyFormatError('length');
  }
  if (!DECIMAL_PATTERN.test(lexeme)) {
    throw new MoneyFormatError('syntax');
  }
}
