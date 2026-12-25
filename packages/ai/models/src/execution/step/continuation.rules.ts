import { isDeepStrictEqual } from 'node:util';

import type { ContinuationProblem, NativePart } from './step-result.types.js';

/** An assistant tool call in the native response messages. */
export interface Reply {
  readonly id: string;
  readonly name: unknown;
  /** It carries the continuation marker, which the native content must corroborate. */
  readonly marked: boolean;
}

const UNSUPPORTED_RESPONSE = new Set([
  'tool-result',
  'tool-error',
  'tool-approval-request',
  'tool-approval-response',
]);

/** The tool calls of one response message, appended to `into`; a rejection code when the message is not plain (MOD-15, MOD-109). */
export function collectReplies(
  message: unknown,
  into: Reply[],
): ContinuationProblem | undefined {
  if (!isObject(message) || field(message, 'role') === 'tool') {
    return 'unsupported_response';
  }
  if (
    field(message, 'providerOptions') !== undefined ||
    field(message, 'providerMetadata') !== undefined
  ) {
    return 'unsupported_continuation_state';
  }
  const parts = field(message, 'content');
  for (const part of Array.isArray(parts) ? (parts as unknown[]) : []) {
    const reply = toReply(part);
    if (typeof reply === 'string') {
      return reply;
    }
    if (reply !== undefined) {
      into.push(reply);
    }
  }
  return undefined;
}

/** Whether the native content's own metadata for the same call corroborates every marked reply (MOD-108). */
export function isCorroborated(
  replies: readonly Reply[],
  content: readonly NativePart[],
): boolean {
  return replies
    .filter((reply) => reply.marked)
    .every((reply) =>
      content.some(
        (part) =>
          part.type === 'tool-call' &&
          field(part, 'toolCallId') === reply.id &&
          isMarker(field(part, 'providerMetadata')),
      ),
    );
}

export function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

export function field(source: object, key: string): unknown {
  return key in source ? Reflect.get(source, key) : undefined;
}

/** One response part: a reply, nothing (plain text), or the rejection code. */
function toReply(part: unknown): Reply | ContinuationProblem | undefined {
  if (!isObject(part) || !('type' in part)) {
    return 'unsupported_response';
  }
  const state = [
    field(part, 'providerOptions'),
    field(part, 'providerMetadata'),
  ].filter((value) => value !== undefined);
  if (part.type === 'text') {
    return state.length === 0 ? undefined : 'unsupported_continuation_state';
  }
  if (part.type !== 'tool-call') {
    return UNSUPPORTED_RESPONSE.has(String(part.type))
      ? 'unsupported_response'
      : 'unsupported_continuation_state';
  }
  const id = field(part, 'toolCallId');
  if (typeof id !== 'string') {
    return 'unsupported_response';
  }
  if (!state.every(isMarker)) {
    return 'unsupported_continuation_state';
  }
  return { id, name: field(part, 'toolName'), marked: state.length > 0 };
}

/**
 * The only provider continuation state qualified (MOD-15). It is replayed as JSON, so it must be plain data:
 * `isDeepStrictEqual` also refuses extra own keys and non-plain prototypes, which `JSON.stringify` would hide.
 */
function isMarker(value: unknown): boolean {
  return isDeepStrictEqual(value, { openrouter: { reasoning_details: [] } });
}
