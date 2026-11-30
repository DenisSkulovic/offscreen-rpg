// Safe shallow record shells and bounded detached snapshots of caller data (CONSTRUCTION §1.2.1).
//
// The caller is a trusted in-process composition handing over JSON-compatible data; this is not a
// hostile-code sandbox. The rule is narrower: never invoke a getter, Proxy trap, `toJSON`, coercion
// or custom iterator, and never keep a reference to caller memory. Every refusal is a NarrativeFault
// carrying a code the caller supplied, so the phase that owns the field decides the public code.

import { types } from 'node:util';

import { NarrativeFault } from './contracts.js';
import type { Budget, Plain, RefusalCode, Shell } from './contracts.js';

const MAX_SHELL_KEYS = 32;
const MAX_DEPTH = 24;
const MAX_ARRAY_LENGTH = 64;
const MAX_ARRAY_OWN_KEYS = MAX_ARRAY_LENGTH + 1; // indices plus the intrinsic `length`
const MAX_RECORD_KEYS = 32;

// A high surrogate without a following low one, or a low surrogate without a preceding high one.
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

type DataDescriptor = PropertyDescriptor & { value: unknown };

/** A data descriptor is own, enumerable and holds `value`; accessors never reach the caller's code. */
function readEnumerableDataDescriptor(
  target: object,
  key: string,
  shapeCode: RefusalCode,
): DataDescriptor {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (
    descriptor === undefined ||
    descriptor.enumerable !== true ||
    !Object.hasOwn(descriptor, 'value')
  ) {
    throw new NarrativeFault(shapeCode);
  }
  return descriptor as DataDescriptor;
}

/**
 * Shallow envelope check. Copies descriptor values (never property reads) into a new null-prototype
 * record and deliberately leaves every nested value untouched for a later `captureField`.
 * Proxies, including revoked ones, are rejected by `util.types.isProxy` before any reflection.
 */
export function readRecordShell(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  shapeCode: RefusalCode,
): Shell {
  if (typeof value !== 'object' || value === null) throw new NarrativeFault(shapeCode);
  if (types.isProxy(value)) throw new NarrativeFault(shapeCode);
  if (Array.isArray(value)) throw new NarrativeFault(shapeCode);

  const prototype = Object.getPrototypeOf(value) as unknown;
  if (prototype !== Object.prototype && prototype !== null) throw new NarrativeFault(shapeCode);

  // Key count is checked right after enumeration; enumeration itself is not claimed allocation-free.
  const keys = Reflect.ownKeys(value);
  if (keys.length > MAX_SHELL_KEYS) throw new NarrativeFault(shapeCode);

  const shell: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    if (typeof key !== 'string') throw new NarrativeFault(shapeCode);
    if (!required.includes(key) && !optional.includes(key)) throw new NarrativeFault(shapeCode);
    shell[key] = readEnumerableDataDescriptor(value, key, shapeCode).value;
  }
  for (const key of required) {
    if (!Object.hasOwn(shell, key)) throw new NarrativeFault(shapeCode);
  }
  return Object.freeze(shell);
}

/**
 * Exact compact-JSON bytes of braces, commas, quoted keys and colons for the keys present in the
 * shell, without any values. A missing optional key is not counted. Never stringifies the shell.
 */
export function recordFramingBytes(shell: Shell): number {
  const keys = Object.keys(shell);
  if (keys.length === 0) return 2;
  let bytes = 2 + (keys.length - 1); // braces and commas
  for (const key of keys) {
    bytes += Buffer.byteLength(JSON.stringify(key), 'utf8') + 1; // quoted key and colon
  }
  return bytes;
}

type SnapshotState = { remaining: number };

function charge(state: SnapshotState, bytes: number, limitCode: RefusalCode): void {
  if (bytes > state.remaining) throw new NarrativeFault(limitCode);
  state.remaining -= bytes;
}

/**
 * Charges one JSON string (a value or a record key). The code-unit lower bound runs first so an
 * over-budget string refuses before any scan for a malformed scalar later in it.
 */
function chargeString(
  text: string,
  state: SnapshotState,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
  extraBytes: number,
): void {
  // Each UTF-16 code unit encodes to at least one byte, plus the two quotes.
  if (text.length + 2 + extraBytes > state.remaining) throw new NarrativeFault(limitCode);
  if (LONE_SURROGATE_PATTERN.test(text)) throw new NarrativeFault(shapeCode);
  charge(state, Buffer.byteLength(JSON.stringify(text), 'utf8') + extraBytes, limitCode);
}

function snapshotScalar(
  value: unknown,
  state: SnapshotState,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): Plain {
  if (value === null) {
    charge(state, 4, limitCode);
    return null;
  }
  if (typeof value === 'boolean') {
    charge(state, value ? 4 : 5, limitCode);
    return value;
  }
  if (typeof value === 'number') {
    // Integers only: no floats, nonfinite values, unsafe integers or negative zero.
    if (!Number.isSafeInteger(value) || Object.is(value, -0)) throw new NarrativeFault(shapeCode);
    charge(state, String(value).length, limitCode);
    return value;
  }
  if (typeof value === 'string') {
    chargeString(value, state, shapeCode, limitCode, 0);
    return value;
  }
  // undefined, bigint, symbol and function have no JSON form.
  throw new NarrativeFault(shapeCode);
}

function snapshotArray(
  array: object,
  depth: number,
  ancestors: Set<object>,
  state: SnapshotState,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): Plain[] {
  if (Object.getPrototypeOf(array) !== Array.prototype) throw new NarrativeFault(shapeCode);

  // Length comes from its own data descriptor, before any index is enumerated.
  const lengthDescriptor = Object.getOwnPropertyDescriptor(array, 'length');
  if (
    lengthDescriptor === undefined ||
    !Object.hasOwn(lengthDescriptor, 'value') ||
    lengthDescriptor.enumerable === true ||
    typeof lengthDescriptor.value !== 'number'
  ) {
    throw new NarrativeFault(shapeCode);
  }
  const length = lengthDescriptor.value as number;
  if (length > MAX_ARRAY_LENGTH) throw new NarrativeFault(limitCode);
  if (Reflect.ownKeys(array).length > MAX_ARRAY_OWN_KEYS) throw new NarrativeFault(limitCode);

  // Dense: every index is an own enumerable data property and nothing else is present.
  const elements: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    elements.push(readEnumerableDataDescriptor(array, String(index), shapeCode).value);
  }
  if (Reflect.ownKeys(array).length !== length + 1) throw new NarrativeFault(shapeCode);

  charge(state, 2 + Math.max(length - 1, 0), limitCode); // brackets and commas
  const copy: Plain[] = [];
  for (const element of elements) {
    copy.push(snapshotValue(element, depth + 1, ancestors, state, shapeCode, limitCode));
  }
  return copy;
}

function snapshotRecord(
  record: object,
  depth: number,
  ancestors: Set<object>,
  state: SnapshotState,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): { [key: string]: Plain } {
  const prototype = Object.getPrototypeOf(record) as unknown;
  if (prototype !== Object.prototype && prototype !== null) throw new NarrativeFault(shapeCode);

  const keys = Reflect.ownKeys(record);
  if (keys.length > MAX_RECORD_KEYS) throw new NarrativeFault(limitCode);

  // Validate every descriptor and key scalar before descending into any child.
  const entries: [string, unknown][] = [];
  for (const key of keys) {
    if (typeof key !== 'string') throw new NarrativeFault(shapeCode);
    entries.push([key, readEnumerableDataDescriptor(record, key, shapeCode).value]);
  }
  // ECMAScript code-unit order gives a deterministic guard traversal; it is not commitment order.
  entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  charge(state, 2 + Math.max(entries.length - 1, 0), limitCode); // braces and commas
  for (const [key] of entries) chargeString(key, state, shapeCode, limitCode, 1); // key and colon

  const copy: { [key: string]: Plain } = Object.create(null) as { [key: string]: Plain };
  for (const [key, child] of entries) {
    copy[key] = snapshotValue(child, depth + 1, ancestors, state, shapeCode, limitCode);
  }
  return copy;
}

function snapshotValue(
  value: unknown,
  depth: number,
  ancestors: Set<object>,
  state: SnapshotState,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): Plain {
  if (typeof value !== 'object' || value === null) {
    // First reject kinds that cannot be JSON; then the depth ceiling applies to every value.
    if (typeof value === 'function') throw new NarrativeFault(shapeCode);
    snapshotKindCheck(value, shapeCode);
    if (depth > MAX_DEPTH) throw new NarrativeFault(limitCode);
    return snapshotScalar(value, state, shapeCode, limitCode);
  }

  // Proxy before any reflection, then kind and prototype, then depth, then cycle, then children.
  if (types.isProxy(value)) throw new NarrativeFault(shapeCode);
  const isArray = Array.isArray(value);
  if (!isArray) {
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) throw new NarrativeFault(shapeCode);
  }
  if (depth > MAX_DEPTH) throw new NarrativeFault(limitCode);
  if (ancestors.has(value)) throw new NarrativeFault(shapeCode);

  ancestors.add(value);
  try {
    return isArray
      ? snapshotArray(value, depth, ancestors, state, shapeCode, limitCode)
      : snapshotRecord(value, depth, ancestors, state, shapeCode, limitCode);
  } finally {
    ancestors.delete(value);
  }
}

/** Rejects primitive kinds with no JSON form before the depth ceiling is consulted. */
function snapshotKindCheck(value: unknown, shapeCode: RefusalCode): void {
  const kind = typeof value;
  if (kind === 'undefined' || kind === 'bigint' || kind === 'symbol') {
    throw new NarrativeFault(shapeCode);
  }
}

/**
 * Detached bounded copy of caller data. Structural faults use `shapeCode`; depth, count and byte
 * exhaustion use `limitCode`. `bytes` is the exact compact JSON size of the returned value.
 * `rootDepth` lets a nested field keep its original depth instead of resetting to zero.
 */
export function snapshotPlain(
  value: unknown,
  maxBytes: number,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
  rootDepth = 0,
): { value: Plain; bytes: number } {
  const state: SnapshotState = { remaining: maxBytes };
  const snapshot = snapshotValue(value, rootDepth, new Set<object>(), state, shapeCode, limitCode);
  return { value: snapshot, bytes: maxBytes - state.remaining };
}

/**
 * Snapshots one deferred shell field at depth 1 against the shared raw budget. A stricter (or equal)
 * local cap wins and reports its own code; otherwise the aggregate budget reports `limitCode`.
 * Only a successful capture is charged; a fault ends the phase, so the budget is never reused.
 */
export function captureField(
  shell: Shell,
  key: string,
  budget: Budget,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
  localCap?: { bytes: number; code: RefusalCode },
): Plain {
  if (!Object.hasOwn(shell, key)) throw new NarrativeFault(shapeCode);

  const localWins = localCap !== undefined && localCap.bytes <= budget.remaining;
  const maxBytes = localWins ? localCap.bytes : budget.remaining;
  const code = localWins ? localCap.code : limitCode;

  const captured = snapshotPlain(shell[key], maxBytes, shapeCode, code, 1);
  budget.remaining -= captured.bytes;
  return captured.value;
}
