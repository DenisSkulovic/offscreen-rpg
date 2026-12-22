// What a step adds to the context (AGT-15, AGT-22 to AGT-24): its response messages, accepted only
// in the shape the turn expects, and the tool message of its batch. Workflow-safe: types only from `ai`.
import type {
  JSONValue,
  ModelMessage,
  ToolModelMessage,
  ToolResultPart,
} from 'ai';
import type { ProposedCall, ToolOutcome } from '../turn/ports.js';
import { canonicalJson } from '../canonical-json.js';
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

/** AGT-15: what to do about each refusal Agents itself gives. */
const WHAT_TO_DO: ReadonlyMap<string, string> = new Map([
  [
    'invalid-input',
    "The input does not fit the tool's schema; correct what the detail names and call again.",
  ],
  ['input-too-large', 'The input is too large; send less in one call.'],
  [
    'unknown-tool',
    'There is no such tool; call one of the tools you were given.',
  ],
  [
    'too-many-calls',
    'None of these calls ran; send fewer in one reply and the rest in a later one.',
  ],
  [
    'tool-limit',
    'None of these calls ran; make fewer calls and finish the work.',
  ],
  [
    'not-applied',
    'Nothing was changed; correct what the detail names and call again.',
  ],
  [
    'invalid-pattern',
    'Nothing was searched; give a shorter, valid regular expression.',
  ],
  [
    'file-not-found',
    'No file has that path; list the files and use one of theirs.',
  ],
  [
    'directory-not-found',
    'No directory has that path; list the files and use one of theirs.',
  ],
  [
    'file-exists',
    'A file already has that path; edit it, or choose another path.',
  ],
  ['is-directory', 'That path is a directory; name a file.'],
  ['not-directory', 'That path is a file; name a directory.'],
  [
    'directory-not-empty',
    'The directory still holds files; remove them first.',
  ],
  ['read-required', 'Read the file first, then repeat the change.'],
  [
    'stale-file',
    'The file changed since it was read; read it again, then repeat the change.',
  ],
  ['read-only', 'This cannot be changed; leave it as it is.'],
]);

function resultOutput(
  outcome: Continuing,
  caps: ContextCaps,
): ToolResultPart['output'] {
  if (outcome.kind === 'ok') {
    return { type: 'json', value: jsonCopy(outcome.output, caps) };
  }
  const message = WHAT_TO_DO.get(outcome.code);
  const value = {
    code: outcome.code,
    ...(outcome.detail !== undefined && { detail: outcome.detail }),
    ...(message !== undefined && { message }),
  };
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
    content: calls.map((call, i): ToolResultPart => {
      const outcome = outcomes[i];
      if (outcome === undefined) {
        throw new TypeError(
          'tool result outcomes must match the proposed calls',
        );
      }
      return {
        type: 'tool-result',
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: resultOutput(outcome, caps),
      };
    }),
  }));
}
