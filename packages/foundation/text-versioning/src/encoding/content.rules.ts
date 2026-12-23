import { createHash } from 'node:crypto';
import { MAX_TEXT_BYTES } from './frame.types.js';

/** The UTF-8 length of a valid text, measured without allocating its bytes. */
export function measureText(text: string): number {
  if (!text.isWellFormed()) {
    throw new RangeError('text is not well-formed Unicode');
  }
  const length = Buffer.byteLength(text, 'utf8');
  if (length > MAX_TEXT_BYTES) {
    throw new RangeError(`text exceeds ${String(MAX_TEXT_BYTES)} bytes`);
  }
  return length;
}

export function calculateBytesDigest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** SHA-256 hex of the UTF-8 bytes. Throws RangeError for lone surrogates or over-cap text. */
export function calculateDigest(text: string): string {
  measureText(text);
  return calculateBytesDigest(Buffer.from(text, 'utf8'));
}
