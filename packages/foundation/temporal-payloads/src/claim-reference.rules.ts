import { maximumObjectBytes } from '@offscreen/object-storage';
import { PayloadDecodeError } from './payload.errors.js';

const sha256Pattern = /^[0-9a-f]{64}$/;

export function parseClaim(data: Uint8Array | null | undefined): {
  readonly sha256: string;
  readonly size: number;
} {
  try {
    const claim: unknown = JSON.parse(Buffer.from(data ?? []).toString('utf8'));
    const sha256 = readField(claim, 'sha256');
    const size = readField(claim, 'size');
    if (
      typeof sha256 === 'string' &&
      sha256Pattern.test(sha256) &&
      typeof size === 'number' &&
      Number.isSafeInteger(size) &&
      size > 0 &&
      size <= maximumObjectBytes
    ) {
      return { sha256, size };
    }
  } catch {
    // fall through to the sanitized error
  }
  throw new PayloadDecodeError('malformed claim reference');
}

/** A property of a parsed value; undefined when the value is not an object. */
function readField(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, name)
    : undefined;
}
