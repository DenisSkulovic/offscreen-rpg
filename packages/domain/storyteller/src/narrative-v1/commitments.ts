// Fixed-tuple compact-JSON SHA-256 codec and byte/scalar helpers (CONSTRUCTION §1.3).
//
// Callers pass freshly constructed tuples of scalars, arrays and null only. This is not an arbitrary
// object hasher: no key sorting, normalization, BOM, LF or replacement of malformed Unicode.

import { createHash } from 'node:crypto';

import { NarrativeFault } from './contracts.js';
import type { Commitment, Sha256 } from './contracts.js';

// A high surrogate without a following low one, or a low surrogate without a preceding high one.
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Malformed scalars in an internally constructed value are an invariant failure, never repaired. */
function requireScalarText(text: string): void {
  if (LONE_SURROGATE_PATTERN.test(text)) throw new NarrativeFault('invalid-content');
}

export function utf8Bytes(text: string): number {
  requireScalarText(text);
  return Buffer.byteLength(text, 'utf8');
}

/** Unicode scalar values; a surrogate pair counts once. */
export function scalarCount(text: string): number {
  requireScalarText(text);
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0xdc00 || unit > 0xdfff) count += 1;
  }
  return count;
}

/** Code-unit comparison, valid as a byte comparison only because both sides are ASCII (UUID sort). */
export function compareAscii(left: string, right: string): number {
  for (const text of [left, right]) {
    for (let index = 0; index < text.length; index += 1) {
      if (text.charCodeAt(index) > 0x7f) throw new NarrativeFault('invalid-content');
    }
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Walks a tuple before serialization: dense arrays, well-formed strings, safe non-negative-zero
 * integers, booleans and null only. A running lower bound on the compact size refuses an oversize
 * tuple (limit-exceeded) before the exact stringify; any other value is an invariant failure.
 */
function checkTuple(value: unknown, maxBytes: number, floor: { bytes: number }): void {
  if (value === null) {
    floor.bytes += 4;
  } else if (typeof value === 'boolean') {
    floor.bytes += value ? 4 : 5;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
      throw new NarrativeFault('invalid-content');
    }
    floor.bytes += String(value).length;
  } else if (typeof value === 'string') {
    requireScalarText(value);
    floor.bytes += value.length + 2; // every code unit is at least one byte, plus quotes
  } else if (Array.isArray(value)) {
    floor.bytes += 2 + Math.max(value.length - 1, 0);
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) throw new NarrativeFault('invalid-content'); // hole
      checkTuple(value[index], maxBytes, floor);
      if (floor.bytes > maxBytes) throw new NarrativeFault('limit-exceeded');
    }
  } else {
    throw new NarrativeFault('invalid-content');
  }
  if (floor.bytes > maxBytes) throw new NarrativeFault('limit-exceeded');
}

/** Compact ECMAScript JSON of a validated tuple, bounded by `maxBytes` UTF-8 bytes. */
function canonicalText(tuple: readonly unknown[], maxBytes: number): string {
  checkTuple(tuple, maxBytes, { bytes: 0 });
  const canonical = JSON.stringify(tuple);
  if (Buffer.byteLength(canonical, 'utf8') > maxBytes) throw new NarrativeFault('limit-exceeded');
  return canonical;
}

/** SHA-256 over the exact UTF-8 bytes of a well-formed string (asset and guidance text are raw). */
export function shaText(text: string): Sha256 {
  requireScalarText(text);
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** One canonical string serves both byte equality and the digest. */
export function encodeTuple(tuple: readonly unknown[], maxBytes: number): Commitment {
  const canonical = canonicalText(tuple, maxBytes);
  return { canonical, digest: shaText(canonical) };
}

/** Equality is canonical-string equality, never digest equality alone. */
export function equalTuple(left: readonly unknown[], right: readonly unknown[]): boolean {
  const unbounded = Number.MAX_SAFE_INTEGER;
  return canonicalText(left, unbounded) === canonicalText(right, unbounded);
}
