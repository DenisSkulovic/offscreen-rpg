// What a step adds to the context (AGT-15, AGT-22 to AGT-24): its response messages, accepted only
// in the shape the turn expects, and the tool message of its batch. Workflow-safe: types only from `ai`.
import type {
  JSONValue,
  ModelMessage,
  ToolModelMessage,
  ToolResultPart,
} from 'ai';
import type { ProposedCall, ToolOutcome } from '../turn/ports.js';
import { wellFormed, type ContextCaps } from './model-context.js';

/** Why messages cannot join the context: over a cap, or not acceptable at all. */
export type Rejection = 'limit' | 'incompatible';

class Rejected extends Error {
  constructor(readonly reason: Rejection) {
    super(reason);
  }
}
const reject = (reason: Rejection): never => {
  throw new Rejected(reason);
};
function rejecting<T>(fn: () => T): T | Rejection {
  try {
    return fn();
  } catch (error) {
    if (error instanceof Rejected) {
      return error.reason;
    }
    throw error;
  }
}

type Plain = Record<string, unknown>;
function isPlain(value: unknown): value is Plain {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
/** The record, if it is plain and holds no defined key outside `allowed`. */
function record(value: unknown, allowed: readonly string[]): Plain {
  const fits =
    isPlain(value) &&
    Object.keys(value).every(
      (key) => allowed.includes(key) || value[key] === undefined,
    );
  return fits ? value : reject('incompatible');
}

/** A copy of a JSON value within the depth and node caps. */
function jsonCopy(value: unknown, caps: ContextCaps): JSONValue {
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

/** Canonical JSON (sorted keys), to compare a response's call input with the proposal's. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Plain).sort(([a], [b]) =>
      a < b ? -1 : 1,
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** AGT-23: the one provider state carried, the empty OpenRouter reasoning-details marker. */
const MARKER = '{"openrouter":{"reasoning_details":[]}}';
function continuationMarker(value: unknown, caps: ContextCaps): JSONValue {
  const copied = jsonCopy(value, caps);
  return canonical(copied) === MARKER ? copied : reject('incompatible');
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
  const shaped =
    typeof p.toolCallId === 'string' &&
    typeof p.toolName === 'string' &&
    (p.providerExecuted === undefined || p.providerExecuted === false);
  if (!shaped) {
    return reject('incompatible');
  }
  return {
    type: 'tool-call',
    toolCallId: p.toolCallId as string,
    toolName: p.toolName as string,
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
  canonical(part.input) === canonical(call.input);

/**
 * A copy of a step's response messages: assistant messages of text and tool-call parts whose
 * calls are exactly `calls`, in order (AGT-22). Anything else is rejected, never dropped.
 */
export function acceptResponse(
  messages: unknown,
  calls: readonly ProposedCall[],
  caps: ContextCaps,
): ModelMessage[] | Rejection {
  return rejecting(() => {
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
  });
}

type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;

function resultOutput(
  outcome: Continuing,
  caps: ContextCaps,
): ToolResultPart['output'] {
  if (outcome.kind === 'ok') {
    return { type: 'json', value: jsonCopy(outcome.output, caps) };
  }
  const value =
    outcome.detail === undefined
      ? { code: outcome.code }
      : { code: outcome.code, detail: outcome.detail };
  return { type: 'error-json', value };
}

/** The tool message of one batch, in proposal order (AGT-15). */
export function toolResultMessage(
  calls: readonly ProposedCall[],
  outcomes: readonly Continuing[],
  caps: ContextCaps,
): ToolModelMessage | Rejection {
  return rejecting(() => ({
    role: 'tool',
    content: calls.map((call, i): ToolResultPart => ({
      type: 'tool-result',
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      output: resultOutput(outcomes[i] as Continuing, caps),
    })),
  }));
}
