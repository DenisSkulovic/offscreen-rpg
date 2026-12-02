// Pure portable identity and scalar validators for the D04 narrative-campaign contract.
// No Node, DOM, database or package imports; TextEncoder is a portable global.

export type UUID = string;
export type Sha256 = string;

export interface ScopedRevision {
  readonly scopeId: UUID;
  readonly documentId: UUID;
  readonly revisionId: Sha256;
  readonly generation: number;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

/** Lowercase canonical RFC-variant UUIDv4. */
export function isUuidV4(value: unknown): value is UUID {
  return typeof value === 'string' && UUID_V4.test(value);
}

/** Lowercase 64-hex digest. */
export function isSha256(value: unknown): value is Sha256 {
  return typeof value === 'string' && SHA256.test(value);
}

/** String made only of Unicode scalar values (no lone UTF-16 surrogates); no normalization. */
export function isScalarString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return false;
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function isNegativeZero(value: number): boolean {
  return value === 0 && 1 / value < 0;
}

/** Integer 0..2147483647; rejects -0, floats and unsafe values. */
export function isInt31(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    !isNegativeZero(value) &&
    value >= 0 &&
    value <= 2147483647
  );
}

/** Scene sequence: integer 1..2048; rejects -0, floats and unsafe values. */
export function isSequence(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    !isNegativeZero(value) &&
    value >= 1 &&
    value <= 2048
  );
}

/** UTF-8 byte length of a string. */
export function utf8Length(value: string): number {
  return encoder.encode(value).length;
}

/** Opaque owner identifier: scalar, NUL-free, 1..256 UTF-8 bytes. */
export function isOwnerId(value: unknown): value is string {
  if (!isScalarString(value) || value.includes('\0')) return false;
  const bytes = utf8Length(value);
  return bytes >= 1 && bytes <= 256;
}
