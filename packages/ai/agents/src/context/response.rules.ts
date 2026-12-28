// What a step adds to the context (AGT-22 to AGT-24, AGT-181, AGT-182): its response messages, accepted only in the
// shape the turn expects. Workflow-safe: types only from `ai`.
import type { JSONValue, ModelMessage } from 'ai';
import { canonicalJson } from '../canonical-json.mapper.js';
import type { ProposedCall } from '../ports/ports.types.js';
import type { ContextCaps, Rejection } from './context.types.js';
import {
  isPlain,
  jsonCopy,
  record,
  reject,
  rejectionOf,
  type Plain,
} from './json-copy.rules.js';
import { wellFormed } from './model-context.rules.js';

/** AGT-23: the one provider state carried, the empty OpenRouter reasoning-details marker. */
const MARKER = '{"openrouter":{"reasoning_details":[]}}';
function continuationMarker(value: unknown, caps: ContextCaps): JSONValue {
  const copied = jsonCopy(value, caps);
  return canonicalJson(copied) === MARKER ? copied : reject('incompatible');
}

const TEXT_KEYS = ['type', 'text'];
const CALL_KEYS = [
  'type',
  'toolCallId',
  'toolName',
  'input',
  'providerOptions',
  'providerExecuted',
];

type CallPart = Readonly<{
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  input: JSONValue;
}>;

function callPart(part: Plain, caps: ContextCaps): CallPart {
  const p = record(part, CALL_KEYS);
  const { toolCallId, toolName } = p;
  if (
    typeof toolCallId !== 'string' ||
    typeof toolName !== 'string' ||
    !(p.providerExecuted === undefined || p.providerExecuted === false)
  ) {
    return reject('incompatible');
  }
  return {
    type: 'tool-call',
    toolCallId,
    toolName,
    input: jsonCopy(p.input, caps),
    ...(p.providerOptions === undefined
      ? {}
      : { providerOptions: continuationMarker(p.providerOptions, caps) }),
  };
}

function assistantPart(
  part: unknown,
  caps: ContextCaps,
): { type: 'text'; text: string } | CallPart {
  if (isPlain(part) && part.type === 'tool-call') {
    return callPart(part, caps);
  }
  const text = record(part, TEXT_KEYS);
  return text.type === 'text' && wellFormed(text.text)
    ? { type: 'text', text: text.text }
    : reject('incompatible');
}

function assistantMessage(message: unknown, caps: ContextCaps): ModelMessage {
  const m = record(message, ['role', 'content']);
  if (m.role !== 'assistant') {
    return reject('incompatible');
  }
  if (wellFormed(m.content)) {
    return { role: 'assistant', content: m.content };
  }
  return Array.isArray(m.content)
    ? {
        role: 'assistant',
        content: m.content.map((part: unknown) => assistantPart(part, caps)),
      }
    : reject('incompatible');
}

const sameCall = (part: CallPart, call: ProposedCall | undefined): boolean =>
  part.toolCallId === call?.toolCallId &&
  part.toolName === call.toolName &&
  canonicalJson(part.input) === canonicalJson(call.input);

/**
 * A copy of a step's response messages: assistant messages of text and tool-call parts whose
 * calls are exactly `calls`, in order (AGT-22). Anything else is rejected, never dropped.
 */
export function acceptResponse(
  messages: unknown,
  calls: readonly ProposedCall[],
  caps: ContextCaps,
): ModelMessage[] | Rejection {
  try {
    if (!Array.isArray(messages)) {
      return reject('incompatible');
    }
    const accepted = messages.map((message: unknown) =>
      assistantMessage(message, caps),
    );
    const parts = accepted.flatMap((m) =>
      typeof m.content === 'string'
        ? []
        : (m.content as readonly { type: string }[]),
    );
    const callParts = parts.filter(
      (p): p is CallPart => p.type === 'tool-call',
    );
    const exact =
      callParts.length === calls.length &&
      callParts.every((part, i) => sameCall(part, calls[i]));
    return exact ? accepted : reject('incompatible');
  } catch (error) {
    return rejectionOf(error);
  }
}

/** What the calls of a refused batch are labelled against. */
type Labels = Readonly<{
  step: number;
  usedIds: ReadonlySet<string>;
  /** The places of the calls whose id was used before them. */
  repeated: readonly number[];
  toolNames: readonly string[];
}>;

/**
 * AGT-181, AGT-182: the calls under ids of their own and the names of tools, or `unknown`. A new id
 * comes from the step and the place, so no two new ones meet.
 */
export function labelCalls(
  calls: readonly ProposedCall[],
  { step, usedIds, repeated, toolNames }: Labels,
): ProposedCall[] {
  const taken = new Set([...usedIds, ...calls.map((call) => call.toolCallId)]);
  return calls.map((call, place) => {
    let toolCallId = call.toolCallId;
    if (repeated.includes(place)) {
      toolCallId = `call_s${String(step)}_c${String(place)}`;
      while (taken.has(toolCallId)) {
        toolCallId += '_';
      }
    }
    const known = toolNames.includes(call.toolName);
    return { ...call, toolCallId, toolName: known ? call.toolName : 'unknown' };
  });
}

/** Accepted messages with the ids and names of `calls`, which are their tool calls in order. */
export function relabel(
  messages: readonly ModelMessage[],
  calls: readonly ProposedCall[],
): ModelMessage[] {
  const next = calls.values();
  return messages.map((message) =>
    message.role !== 'assistant' || typeof message.content === 'string'
      ? message
      : {
          ...message,
          content: message.content.map((part) => {
            if (part.type !== 'tool-call') {
              return part;
            }
            const { toolCallId, toolName } = next.next().value ?? part;
            return { ...part, toolCallId, toolName };
          }),
        },
  );
}
