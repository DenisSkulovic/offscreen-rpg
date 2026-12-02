// Pure strict decoded D04 public commands and canonical request tuple.
// Decoded-data codec only: not a raw HTTP parser and not hostile-JS capture.
import {
  isScalarString,
  isSequence,
  isSha256,
  isUuidV4,
  utf8Length,
  type ScopedRevision,
  type UUID,
} from './identity.js';

export type HintValue = 'original' | 'source-bound';

export interface OpeningHints {
  readonly storytellerProfile?: string;
  readonly worldInvention?: HintValue;
}

export type OpeningSource =
  | { readonly kind: 'prompt'; readonly prompt: string }
  | {
      readonly kind: 'prepared';
      readonly presetId: string;
      readonly start: ScopedRevision;
      readonly customPrompt?: string;
    };

export interface OpeningV1 {
  readonly kind: 'opening.v1';
  readonly clientOperationId: UUID;
  readonly source: OpeningSource;
  readonly hints?: OpeningHints;
}

export interface DecisionV1 {
  readonly kind: 'decision.v1';
  readonly clientOperationId: UUID;
  readonly campaignId: UUID;
  readonly expectedSequence: number;
  readonly sceneId: UUID;
  readonly offerId: UUID;
  readonly choiceId: UUID;
}

export type CommandV1 = OpeningV1 | DecisionV1;

type HintsTuple = readonly [string | null, HintValue | null] | null;
type RevisionTuple = readonly [UUID, UUID, string, number];

export type RequestTuple =
  | readonly ['narrative.request.v1', 'opening.v1', readonly ['prompt', string], HintsTuple]
  | readonly [
      'narrative.request.v1',
      'opening.v1',
      readonly ['prepared', string, RevisionTuple, string | null],
      HintsTuple,
    ]
  | readonly [
      'narrative.request.v1',
      'decision.v1',
      UUID,
      number,
      UUID,
      UUID,
      UUID,
    ];

/** Compact decoded JSON and canonical tuple cap for an opening (192 KiB). */
export const OPENING_MAX_BYTES = 196608;
/** Compact decoded JSON and canonical tuple cap for a decision. */
export const DECISION_MAX_BYTES = 2048;

const PROMPT_MAX = 24000;
const PRESET_MAX = 200;
const PROFILE_MAX = 160;

const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/**
 * Exact own-enumerable-data record: ordinary or null prototype, no symbols or
 * accessors, every key required or optional. Never invokes getters.
 */
function record(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  if (Object.getOwnPropertySymbols(value).length !== 0) return null;
  const names = Object.getOwnPropertyNames(value);
  const out: Record<string, unknown> = {};
  for (const name of names) {
    if (!required.includes(name) && !optional.includes(name)) return null;
    const desc = Object.getOwnPropertyDescriptor(value, name);
    if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
    out[name] = desc.value as unknown;
  }
  for (const name of required) if (!has(out, name)) return null;
  return out;
}

/** Own-data array of exact length (no holes, no extra own props). */
function tuple(value: unknown, length: number): unknown[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  if (Object.getOwnPropertySymbols(value).length !== 0) return null;
  if (Object.getOwnPropertyNames(value).length !== length + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < length; i += 1) {
    const desc = Object.getOwnPropertyDescriptor(value, String(i));
    if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
    out.push(desc.value as unknown);
  }
  return out;
}

function text(value: unknown, max: number, opaqueId: boolean): string | null {
  if (typeof value !== 'string' || value.length > max || value.trim().length === 0) return null;
  if (!isScalarString(value)) return null;
  if (opaqueId && value.includes('\0')) return null;
  return value;
}

const prompt = (v: unknown) => text(v, PROMPT_MAX, false);
const presetId = (v: unknown) => text(v, PRESET_MAX, true);
const profileId = (v: unknown) => text(v, PROFILE_MAX, true);
const hintValue = (v: unknown): HintValue | null =>
  v === 'original' || v === 'source-bound' ? v : null;

function isGeneration(v: unknown): v is number {
  return (
    typeof v === 'number' &&
    Number.isSafeInteger(v) &&
    v >= 1 &&
    !(v === 0 && 1 / v < 0)
  );
}

function revisionTuple(
  scopeId: unknown,
  documentId: unknown,
  revisionId: unknown,
  generation: unknown,
): RevisionTuple | null {
  if (!isUuidV4(scopeId) || !isUuidV4(documentId) || !isSha256(revisionId)) return null;
  if (!isGeneration(generation)) return null;
  return [scopeId, documentId, revisionId, generation];
}

function hintsTuple(
  profile: unknown,
  invention: unknown,
): readonly [string | null, HintValue | null] | null {
  let p: string | null = null;
  let w: HintValue | null = null;
  if (profile !== undefined) {
    p = profileId(profile);
    if (p === null) return null;
  }
  if (invention !== undefined) {
    w = hintValue(invention);
    if (w === null) return null;
  }
  return [p, w];
}

function withinCap(dto: unknown, max: number): boolean {
  return utf8Length(JSON.stringify(dto)) <= max;
}

/** Strict opening DTO; returns a fresh detached copy or null. */
export function parseOpening(input: unknown): OpeningV1 | null {
  const o = record(input, ['kind', 'clientOperationId', 'source'], ['hints']);
  if (o === null || o.kind !== 'opening.v1' || !isUuidV4(o.clientOperationId)) return null;
  let source: OpeningSource;
  const probe = typeof o.source === 'object' && o.source !== null ? (o.source as { kind?: unknown }) : null;
  if (probe === null) return null;
  if (probe.kind === 'prompt') {
    const s = record(o.source, ['kind', 'prompt']);
    const p = s === null ? null : prompt(s.prompt);
    if (p === null) return null;
    source = { kind: 'prompt', prompt: p };
  } else if (probe.kind === 'prepared') {
    const s = record(o.source, ['kind', 'presetId', 'start'], ['customPrompt']);
    if (s === null) return null;
    const id = presetId(s.presetId);
    const st = record(s.start, ['scopeId', 'documentId', 'revisionId', 'generation']);
    if (id === null || st === null) return null;
    const rev = revisionTuple(st.scopeId, st.documentId, st.revisionId, st.generation);
    if (rev === null) return null;
    const start: ScopedRevision = {
      scopeId: rev[0],
      documentId: rev[1],
      revisionId: rev[2],
      generation: rev[3],
    };
    if (has(s, 'customPrompt')) {
      const c = prompt(s.customPrompt);
      if (c === null) return null;
      source = { kind: 'prepared', presetId: id, start, customPrompt: c };
    } else {
      source = { kind: 'prepared', presetId: id, start };
    }
  } else {
    return null;
  }
  const base = { kind: 'opening.v1' as const, clientOperationId: o.clientOperationId, source };
  let result: OpeningV1 = base;
  if (has(o, 'hints')) {
    const h = record(o.hints, [], ['storytellerProfile', 'worldInvention']);
    if (h === null) return null;
    const hints: { storytellerProfile?: string; worldInvention?: HintValue } = {};
    if (has(h, 'storytellerProfile')) {
      const p = profileId(h.storytellerProfile);
      if (p === null) return null;
      hints.storytellerProfile = p;
    }
    if (has(h, 'worldInvention')) {
      const w = hintValue(h.worldInvention);
      if (w === null) return null;
      hints.worldInvention = w;
    }
    result = { ...base, hints };
  }
  return withinCap(result, OPENING_MAX_BYTES) ? result : null;
}

/** Strict decision DTO; returns a fresh detached copy or null. */
export function parseDecision(input: unknown): DecisionV1 | null {
  const d = record(input, [
    'kind',
    'clientOperationId',
    'campaignId',
    'expectedSequence',
    'sceneId',
    'offerId',
    'choiceId',
  ]);
  if (d === null || d.kind !== 'decision.v1') return null;
  if (
    !isUuidV4(d.clientOperationId) ||
    !isUuidV4(d.campaignId) ||
    !isSequence(d.expectedSequence) ||
    !isUuidV4(d.sceneId) ||
    !isUuidV4(d.offerId) ||
    !isUuidV4(d.choiceId)
  ) {
    return null;
  }
  const result: DecisionV1 = {
    kind: 'decision.v1',
    clientOperationId: d.clientOperationId,
    campaignId: d.campaignId,
    expectedSequence: d.expectedSequence,
    sceneId: d.sceneId,
    offerId: d.offerId,
    choiceId: d.choiceId,
  };
  return withinCap(result, DECISION_MAX_BYTES) ? result : null;
}

function parseCommand(input: unknown): CommandV1 | null {
  if (typeof input !== 'object' || input === null) return null;
  const kind = (input as { kind?: unknown }).kind;
  if (kind === 'opening.v1') return parseOpening(input);
  if (kind === 'decision.v1') return parseDecision(input);
  return null;
}

/** Strict tuple parse; returns a fresh tuple or null. Counts tuple bytes against the cap. */
export function parseRequestTuple(input: unknown): RequestTuple | null {
  const head = Array.isArray(input) ? input : null;
  if (head === null || head[0] !== 'narrative.request.v1') return null;
  if (head[1] === 'decision.v1') {
    const t = tuple(input, 7);
    if (t === null) return null;
    const [, , campaignId, seq, sceneId, offerId, choiceId] = t;
    if (
      !isUuidV4(campaignId) ||
      !isSequence(seq) ||
      !isUuidV4(sceneId) ||
      !isUuidV4(offerId) ||
      !isUuidV4(choiceId)
    ) {
      return null;
    }
    const out: RequestTuple = [
      'narrative.request.v1',
      'decision.v1',
      campaignId,
      seq,
      sceneId,
      offerId,
      choiceId,
    ];
    return withinCap(out, DECISION_MAX_BYTES) ? out : null;
  }
  if (head[1] !== 'opening.v1') return null;
  const t = tuple(input, 4);
  if (t === null) return null;
  let hints: HintsTuple = null;
  if (t[3] !== null) {
    const h = tuple(t[3], 2);
    if (h === null) return null;
    const p = h[0] === null ? null : profileId(h[0]);
    const w = h[1] === null ? null : hintValue(h[1]);
    if ((h[0] !== null && p === null) || (h[1] !== null && w === null)) return null;
    hints = [p, w];
  }
  const src = Array.isArray(t[2]) ? (t[2] as unknown[]) : null;
  if (src === null) return null;
  let out: RequestTuple;
  if (src[0] === 'prompt') {
    const s = tuple(t[2], 2);
    const p = s === null ? null : prompt(s[1]);
    if (p === null) return null;
    out = ['narrative.request.v1', 'opening.v1', ['prompt', p], hints];
  } else if (src[0] === 'prepared') {
    const s = tuple(t[2], 4);
    if (s === null) return null;
    const id = presetId(s[1]);
    const r = tuple(s[2], 4);
    if (id === null || r === null) return null;
    const rev = revisionTuple(r[0], r[1], r[2], r[3]);
    if (rev === null) return null;
    let custom: string | null = null;
    if (s[3] !== null) {
      custom = prompt(s[3]);
      if (custom === null) return null;
    }
    out = ['narrative.request.v1', 'opening.v1', ['prepared', id, rev, custom], hints];
  } else {
    return null;
  }
  return withinCap(out, OPENING_MAX_BYTES) ? out : null;
}

/** Canonical request tuple for a decoded command, or null when the shape is refused. */
export function requestTuple(command: unknown): RequestTuple | null {
  const c = parseCommand(command);
  if (c === null) return null;
  if (c.kind === 'decision.v1') {
    return [
      'narrative.request.v1',
      'decision.v1',
      c.campaignId,
      c.expectedSequence,
      c.sceneId,
      c.offerId,
      c.choiceId,
    ];
  }
  const s = c.source;
  const h = c.hints;
  const hints: HintsTuple =
    h === undefined ? null : [h.storytellerProfile ?? null, h.worldInvention ?? null];
  const source =
    s.kind === 'prompt'
      ? (['prompt', s.prompt] as const)
      : ([
          'prepared',
          s.presetId,
          [s.start.scopeId, s.start.documentId, s.start.revisionId, s.start.generation],
          s.customPrompt ?? null,
        ] as const);
  const out = ['narrative.request.v1', 'opening.v1', source, hints] as RequestTuple;
  return withinCap(out, OPENING_MAX_BYTES) ? out : null;
}

/** Compact JSON text (UTF-8, no BOM/trailing LF) of the request tuple, or null. */
export function requestCanonical(command: unknown): string | null {
  const t = requestTuple(command);
  return t === null ? null : JSON.stringify(t);
}
