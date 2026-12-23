// Checks before an operation (AGT-48, AGT-49): cancellation, unsafe keys, size.
import { jsonText } from '../canonical-json.mapper.js';
import type { ToolOutcome } from '../ports/ports.types.js';
import type { InvocationResult } from './invocation.types.js';

export const UNSAFE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);
const encoder = new TextEncoder();

/** Serialized UTF-8 bytes; throws when the value is not serializable. */
export const byteLength = (value: unknown): number =>
  encoder.encode(jsonText(value) ?? '').length;

function hasUnsafeKey(value: unknown, depth = 0): boolean {
  if (depth > 16) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeKey(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return Reflect.ownKeys(value).some(
      (key) =>
        typeof key === 'symbol' ||
        UNSAFE_KEYS.has(key) ||
        hasUnsafeKey(Reflect.get(value, key), depth + 1),
    );
  }
  return false;
}

export const recoverableOutcome = (
  code: string,
  detail?: string,
): ToolOutcome =>
  detail === undefined
    ? { kind: 'recoverable', code }
    : { kind: 'recoverable', code, detail };

/** A refusal before the operation started: no effect. */
export const recoverable = (
  code: string,
  detail?: string,
): InvocationResult => ({
  outcome: recoverableOutcome(code, detail),
  disposition: { kind: 'known-no-effect' },
});

/** The bounded `path:code` detail of schema validation issues. */
export const issuesDetail = (
  issues: readonly { path: readonly PropertyKey[]; code: string }[],
): string =>
  issues
    .map((issue) => `${issue.path.join('.') || '(root)'}:${issue.code}`)
    .join(',')
    .slice(0, 200);

/** Refusals decided before any validation or operation: cancellation, unsafe keys, size. Undefined means proceed. */
export function prevalidateRaw(
  raw: unknown,
  maxInputBytes: number,
  signal: AbortSignal,
): InvocationResult | undefined {
  if (signal.aborted) {
    return {
      outcome: { kind: 'cancelled', effect: 'none' },
      disposition: { kind: 'known-no-effect' },
    };
  }
  if (hasUnsafeKey(raw)) {
    return recoverable('invalid-input', 'unsafe-key');
  }
  let size: number;
  try {
    size = byteLength(raw);
  } catch {
    return recoverable('invalid-input', 'not-json');
  }
  return size > maxInputBytes ? recoverable('input-too-large') : undefined;
}
