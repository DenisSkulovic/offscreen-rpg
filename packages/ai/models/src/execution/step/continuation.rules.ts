// Continuation state in a native response: which response messages are plain, and whether the tool calls they
// carry are corroborated by the native content (MOD-15).
import { isDeepStrictEqual } from 'node:util';

import type { NativePart } from './step-result.types.js';

export const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;
export const field = (o: object, key: string): unknown =>
  key in o ? Reflect.get(o, key) : undefined;

/**
 * The only provider continuation state qualified (MOD-15). It is replayed as JSON, so it must be plain data:
 * `isDeepStrictEqual` also refuses extra own keys and non-plain prototypes, which `JSON.stringify` would hide.
 */
const isMarker = (value: unknown): boolean =>
  isDeepStrictEqual(value, { openrouter: { reasoning_details: [] } });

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

/** One response part: a reply, nothing (plain text), or the rejection code. */
function replyOf(part: unknown): Reply | undefined | string {
  if (!isObject(part) || !('type' in part)) {
    return 'unsupported-response';
  }
  const state = [
    field(part, 'providerOptions'),
    field(part, 'providerMetadata'),
  ].filter((value) => value !== undefined);
  if (part.type === 'text') {
    return state.length === 0 ? undefined : 'unsupported-continuation-state';
  }
  if (part.type !== 'tool-call') {
    return UNSUPPORTED_RESPONSE.has(String(part.type))
      ? 'unsupported-response'
      : 'unsupported-continuation-state';
  }
  const id = field(part, 'toolCallId');
  if (typeof id !== 'string') {
    return 'unsupported-response';
  }
  if (!state.every(isMarker)) {
    return 'unsupported-continuation-state';
  }
  return { id, name: field(part, 'toolName'), marked: state.length > 0 };
}

/** The tool calls of one response message, appended to `into`; a rejection code when the message is not plain. */
export function collectReplies(
  message: unknown,
  into: Reply[],
): string | undefined {
  if (!isObject(message) || field(message, 'role') === 'tool') {
    return 'unsupported-response';
  }
  if (
    field(message, 'providerOptions') !== undefined ||
    field(message, 'providerMetadata') !== undefined
  ) {
    return 'unsupported-continuation-state';
  }
  const parts = field(message, 'content');
  for (const part of Array.isArray(parts) ? (parts as unknown[]) : []) {
    const reply = replyOf(part);
    if (typeof reply === 'string') {
      return reply;
    }
    if (reply !== undefined) {
      into.push(reply);
    }
  }
  return undefined;
}

/** Every marked reply is corroborated by the native content's own metadata for the same call. */
export const corroborated = (
  replies: readonly Reply[],
  content: readonly NativePart[],
) =>
  replies
    .filter((reply) => reply.marked)
    .every((reply) =>
      content.some(
        (part) =>
          part.type === 'tool-call' &&
          field(part, 'toolCallId') === reply.id &&
          isMarker(field(part, 'providerMetadata')),
      ),
    );
