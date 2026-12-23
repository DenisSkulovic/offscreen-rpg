import { createHash } from 'node:crypto';
import type { Actor, OperationAction } from './operation.types.js';

/** Versioned canonical digest of an operation's meaning: sorted keys, no whitespace. */
export function canonicalDigest(
  action: OperationAction,
  actor: Actor,
  input: unknown,
): string {
  if (input === undefined) {
    throw new Error('Digest input is undefined');
  }
  return createHash('sha256')
    .update(canonicalJson({ v: 1, action, actor: actor.userId, input }))
    .digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (value === undefined) {
      throw new Error('Digest input holds undefined');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const entries = Object.entries(value)
    .filter(([, member]) => member !== undefined)
    .sort(([left], [right]) => {
      if (left === right) {
        return 0;
      }
      return left < right ? -1 : 1;
    });
  return `{${entries
    .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`)
    .join(',')}}`;
}
