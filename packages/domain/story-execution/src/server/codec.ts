/**
 * Trusted Node canonical capture and commitments (CONTRACT section 2).
 * Server-only: this module uses node:crypto and node:util. It does not claim a hostile
 * in-process code sandbox; it refuses proxies, accessors and exotic shapes before any
 * reflection that could run caller code, and returns detached values and copied bytes.
 */
import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { isSha256, type Sha256 } from '../contracts/identity.js';

export type ExactBytes = Readonly<{ bytes: Uint8Array; sha256: Sha256 }>;
export type Encoded<T> = Readonly<{
  value: T;
  bytes: Uint8Array;
  sha256: Sha256;
}>;
export type Parser<T> = (value: unknown) => T | null;

/** Largest fixed tuple (Body) in bytes; decode bound applied before JSON.parse. */
export const MAX_CODEC_BYTES = 12 * 1024;
const MAX_DEPTH = 4;
const MAX_ARRAY_LENGTH = 8;
const MAX_STRING_UNITS = MAX_CODEC_BYTES;

export class CodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodecError';
  }
}

const encoder = new TextEncoder();

function sha256Of(bytes: Uint8Array): Sha256 {
  return createHash('sha256').update(bytes).digest('hex') as Sha256;
}

/**
 * Copy caller data into a plain detached structure. Proxies are rejected before any
 * reflection, so no trap runs; accessors are detected from descriptors, never invoked.
 */
function capture(value: unknown, depth: number): unknown {
  if (value === null) return null;
  switch (typeof value) {
    case 'string':
      if (value.length > MAX_STRING_UNITS)
        throw new CodecError('string over bound');
      return value;
    case 'number':
    case 'boolean':
      return value;
    case 'object':
      break;
    default:
      throw new CodecError('unsupported value type');
  }
  if (types.isProxy(value)) throw new CodecError('proxy refused');
  if (depth >= MAX_DEPTH) throw new CodecError('nesting over bound');
  if (!Array.isArray(value)) throw new CodecError('only arrays are accepted');
  if (Object.getPrototypeOf(value) !== Array.prototype)
    throw new CodecError('nonordinary array prototype');
  const lengthDesc = Object.getOwnPropertyDescriptor(value, 'length');
  if (lengthDesc === undefined || !('value' in lengthDesc))
    throw new CodecError('bad array length');
  const n = lengthDesc.value as unknown;
  if (
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < 0 ||
    n > MAX_ARRAY_LENGTH
  ) {
    throw new CodecError('array length over bound');
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== n + 1)
    throw new CodecError('extra or missing own properties');
  const out: unknown[] = [];
  for (let i = 0; i < n; i += 1) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (d === undefined || !('value' in d) || d.enumerable !== true)
      throw new CodecError('sparse or accessor slot');
    out.push(capture(d.value, depth + 1));
  }
  return out;
}

/** Validate through the fixed named parser, then emit canonical compact UTF-8 bytes and SHA-256. */
export function encodeExact<T>(value: unknown, parse: Parser<T>): Encoded<T> {
  const detached = capture(value, 0);
  const parsed = parse(detached);
  if (parsed === null) throw new CodecError('value refused by tuple parser');
  const bytes = encoder.encode(JSON.stringify(parsed));
  if (bytes.length > MAX_CODEC_BYTES)
    throw new CodecError('encoded bytes over bound');
  return { value: parsed, bytes, sha256: sha256Of(bytes) };
}

/**
 * Verify exact bytes and digest and return the detached decoded tuple. Bounded before
 * JSON.parse; strict fatal UTF-8; canonical re-encode must equal the raw bytes; SHA-256 must match.
 */
export function decodeExact<T>(pair: ExactBytes, parse: Parser<T>): T {
  if (typeof pair !== 'object' || pair === null || types.isProxy(pair))
    throw new CodecError('bad byte pair');
  const bytesDesc = Object.getOwnPropertyDescriptor(pair, 'bytes');
  const shaDesc = Object.getOwnPropertyDescriptor(pair, 'sha256');
  if (
    bytesDesc === undefined ||
    !('value' in bytesDesc) ||
    shaDesc === undefined ||
    !('value' in shaDesc)
  ) {
    throw new CodecError('byte pair must hold own data fields');
  }
  const rawBytes: unknown = bytesDesc.value;
  const claimed: unknown = shaDesc.value;
  if (!(rawBytes instanceof Uint8Array) || types.isProxy(rawBytes))
    throw new CodecError('bytes must be Uint8Array');
  if (!isSha256(claimed)) throw new CodecError('malformed digest');
  if (rawBytes.length === 0 || rawBytes.length > MAX_CODEC_BYTES)
    throw new CodecError('bytes over bound');
  const bytes = new Uint8Array(rawBytes); // detached copy
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new CodecError('invalid UTF-8');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    throw new CodecError('invalid JSON');
  }
  const parsed = parse(decoded);
  if (parsed === null)
    throw new CodecError('decoded value refused by tuple parser');
  const canonical = encoder.encode(JSON.stringify(parsed));
  if (
    canonical.length !== bytes.length ||
    !canonical.every((b, i) => b === bytes[i])
  ) {
    throw new CodecError('noncanonical encoding');
  }
  if (sha256Of(canonical) !== claimed) throw new CodecError('digest mismatch');
  return parsed;
}
