import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { isSha256 } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Sha256 } from '@offscreen/campaign-contracts/narrative-campaign';
import { fail } from './errors.js';

export type Exact = { readonly canonical: string; readonly sha256: Sha256 };
export type Encoded<T> = Exact & { readonly value: T };
/** Named parser: returns a fresh validated value or null. */
export type Parser<T> = (input: unknown) => T | null;

const MAX_DEPTH = 16;
const MAX_NODES = 10000;

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function sha256Hex(text: string): Sha256 {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function checkCap(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) fail('refused-shape');
}

function checkString(text: string, budget: { units: number }, maxBytes: number): void {
  // Each UTF-16 unit costs at least one compact JSON byte: a never-false-refusing lower bound.
  budget.units += text.length;
  if (budget.units > maxBytes) fail('over-cap');
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = text.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) fail('unsafe-input');
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      fail('unsafe-input');
    }
  }
}

/**
 * Synchronous trusted-entry capture (call before the first await). Returns detached data made of
 * fresh arrays, null-prototype records and primitives. Never invokes getters, toJSON or coercion.
 */
export function captureDecoded(value: unknown, maxBytes: number): unknown {
  checkCap(maxBytes);
  const budget = { units: 0 };
  let nodes = 0;
  const active = new Set<object>();

  const walk = (input: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > MAX_NODES) fail('over-cap');
    if (input === null) return null;
    switch (typeof input) {
      case 'boolean':
        return input;
      case 'string':
        checkString(input, budget, maxBytes);
        return input;
      case 'number':
        if (!Number.isFinite(input) || Object.is(input, -0)) fail('unsafe-input');
        if (Number.isInteger(input) && !Number.isSafeInteger(input)) fail('unsafe-input');
        return input;
      case 'object':
        break;
      default:
        return fail('unsafe-input');
    }
    const obj = input as object;
    if (types.isProxy(obj)) fail('unsafe-input');
    if (depth >= MAX_DEPTH) fail('over-cap');
    if (active.has(obj)) fail('unsafe-input');
    const isArray = Array.isArray(obj);
    const proto = Object.getPrototypeOf(obj) as unknown;
    if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail('unsafe-input');
    const keys = Reflect.ownKeys(obj);
    for (const key of keys) if (typeof key === 'symbol') fail('unsafe-input');
    const descriptors = Object.getOwnPropertyDescriptors(obj) as Record<string, PropertyDescriptor>;
    active.add(obj);
    try {
      if (isArray) {
        const length = (descriptors['length'] as PropertyDescriptor).value as number;
        if (keys.length !== length + 1) fail('unsafe-input');
        const out: unknown[] = [];
        for (let i = 0; i < length; i += 1) {
          const d = descriptors[String(i)];
          if (d === undefined || !('value' in d) || d.enumerable !== true) fail('unsafe-input');
          out.push(walk((d as PropertyDescriptor).value, depth + 1));
        }
        return out;
      }
      const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const key of keys as string[]) {
        const d = descriptors[key] as PropertyDescriptor;
        if (!('value' in d) || d.enumerable !== true) fail('unsafe-input');
        checkString(key, budget, maxBytes);
        out[key] = walk(d.value, depth + 1);
      }
      return out;
    } finally {
      active.delete(obj);
    }
  };

  const captured = walk(value, 0);
  const text = JSON.stringify(captured);
  if (text === undefined || utf8Bytes(text) > maxBytes) fail('over-cap');
  return captured;
}

/** Parse, then canonicalize as compact JSON with a recomputed digest. */
export function encodeExact<T>(value: unknown, parser: Parser<T>, maxBytes: number): Encoded<T> {
  checkCap(maxBytes);
  const parsed = parser(value);
  if (parsed === null) return fail('refused-shape');
  const canonical = JSON.stringify(parsed);
  if (typeof canonical !== 'string') return fail('refused-shape');
  if (utf8Bytes(canonical) > maxBytes) return fail('over-cap');
  return { value: parsed, canonical, sha256: sha256Hex(canonical) };
}

/** Verify retained bytes; any corruption is a typed 'corrupt-retained' failure, never a replay. */
export function decodeExact<T>(pair: Exact, parser: Parser<T>, maxBytes: number): Encoded<T> {
  checkCap(maxBytes);
  const canonical: unknown = pair === null || typeof pair !== 'object' ? undefined : (pair as { canonical?: unknown }).canonical;
  const digest: unknown = pair === null || typeof pair !== 'object' ? undefined : (pair as { sha256?: unknown }).sha256;
  if (typeof canonical !== 'string' || !isSha256(digest) || utf8Bytes(canonical) > maxBytes) return fail('corrupt-retained');
  let parsedJson: unknown;
  let parsed: T | null;
  let again: string | undefined;
  try {
    parsedJson = JSON.parse(canonical);
    parsed = parser(parsedJson);
    again = parsed === null ? undefined : JSON.stringify(parsed);
  } catch {
    return fail('corrupt-retained');
  }
  if (parsed === null || again !== canonical || sha256Hex(again) !== digest) return fail('corrupt-retained');
  return { value: parsed, canonical: again, sha256: digest };
}
