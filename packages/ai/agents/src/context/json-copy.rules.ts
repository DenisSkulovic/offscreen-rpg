// Strict reading of untrusted message data (AGT-22 to AGT-24): anything unexpected is rejected.
import type { JSONValue } from 'ai';
import { ContextRejectedError } from './context.errors.js';
import type { ContextCaps, Rejection } from './context.types.js';
import { wellFormed } from './model-context.rules.js';

export const reject = (reason: Rejection): never => {
  throw new ContextRejectedError(reason);
};
/** The reason of a rejection; anything else thrown goes on. */
export function rejectionOf(error: unknown): Rejection {
  if (error instanceof ContextRejectedError) {
    return error.reason;
  }
  throw error;
}

export type Plain = Record<string, unknown>;
export function isPlain(value: unknown): value is Plain {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
/** The record, if it is plain and holds no defined key outside `allowed`. */
export function record(value: unknown, allowed: readonly string[]): Plain {
  const fits =
    isPlain(value) &&
    Object.keys(value).every(
      (key) => allowed.includes(key) || value[key] === undefined,
    );
  return fits ? value : reject('incompatible');
}

/** A copy of a JSON value within the depth and node caps. */
export function jsonCopy(value: unknown, caps: ContextCaps): JSONValue {
  let nodes = 0;
  const copy = (v: unknown, depth: number): JSONValue => {
    nodes += 1;
    if (nodes > caps.jsonNodes || depth > caps.jsonDepth) {
      return reject('limit');
    }
    if (Array.isArray(v)) {
      return v.map((item: unknown) => copy(item, depth + 1));
    }
    if (isPlain(v)) {
      return Object.fromEntries(
        Object.entries(v).map(([key, item]) => [
          jsonKey(key, item),
          copy(item, depth + 1),
        ]),
      );
    }
    return jsonScalar(v);
  };
  return copy(value, 1);
}
function jsonKey(key: string, item: unknown): string {
  return key === '__proto__' || !wellFormed(key) || item === undefined
    ? reject('incompatible')
    : key;
}
function jsonScalar(v: unknown): JSONValue {
  const ok =
    v === null ||
    typeof v === 'boolean' ||
    (typeof v === 'number' && Number.isFinite(v)) ||
    wellFormed(v);
  return ok ? v : reject('incompatible');
}
