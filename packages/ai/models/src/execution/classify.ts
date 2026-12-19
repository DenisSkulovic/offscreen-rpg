// Validation of one native step result, shared by the invoker and the legacy lane. A result is accepted only when
// it is a well-formed answer or set of proposals for the step that asked for it; a malformed, hung or thrown result
// after a send is an unresolved exposure, never a rejected step.
import { isDeepStrictEqual } from 'node:util';

import {
  isLaneJson,
  sanitizeCost,
  sanitizeQuantity,
  type LaneCost,
  type LaneJson,
  type LaneNativeResult,
  type LanePart,
  type LaneQuantity,
  type LaneToolCall,
  type LaneVerdict,
  type Sent,
  type StepShape,
} from './result.js';

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;
const field = (o: object, key: string): unknown =>
  key in o ? Reflect.get(o, key) : undefined;

/**
 * The only provider continuation state qualified (MOD-15). It is replayed as JSON, so it must be plain data:
 * `isDeepStrictEqual` also refuses extra own keys and non-plain prototypes, which `JSON.stringify` would hide.
 */
const isMarker = (value: unknown): boolean =>
  isDeepStrictEqual(value, { openrouter: { reasoning_details: [] } });

/** An assistant tool call in the native response messages. */
interface Reply {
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
function repliesOf(message: unknown, into: Reply[]): string | undefined {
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
const corroborated = (
  replies: readonly Reply[],
  content: readonly LanePart[],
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

type NativeOk<Msg, Obj> = Extract<LaneNativeResult<Msg, Obj>, { kind: 'ok' }>;

const reject = (code: string, outcome: 'failed' | 'refused' = 'failed') =>
  ({ kind: 'rejected', outcome, code }) as const;
const ALLOWED_CONTENT = new Set(['text', 'reasoning', 'tool-call']);

/**
 * MOD-13: a call to a tool the step did not offer, or with input its schema refuses, is reported
 * as the supplier sent it. The native layer answered such a call with an error result of its own;
 * that reply is not the supplier's, so it is dropped here and the caller refuses the call (AGT-9)
 * or the tool does (AGT-15).
 */
function withoutNativeRefusals<Msg, Obj>(
  native: NativeOk<Msg, Obj>,
): NativeOk<Msg, Obj> {
  const refused = native.toolCalls.filter(
    (call) => call.invalid === true && typeof call.input !== 'string',
  );
  const errors = native.content.filter((part) => part.type === 'tool-error');
  if (refused.length === 0 || errors.length !== refused.length) {
    return native;
  }
  return {
    ...native,
    toolCalls: native.toolCalls.map((call) =>
      refused.includes(call)
        ? {
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            input: call.input,
          }
        : call,
    ),
    content: native.content.filter((part) => part.type !== 'tool-error'),
    responseMessages: native.responseMessages.filter(
      (message) => !isObject(message) || field(message, 'role') !== 'tool',
    ),
  };
}

/** Validates one native result against the step that asked for it (MOD-12 to MOD-15). */
function classifyNative<Msg, Obj>(
  request: StepShape,
  supplied: NativeOk<Msg, Obj>,
): LaneVerdict<Msg, Obj> {
  const native = withoutNativeRefusals(supplied);
  if (
    request.finalOnly &&
    (native.toolCalls.length > 0 || native.finishReason === 'tool-calls')
  ) {
    return reject('final-only-proposal', 'refused');
  }
  if (!native.content.every((part) => ALLOWED_CONTENT.has(part.type))) {
    return reject('unsupported-content');
  }
  const replies: Reply[] = [];
  for (const message of native.responseMessages) {
    const problem = repliesOf(message, replies);
    if (problem !== undefined) {
      return reject(problem);
    }
  }
  if (!corroborated(replies, native.content)) {
    return reject('unsupported-continuation-state');
  }
  return native.finishReason === 'stop'
    ? answerOf(request, native, replies)
    : proposalsOf(request, native, replies);
}

function answerOf<Msg, Obj>(
  request: StepShape,
  native: NativeOk<Msg, Obj>,
  replies: readonly Reply[],
): LaneVerdict<Msg, Obj> {
  const { responseMessages } = native;
  if (
    native.toolCalls.length > 0 ||
    replies.length > 0 ||
    native.content.some((part) => part.type === 'tool-call')
  ) {
    return reject('calls-on-stop');
  }
  if (request.terminal === 'object') {
    return native.object === undefined
      ? reject('object-missing')
      : {
          kind: 'accepted',
          observation: {
            kind: 'answer',
            object: native.object,
            responseMessages,
          },
        };
  }
  const text = native.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('');
  return text === ''
    ? reject('empty-answer')
    : {
        kind: 'accepted',
        observation: { kind: 'answer', text, responseMessages },
      };
}

/** The rejection code of one proposed call, or undefined when it is a well-formed, new call. */
function callProblem(
  call: LaneToolCall,
  seen: Set<string>,
): string | undefined {
  if (call.dynamic === true || call.invalid === true) {
    return 'invalid-input';
  }
  if (typeof call.toolCallId !== 'string' || call.toolCallId === '') {
    return 'invalid-call';
  }
  if (seen.has(call.toolCallId)) {
    return 'duplicate-call-id';
  }
  seen.add(call.toolCallId);
  return typeof call.toolName === 'string' ? undefined : 'invalid-call';
}

function proposalsOf<Msg, Obj>(
  request: StepShape,
  native: NativeOk<Msg, Obj>,
  replies: readonly Reply[],
): LaneVerdict<Msg, Obj> {
  if (native.finishReason !== 'tool-calls') {
    return reject('unexpected-finish');
  }
  if (native.toolCalls.length === 0) {
    return reject('no-tool-calls');
  }
  const seen = new Set<string>();
  const calls: { toolCallId: string; toolName: string; input: LaneJson }[] = [];
  for (const call of native.toolCalls) {
    const problem = callProblem(call, seen);
    if (problem !== undefined) {
      return reject(problem);
    }
    if (!isLaneJson(call.input)) {
      return reject('invalid-input');
    }
    calls.push({
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      input: call.input,
    });
  }
  const contentCalls = native.content.filter((p) => p.type === 'tool-call');
  const matches =
    replies.length === calls.length &&
    contentCalls.length === calls.length &&
    replies.every((reply) =>
      calls.some((c) => c.toolCallId === reply.id && c.toolName === reply.name),
    );
  if (!matches) {
    return reject('response-mismatch');
  }
  const { responseMessages } = native;
  return {
    kind: 'accepted',
    observation: { kind: 'proposals', calls, responseMessages },
  };
}

/** Reads one native result into a verdict and the observed quantity, cost and cleanup. Absent is never zero. */
export function readResult<Msg, Obj>(
  request: StepShape,
  sent: Sent<Msg, Obj> | 'hung',
): {
  verdict: LaneVerdict<Msg, Obj>;
  quantity: LaneQuantity;
  cost: LaneCost;
  cleanup: 'confirmed' | 'unconfirmed';
} {
  // A throw, a hang or a malformed result after a send is an unresolved exposure, never a rejected step.
  const unresolved = (code: string) =>
    ({
      verdict: { kind: 'unknown', code },
      quantity: { state: 'unresolved' },
      cost: { state: 'unresolved' },
      cleanup: 'unconfirmed',
    }) as const;
  if (sent === 'hung') {
    return unresolved('native-hung');
  }
  if (sent.threw) {
    return unresolved('native-threw');
  }
  const native = sent.native;
  try {
    const observed = {
      quantity: sanitizeQuantity(native.quantity),
      cost: sanitizeCost(native.cost),
      cleanup: native.cleanup === 'confirmed' ? 'confirmed' : 'unconfirmed',
    } as const;
    if (native.kind === 'error') {
      const code = native.transient ? 'transient' : 'native-error';
      return { ...observed, verdict: { kind: 'error', code } };
    }
    if (
      !Array.isArray(native.toolCalls) ||
      !Array.isArray(native.content) ||
      !Array.isArray(native.responseMessages)
    ) {
      throw new TypeError('malformed native result');
    }
    return { ...observed, verdict: classifyNative(request, native) };
  } catch {
    return unresolved('native-malformed');
  }
}
