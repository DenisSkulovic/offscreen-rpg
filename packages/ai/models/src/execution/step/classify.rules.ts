import {
  collectReplies,
  field,
  isCorroborated,
  isObject,
} from './continuation.rules.js';
import type { Reply } from './continuation.rules.js';
import {
  isPlainJson,
  sanitizeCost,
  sanitizeQuantity,
} from './result-values.rules.js';
import type {
  NativeResult,
  NativeToolCall,
  ProposalCall,
  ReadResult,
  RejectionCode,
  Sent,
  StepShape,
  StepVerdict,
  UnresolvedCode,
} from './step-result.types.js';

type NativeOk = Extract<NativeResult, { readonly kind: 'ok' }>;

const ALLOWED_CONTENT = new Set(['text', 'reasoning', 'tool-call']);

/** Reads one native result into a verdict and the observed quantity, cost and cleanup; absent is never zero (MOD-117). */
export function readResult(
  request: StepShape,
  sent: Sent | 'hung',
): ReadResult {
  if (sent === 'hung') {
    return toUnresolved('native_hung');
  }
  if (sent.threw) {
    return toUnresolved('native_threw');
  }
  const native = sent.native;
  try {
    const observed = {
      quantity: sanitizeQuantity(native.quantity),
      cost: sanitizeCost(native.cost),
      cleanup: native.cleanup === 'confirmed' ? 'confirmed' : 'unconfirmed',
    } as const;
    if (native.kind === 'error') {
      return { ...observed, verdict: toErrorVerdict(native) };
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
    return toUnresolved('native_malformed');
  }
}

/** A provider failure, with what it refused the account for, if it did (MOD-188). */
function toErrorVerdict({
  transient,
  accountRefusal,
}: Extract<NativeResult, { readonly kind: 'error' }>): StepVerdict {
  const code = transient ? 'transient' : 'native_error';
  return {
    kind: 'error',
    code,
    ...(accountRefusal !== undefined && { accountRefusal }),
  };
}

/** A throw, a hang or a malformed result after a send is an unresolved exposure, never a rejected step (MOD-115). */
function toUnresolved(code: UnresolvedCode): ReadResult {
  return {
    verdict: { kind: 'unknown', code },
    quantity: { state: 'unresolved' },
    cost: { state: 'unresolved' },
    cleanup: 'unconfirmed',
  };
}

/** Validates one native result against the step that asked for it (MOD-12 to MOD-15). */
function classifyNative(request: StepShape, supplied: NativeOk): StepVerdict {
  const native = withoutNativeRefusals(supplied);
  if (
    request.finalOnly &&
    (native.toolCalls.length > 0 || native.finishReason === 'tool-calls')
  ) {
    return {
      kind: 'rejected',
      outcome: 'refused',
      code: 'final_only_proposal',
    };
  }
  if (!native.content.every((part) => ALLOWED_CONTENT.has(part.type))) {
    return reject('unsupported_content');
  }
  const replies: Reply[] = [];
  for (const message of native.responseMessages) {
    const problem = collectReplies(message, replies);
    if (problem !== undefined) {
      return reject(problem);
    }
  }
  if (!isCorroborated(replies, native.content)) {
    return reject('unsupported_continuation_state');
  }
  return native.finishReason === 'stop'
    ? classifyAnswer(request, native, replies)
    : classifyProposals(native, replies);
}

/**
 * A call to a tool the step did not offer, or with input its schema refuses, is reported as the supplier sent it
 * (MOD-54, MOD-104). The native layer answered such a call with an error result of its own, which is not the
 * supplier's and is dropped here.
 */
function withoutNativeRefusals(native: NativeOk): NativeOk {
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

function classifyAnswer(
  request: StepShape,
  native: NativeOk,
  replies: readonly Reply[],
): StepVerdict {
  const { responseMessages } = native;
  if (
    native.hasOtherCalls === true ||
    native.toolCalls.length > 0 ||
    replies.length > 0 ||
    native.content.some((part) => part.type === 'tool-call')
  ) {
    return reject('calls_on_stop');
  }
  if (request.terminal === 'object') {
    return native.object === undefined
      ? reject('object_missing')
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
    ? reject('empty_answer')
    : {
        kind: 'accepted',
        observation: { kind: 'answer', text, responseMessages },
      };
}

function classifyProposals(
  native: NativeOk,
  replies: readonly Reply[],
): StepVerdict {
  if (native.finishReason !== 'tool-calls') {
    return reject('unexpected_finish');
  }
  if (native.hasOtherCalls === true) {
    return reject('invalid_input');
  }
  if (native.toolCalls.length === 0) {
    return reject('no_tool_calls');
  }
  const seen = new Set<string>();
  const calls: ProposalCall[] = [];
  for (const call of native.toolCalls) {
    const problem = checkCall(call, seen);
    if (problem !== undefined) {
      return reject(problem);
    }
    if (!isPlainJson(call.input)) {
      return reject('invalid_input');
    }
    calls.push({
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      input: call.input,
    });
  }
  const contentCalls = native.content.filter(
    (part) => part.type === 'tool-call',
  );
  const matches =
    replies.length === calls.length &&
    contentCalls.length === calls.length &&
    calls.every((call) =>
      replies.some(
        (reply) => reply.id === call.toolCallId && reply.name === call.toolName,
      ),
    );
  if (!matches) {
    return reject('response_mismatch');
  }
  const { responseMessages } = native;
  return {
    kind: 'accepted',
    observation: { kind: 'proposals', calls, responseMessages },
  };
}

/** The rejection code of one proposed call, or undefined when it is a well-formed, new call (MOD-53, MOD-100, MOD-101). */
function checkCall(
  call: NativeToolCall,
  seen: Set<string>,
): RejectionCode | undefined {
  if (call.dynamic === true || call.invalid === true) {
    return 'invalid_input';
  }
  if (typeof call.toolCallId !== 'string' || call.toolCallId === '') {
    return 'invalid_call';
  }
  if (seen.has(call.toolCallId)) {
    return 'duplicate_call_id';
  }
  seen.add(call.toolCallId);
  return typeof call.toolName === 'string' && call.toolName !== ''
    ? undefined
    : 'invalid_call';
}

function reject(code: RejectionCode): StepVerdict {
  return { kind: 'rejected', outcome: 'failed', code };
}
