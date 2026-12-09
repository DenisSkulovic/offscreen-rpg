// Pure, Workflow-safe message policy and window selection (CTX-D01 §4, §6).
// No Node, I/O, `ai` runtime or Zod imports; byte bounds use TextEncoder; refuse, never truncate.
import type {
  JSONValue,
  ModelMessage,
  ToolModelMessage,
  ToolResultPart,
} from 'ai';
import type { ToolOutcome } from '../turn/ports.js';

/** Fixture caps (CTX §6). Overrides may only lower a cap; the defaults are the ceiling. */
export type ContextCaps = Readonly<{
  instructionsBytes: number; // instructions + host procedure bodies, combined UTF-8
  missionInputBytes: number; // mission + user input, combined UTF-8
  overviewBytes: number; // overview strings, combined UTF-8
  overviewItems: number;
  procedureItems: number;
  historyTurns: number; // completed turns accepted at ingress
  historyBytes: number; // serialized retained history
  suppliedTurnBytes: number; // one supplied turn, serialized
  suppliedHistoryBytes: number; // whole supplied history, serialized
  initialBytes: number; // serialized {instructions, messages} with no active step
  stepBytes: number; // same, with active assistant/tool messages
  callIdBytes: number;
  toolNameBytes: number;
  callInputBytes: number; // serialized call input
  resultBytes: number; // serialized tool-result part
  messages: number;
  parts: number;
  jsonDepth: number;
  jsonNodes: number;
}>;

export const CONTEXT_CAPS: ContextCaps = Object.freeze({
  instructionsBytes: 64 * 1024,
  missionInputBytes: 96 * 1024,
  overviewBytes: 2048,
  overviewItems: 8,
  procedureItems: 8,
  historyTurns: 4,
  historyBytes: 8192,
  suppliedTurnBytes: 8192,
  suppliedHistoryBytes: 32768,
  initialBytes: 256 * 1024,
  stepBytes: 2 * 1024 * 1024,
  callIdBytes: 128,
  toolNameBytes: 64,
  callInputBytes: 256 * 1024,
  resultBytes: 256 * 1024,
  messages: 512,
  parts: 1024,
  jsonDepth: 16,
  jsonNodes: 4096,
});

export type ContextRefusalCode =
  | 'invalid-input'
  | 'caps-invalid'
  | 'text-too-large'
  | 'invalid-unicode'
  | 'invalid-json'
  | 'role-not-allowed'
  | 'part-not-allowed'
  | 'message-shape'
  | 'turn-shape'
  | 'unfinished-turn'
  | 'orphan-result'
  | 'missing-result'
  | 'duplicate-call'
  | 'duplicate-result'
  | 'result-name-mismatch'
  | 'history-scope-changed'
  | 'too-many-turns'
  | 'turn-too-large'
  | 'history-too-large'
  | 'projection-too-large'
  | 'outcome-not-continuable';

export type ContextResult<T> =
  { ok: true; value: T } | { ok: false; code: ContextRefusalCode };

/** One complete, re-authorized native turn plus the disclosure scope it was produced under. */
export type CompletedTurn = Readonly<{
  scopeRef: string;
  messages: readonly ModelMessage[];
}>;

class Refusal extends Error {
  constructor(readonly code: ContextRefusalCode) {
    super(code);
  }
}
export const refuse = (code: ContextRefusalCode): never => {
  throw new Refusal(code);
};

/** Run `fn`; convert an internal refusal to a result. Unknown errors are not swallowed. */
export function guarded<T>(fn: () => T): ContextResult<T> {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof Refusal) {
      return { ok: false, code: e.code };
    }
    throw e;
  }
}

export function resolveCaps(overrides?: Partial<ContextCaps>): ContextCaps {
  if (overrides === undefined) {
    return CONTEXT_CAPS;
  }
  if (typeof overrides !== 'object' || overrides === null) {
    return refuse('caps-invalid');
  }
  const out: Record<string, number> = { ...CONTEXT_CAPS };
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in CONTEXT_CAPS) || !Number.isSafeInteger(value) || value < 0) {
      return refuse('caps-invalid');
    }
    out[key] = Math.min(out[key] as number, value);
  }
  return Object.freeze(out) as unknown as ContextCaps;
}

const encoder = new TextEncoder();

function wellFormed(s: string): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) {
        refuse('invalid-unicode');
      }
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      refuse('invalid-unicode');
    }
  }
}

/** Exact UTF-8 bytes of a well-formed string; UTF-16 length is a cheap lower bound on bytes. */
export function utf8Bytes(s: string, limit: number): number {
  if (typeof s !== 'string') {
    return refuse('invalid-input');
  }
  if (s.length > limit) {
    return refuse('text-too-large');
  }
  wellFormed(s);
  return encoder.encode(s).length;
}

export const serializedBytes = (value: unknown): number =>
  encoder.encode(JSON.stringify(value)).length;

type Counters = { nodes: number };

function plainRecord(
  raw: unknown,
  allowed: readonly string[],
  code: ContextRefusalCode,
): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return refuse(code);
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) {
    return refuse(code);
  }
  if (Object.getOwnPropertySymbols(raw).length > 0) {
    return refuse(code);
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(raw)) {
    const d = Object.getOwnPropertyDescriptor(raw, key);
    if (d === undefined || !('value' in d) || !d.enumerable) {
      return refuse(code);
    }
    if (d.value === undefined) {
      continue;
    } // absent optional field
    if (!allowed.includes(key)) {
      return refuse(code);
    }
    out[key] = d.value;
  }
  return out;
}

function jsonValue(
  v: unknown,
  caps: ContextCaps,
  c: Counters,
  depth: number,
): JSONValue {
  if (++c.nodes > caps.jsonNodes || depth > caps.jsonDepth) {
    return refuse('invalid-json');
  }
  if (v === null || typeof v === 'boolean') {
    return v;
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : refuse('invalid-json');
  }
  if (typeof v === 'string') {
    wellFormed(v);
    return v;
  }
  if (Array.isArray(v)) {
    if (
      Object.getPrototypeOf(v) !== Array.prototype ||
      v.length > caps.jsonNodes
    ) {
      return refuse('invalid-json');
    }
    const out: JSONValue[] = [];
    for (let i = 0; i < v.length; i++) {
      const d = Object.getOwnPropertyDescriptor(v, String(i));
      if (d === undefined || !('value' in d)) {
        return refuse('invalid-json');
      }
      out.push(jsonValue(d.value, caps, c, depth + 1));
    }
    return out;
  }
  if (typeof v === 'object' && v !== null) {
    const proto = Object.getPrototypeOf(v);
    if (
      (proto !== Object.prototype && proto !== null) ||
      Object.getOwnPropertySymbols(v).length > 0
    ) {
      return refuse('invalid-json');
    }
    const out: Record<string, JSONValue> = {};
    for (const key of Object.getOwnPropertyNames(v)) {
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (
        key === '__proto__' ||
        d === undefined ||
        !('value' in d) ||
        !d.enumerable ||
        d.value === undefined
      ) {
        return refuse('invalid-json');
      }
      wellFormed(key);
      out[key] = jsonValue(d.value, caps, c, depth + 1);
    }
    return out;
  }
  return refuse('invalid-json');
}

const bounded = (v: unknown, caps: ContextCaps): JSONValue =>
  jsonValue(v, caps, { nodes: 0 }, 1);

function idBounded(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length === 0) {
    return refuse('message-shape');
  }
  if (utf8Bytes(v, max) > max) {
    return refuse('text-too-large');
  }
  return v;
}

type Normalized = ModelMessage;
type ToolResultOutput = ToolResultPart['output'];

/** Rebuild one message from only the permitted native fields (a copy; the input is untouched). */
function normalizeMessage(raw: unknown, caps: ContextCaps): Normalized {
  const base = plainRecord(raw, ['role', 'content'], 'message-shape');
  const role = base.role;
  if (role !== 'user' && role !== 'assistant' && role !== 'tool') {
    return refuse('role-not-allowed');
  }
  const content = base.content;
  if (role === 'user') {
    if (typeof content === 'string') {
      wellFormed(content);
      return { role, content };
    }
    if (!Array.isArray(content) || content.length === 0) {
      return refuse('message-shape');
    }
    return { role, content: content.map((p) => textPart(p)) };
  }
  if (role === 'assistant') {
    if (typeof content === 'string') {
      wellFormed(content);
      return { role, content };
    }
    if (!Array.isArray(content) || content.length === 0) {
      return refuse('message-shape');
    }
    return {
      role,
      content: content.map((p) => {
        const t = (p as { type?: unknown } | null)?.type;
        return t === 'tool-call' ? callPart(p, caps) : textPart(p);
      }),
    };
  }
  if (!Array.isArray(content) || content.length === 0) {
    return refuse('message-shape');
  }
  return { role, content: content.map((p) => resultPart(p, caps)) };
}

function textPart(p: unknown): { type: 'text'; text: string } {
  const r = plainRecord(p, ['type', 'text'], 'part-not-allowed');
  if (r.type !== 'text' || typeof r.text !== 'string') {
    return refuse('part-not-allowed');
  }
  wellFormed(r.text);
  return { type: 'text', text: r.text };
}

/**
 * The one provider continuation marker admitted on an assistant tool-call part: exactly
 * `{ openrouter: { reasoning_details: [] } }`. The pinned OpenRouter adapter (3.1.0) attaches it to the
 * first tool call of a response. That adapter reads a part-level `reasoning_details` only when nonempty, so
 * the marker is wire-neutral on 3.1.0; it is preserved so the native message stays byte-identical for any
 * adapter that reads it. The shape is bound only by the literal `openrouter` key; CTX cannot know where a
 * message came from, and provenance is enforced at the lane for new responses. Anything else (other keys or providers,
 * caller options, nonempty details) is refused rather than silently dropped. Future native reasoning
 * continuation is a CTX deferred capability, not admitted here.
 */
function continuationMarker(v: unknown): {
  openrouter: { reasoning_details: [] };
} {
  const outer = plainRecord(v, ['openrouter'], 'part-not-allowed');
  const inner = plainRecord(
    outer.openrouter,
    ['reasoning_details'],
    'part-not-allowed',
  );
  const details = inner.reasoning_details;
  if (Object.keys(outer).length !== 1 || Object.keys(inner).length !== 1) {
    return refuse('part-not-allowed');
  }
  if (
    !Array.isArray(details) ||
    details.length !== 0 ||
    Object.getPrototypeOf(details) !== Array.prototype
  ) {
    return refuse('part-not-allowed');
  }
  return { openrouter: { reasoning_details: [] } };
}

function callPart(p: unknown, caps: ContextCaps) {
  const r = plainRecord(
    p,
    [
      'type',
      'toolCallId',
      'toolName',
      'input',
      'providerExecuted',
      'providerOptions',
    ],
    'part-not-allowed',
  );
  if (r.providerExecuted !== undefined && r.providerExecuted !== false) {
    return refuse('part-not-allowed');
  }
  if (!('input' in r)) {
    return refuse('message-shape');
  }
  const part = {
    type: 'tool-call' as const,
    toolCallId: idBounded(r.toolCallId, caps.callIdBytes),
    toolName: idBounded(r.toolName, caps.toolNameBytes),
    input: bounded(r.input, caps),
    ...(r.providerOptions === undefined
      ? {}
      : { providerOptions: continuationMarker(r.providerOptions) }),
  };
  if (serializedBytes(part.input) > caps.callInputBytes) {
    return refuse('text-too-large');
  }
  return part;
}

function resultPart(p: unknown, caps: ContextCaps) {
  const r = plainRecord(
    p,
    ['type', 'toolCallId', 'toolName', 'output'],
    'part-not-allowed',
  );
  if (r.type !== 'tool-result') {
    return refuse('part-not-allowed');
  }
  const o = plainRecord(r.output, ['type', 'value'], 'part-not-allowed');
  let output: ToolResultOutput;
  if (o.type === 'json' || o.type === 'error-json') {
    output = { type: o.type, value: bounded(o.value, caps) };
  } else if (o.type === 'text' || o.type === 'error-text') {
    if (typeof o.value !== 'string') {
      return refuse('part-not-allowed');
    }
    wellFormed(o.value);
    output = { type: o.type, value: o.value };
  } else {
    return refuse('part-not-allowed');
  } // execution-denied, content, custom, provider state
  const part = {
    type: 'tool-result' as const,
    toolCallId: idBounded(r.toolCallId, caps.callIdBytes),
    toolName: idBounded(r.toolName, caps.toolNameBytes),
    output,
  };
  if (serializedBytes(part) > caps.resultBytes) {
    return refuse('text-too-large');
  }
  return part;
}

const partCount = (m: ModelMessage): number =>
  typeof m.content === 'string' ? 1 : m.content.length;

function hasText(m: ModelMessage): boolean {
  if (typeof m.content === 'string') {
    return m.content.length > 0;
  }
  return m.content.some(
    (p) => p.type === 'text' && (p as { text: string }).text.length > 0,
  );
}

/**
 * Walk one turn (user first, then assistant/tool messages). Enforces pairing against `seen`
 * (call IDs across retained + active turns). `completed` requires a final text answer;
 * otherwise the turn is the active one and must end at the user message or a fully paired
 * tool message.
 */
function walkTurn(
  messages: readonly Normalized[],
  seen: Set<string>,
  completed: boolean,
): void {
  const first = messages[0];
  if (first?.role !== 'user') {
    return refuse(first ? 'role-not-allowed' : 'turn-shape');
  }
  const pending = new Map<string, string>();
  const resolved = new Set<string>();
  let last: Normalized = first;
  let lastHadCalls = false;
  for (const m of messages.slice(1)) {
    if (m.role === 'user') {
      return refuse('turn-shape');
    }
    if (m.role === 'assistant') {
      if (pending.size > 0) {
        return refuse('missing-result');
      }
      lastHadCalls = false;
      if (typeof m.content !== 'string') {
        for (const p of m.content) {
          if (p.type !== 'tool-call') {
            continue;
          }
          if (seen.has(p.toolCallId)) {
            return refuse('duplicate-call');
          }
          seen.add(p.toolCallId);
          pending.set(p.toolCallId, p.toolName);
          lastHadCalls = true;
        }
      }
    } else if (m.role === 'tool') {
      for (const p of m.content) {
        if (p.type !== 'tool-result') {
          return refuse('part-not-allowed');
        }
        if (resolved.has(p.toolCallId)) {
          return refuse('duplicate-result');
        }
        const name = pending.get(p.toolCallId);
        if (name === undefined) {
          return refuse('orphan-result');
        }
        if (name !== p.toolName) {
          return refuse('result-name-mismatch');
        }
        pending.delete(p.toolCallId);
        resolved.add(p.toolCallId);
      }
    } else {
      return refuse('role-not-allowed');
    }
    last = m;
  }
  if (pending.size > 0) {
    return refuse('missing-result');
  }
  if (completed) {
    if (last.role !== 'assistant' || lastHadCalls || !hasText(last)) {
      return refuse('unfinished-turn');
    }
  } else if (last.role === 'assistant') {
    return refuse('unfinished-turn');
  }
}

/** Validate and copy one supplied completed turn. */
export function normalizeTurn(
  turn: unknown,
  currentScope: string,
  seen: Set<string>,
  caps: ContextCaps,
): { messages: Normalized[]; bytes: number } {
  const r = plainRecord(turn, ['scopeRef', 'messages'], 'turn-shape');
  if (typeof r.scopeRef !== 'string' || !Array.isArray(r.messages)) {
    return refuse('turn-shape');
  }
  if (r.scopeRef !== currentScope) {
    return refuse('history-scope-changed');
  }
  if (r.messages.length > caps.messages) {
    return refuse('turn-too-large');
  }
  const messages = r.messages.map((m) => normalizeMessage(m, caps));
  walkTurn(messages, seen, true);
  const bytes = serializedBytes(messages);
  if (bytes > caps.suppliedTurnBytes) {
    return refuse('turn-too-large');
  }
  return { messages, bytes };
}

/** Validate and copy the active-turn tail (assistant/tool messages after the current user wrapper). */
export function normalizeActive(
  active: unknown,
  caps: ContextCaps,
): Normalized[] {
  if (!Array.isArray(active) || active.length > caps.messages) {
    return refuse('invalid-input');
  }
  return active.map((m) => normalizeMessage(m, caps));
}

export type WindowInput = Readonly<{
  instructions: string;
  turns: readonly { messages: Normalized[]; bytes: number }[];
  active: readonly Normalized[];
  wrapper: (omitted: boolean) => Normalized;
  historyOmitted: boolean;
  seen: Set<string>; // call IDs of every supplied turn
  caps: ContextCaps;
}>;

export type WindowResult = Readonly<{
  messages: Normalized[];
  retainedTurnCount: number;
}>;

/**
 * Newest contiguous complete-turn suffix that fits. Whole turns only; stops at the first turn
 * that does not fit (never skips to an older disjoint turn). Refuses when even no history fits.
 */
export function selectWindow(w: WindowInput): WindowResult {
  const n = w.turns.length;
  const limit = w.active.length > 0 ? w.caps.stepBytes : w.caps.initialBytes;
  const build = (k: number): Normalized[] => {
    const history = w.turns.slice(n - k).flatMap((t) => t.messages);
    return [...history, w.wrapper(w.historyOmitted || k < n), ...w.active];
  };
  const fits = (k: number): boolean => {
    const messages = build(k);
    if (messages.length > w.caps.messages) {
      return false;
    }
    if (messages.reduce((a, m) => a + partCount(m), 0) > w.caps.parts) {
      return false;
    }
    if (
      k > 0 &&
      serializedBytes(w.turns.slice(n - k).flatMap((t) => t.messages)) >
        w.caps.historyBytes
    ) {
      return false;
    }
    return serializedBytes({ instructions: w.instructions, messages }) <= limit;
  };
  let k: number;
  if (fits(n)) {
    k = n;
  } else {
    if (!fits(0)) {
      return refuse('projection-too-large');
    }
    k = 0;
    while (k < n && fits(k + 1)) {
      k++;
    }
  }
  const messages = build(k);
  // Retained suffix is validated again together with the active tail against one ID space.
  const seen = new Set<string>();
  for (const t of w.turns.slice(n - k)) {
    walkTurn(t.messages, seen, true);
  }
  walkTurn([w.wrapper(false), ...w.active], seen, false);
  return { messages, retainedTurnCount: k };
}

/**
 * Build the native tool message for one assistant proposal batch, in proposal order.
 * `ok` -> `json`; `recoverable` -> `error-json {code, detail?}`. Every other outcome is not
 * a continuation (the core holds, fails or stops); it is refused here, never encoded.
 */
export function buildToolResultMessage(
  calls: readonly Readonly<{ toolCallId: string; toolName: string }>[],
  outcomes: readonly ToolOutcome[],
  overrides?: Partial<ContextCaps>,
): ContextResult<ToolModelMessage> {
  return guarded(() => {
    const caps = resolveCaps(overrides);
    if (
      !Array.isArray(calls) ||
      calls.length === 0 ||
      calls.length !== outcomes.length
    ) {
      return refuse('invalid-input');
    }
    const content = calls.map((call, i) => {
      const outcome = outcomes[i];
      if (outcome === undefined) {
        return refuse('invalid-input');
      }
      let output;
      if (outcome.kind === 'ok') {
        output = { type: 'json' as const, value: outcome.output };
      } else if (outcome.kind === 'recoverable') {
        output = {
          type: 'error-json' as const,
          value:
            outcome.detail === undefined
              ? { code: outcome.code }
              : { code: outcome.code, detail: outcome.detail },
        };
      } else {
        return refuse('outcome-not-continuable');
      }
      return resultPart(
        {
          type: 'tool-result',
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output,
        },
        caps,
      );
    });
    const names = new Set(content.map((p) => p.toolCallId));
    if (names.size !== content.length) {
      return refuse('duplicate-result');
    }
    return { role: 'tool' as const, content };
  });
}
