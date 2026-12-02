// Pure strict D04 scene candidate, stored offer and public read DTO codecs.
// Decoded-data parsers only: they grant no authority and never project private intent/localKey.
// No Node, DOM, database or package imports.
import { isInt31, isScalarString, isSequence, isUuidV4, utf8Length, type UUID } from './identity.js';
import { parseReceipt, type OperationReceiptV1, type SceneRef } from './receipts.js';

/** Candidate choice: `[localKey, label, intent, descriptionOrNull]` (no caller-issued global ID). */
export type CandidateChoice = readonly [string, string, string, string | null];
/** Proposed local scene: `[title, paragraphs, prompt, choices]`. */
export type CandidateV1 = readonly [string, readonly string[], string, readonly CandidateChoice[]];
/** Stored offer choice: `[choiceId, localKey, label, intent, descriptionOrNull]`. */
export type OfferChoice = readonly [UUID, string, string, string, string | null];
/** Stored private offer tuple: `['narrative.offer.v1', offerId, prompt, choices]`. */
export type OfferV1 = readonly ['narrative.offer.v1', UUID, string, readonly OfferChoice[]];

export interface ChoiceV1 {
  readonly choiceId: UUID;
  readonly label: string;
  readonly description: string | null;
}
export interface SceneMetaV1 extends SceneRef {
  readonly parentSceneId: UUID | null;
  readonly title: string;
}
export interface SceneV1 extends SceneMetaV1 {
  readonly paragraphs: readonly string[];
  readonly offer: {
    readonly offerId: UUID;
    readonly prompt: string;
    readonly choices: readonly ChoiceV1[];
  };
}
export type CurrentV1 = {
  readonly campaignId: UUID;
  readonly viewVersion: number;
  readonly activeOperation: OperationReceiptV1 | null;
} & (
  | { readonly state: 'opening'; readonly scene: null; readonly canChoose: false }
  | { readonly state: 'playable'; readonly scene: SceneV1; readonly canChoose: boolean }
);
export interface HistoryV1 {
  readonly campaignId: UUID;
  readonly items: readonly SceneMetaV1[];
  readonly nextBefore: number | null;
}
export interface HistoricalSceneV1 {
  readonly campaignId: UUID;
  readonly scene: SceneV1;
  readonly canChoose: false;
}
export interface CollectionCursorV1 {
  readonly createdAt: string;
  readonly clientOperationId: UUID;
}
export interface CampaignSummaryV1 {
  readonly campaignId: UUID;
  readonly viewVersion: number;
  readonly head: SceneMetaV1 | null;
  readonly activeOperation: OperationReceiptV1 | null;
}
export interface CollectionItemV1 {
  readonly createdAt: string;
  readonly openingReceipt: OperationReceiptV1;
  readonly campaign: CampaignSummaryV1 | null;
}
export interface CollectionV1 {
  readonly items: readonly CollectionItemV1[];
  readonly next: CollectionCursorV1 | null;
}

const TITLE_SCALARS = 160;
const TITLE_BYTES = 200;
const PARAGRAPH_MAX = 12;
const PARAGRAPH_BYTES = 2048;
const PARAGRAPHS_BYTES = 12288;
const PROMPT_SCALARS = 500;
const CHOICE_MAX = 6;
const LABEL_SCALARS = 120;
const INTENT_SCALARS = 500;
const DESCRIPTION_SCALARS = 500;
const SCENE_MAX_BYTES = 128 * 1024;
const HISTORY_MAX_BYTES = 128 * 1024;
const COLLECTION_MAX_BYTES = 192 * 1024;
const PAGE_MAX = 50;
const LOCAL_KEY = /^[a-z][a-z0-9_-]{0,31}$/;
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const OFFER_TAG = 'narrative.offer.v1';

const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/** Exact own-enumerable-data record with exactly the listed keys; never invokes getters. */
function record(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  if (Object.getOwnPropertySymbols(value).length !== 0) return null;
  const names = Object.getOwnPropertyNames(value);
  if (names.length !== keys.length) return null;
  const out: Record<string, unknown> = {};
  for (const name of names) {
    if (!keys.includes(name)) return null;
    const desc = Object.getOwnPropertyDescriptor(value, name);
    if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
    out[name] = desc.value as unknown;
  }
  for (const key of keys) if (!has(out, key)) return null;
  return out;
}

/** Own-data array with length in [min,max]: no holes, extra properties, symbols or accessors. */
function list(value: unknown, min: number, max: number): unknown[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) return null;
  if (Object.getOwnPropertySymbols(value).length !== 0) return null;
  if (Object.getOwnPropertyNames(value).length !== value.length + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const desc = Object.getOwnPropertyDescriptor(value, String(i));
    if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
    out.push(desc.value as unknown);
  }
  return out;
}

const tuple = (value: unknown, length: number): unknown[] | null => list(value, length, length);

function scalars(value: string): number {
  let count = 0;
  for (const _ of value) count += 1;
  return count;
}

/** Scalar, nonblank, <= max scalars; preserves raw text including NUL. */
function nonblank(value: unknown, maxScalars: number): string | null {
  if (typeof value !== 'string' || value.length > maxScalars * 2) return null;
  if (!isScalarString(value) || value.trim().length === 0) return null;
  return scalars(value) <= maxScalars ? value : null;
}

function optionalText(value: unknown, maxScalars: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > maxScalars * 2) return undefined;
  if (!isScalarString(value) || scalars(value) > maxScalars) return undefined;
  return value;
}

function title(value: unknown): string | null {
  const t = nonblank(value, TITLE_SCALARS);
  if (t === null || t.includes('\0') || t.normalize('NFC') !== t) return null;
  return utf8Length(t) <= TITLE_BYTES ? t : null;
}

function paragraphs(value: unknown): string[] | null {
  const rows = list(value, 1, PARAGRAPH_MAX);
  if (rows === null) return null;
  const out: string[] = [];
  let total = 0;
  for (const row of rows) {
    if (typeof row !== 'string' || !isScalarString(row) || row.trim().length === 0) return null;
    const bytes = utf8Length(row);
    if (bytes > PARAGRAPH_BYTES) return null;
    total += bytes;
    out.push(row);
  }
  return total <= PARAGRAPHS_BYTES ? out : null;
}

/** Duplicate comparison key: trim, whitespace collapse, locale-independent lowercase. */
const dupKey = (text: string): string => text.trim().replace(/\s+/gu, ' ').toLowerCase();

const allUnique = (values: readonly string[]): boolean => new Set(values).size === values.length;

function withinCap(dto: unknown, max: number): boolean {
  return utf8Length(JSON.stringify(dto)) <= max;
}

function parseCandidateChoice(value: unknown): CandidateChoice | null {
  const t = tuple(value, 4);
  if (t === null) return null;
  const [localKey, label, intent, description] = t;
  if (typeof localKey !== 'string' || !LOCAL_KEY.test(localKey)) return null;
  const l = nonblank(label, LABEL_SCALARS);
  const i = nonblank(intent, INTENT_SCALARS);
  const d = optionalText(description, DESCRIPTION_SCALARS);
  if (l === null || i === null || d === undefined) return null;
  return [localKey, l, i, d];
}

/** Strict proposed local scene tuple; returns a fresh detached copy or null. */
export function parseCandidate(input: unknown): CandidateV1 | null {
  const t = tuple(input, 4);
  if (t === null) return null;
  const ti = title(t[0]);
  const ps = paragraphs(t[1]);
  const prompt = nonblank(t[2], PROMPT_SCALARS);
  const rows = list(t[3], 1, CHOICE_MAX);
  if (ti === null || ps === null || prompt === null || rows === null) return null;
  const choices: CandidateChoice[] = [];
  for (const row of rows) {
    const c = parseCandidateChoice(row);
    if (c === null) return null;
    choices.push(c);
  }
  if (
    !allUnique(choices.map((c) => c[0])) ||
    !allUnique(choices.map((c) => dupKey(c[1]))) ||
    !allUnique(choices.map((c) => dupKey(c[2])))
  ) {
    return null;
  }
  return [ti, ps, prompt, choices];
}

/** Strict stored offer tuple with server-issued UUIDs; returns a fresh detached copy or null. */
export function parseOffer(input: unknown): OfferV1 | null {
  const t = tuple(input, 4);
  if (t === null || t[0] !== OFFER_TAG || !isUuidV4(t[1])) return null;
  const prompt = nonblank(t[2], PROMPT_SCALARS);
  const rows = list(t[3], 1, CHOICE_MAX);
  if (prompt === null || rows === null) return null;
  const choices: OfferChoice[] = [];
  for (const row of rows) {
    const c = tuple(row, 5);
    if (c === null || !isUuidV4(c[0])) return null;
    const rest = parseCandidateChoice([c[1], c[2], c[3], c[4]]);
    if (rest === null) return null;
    choices.push([c[0], rest[0], rest[1], rest[2], rest[3]]);
  }
  if (
    !allUnique(choices.map((c) => c[0])) ||
    !allUnique(choices.map((c) => c[1])) ||
    !allUnique(choices.map((c) => dupKey(c[2]))) ||
    !allUnique(choices.map((c) => dupKey(c[3])))
  ) {
    return null;
  }
  return [OFFER_TAG, t[1], prompt, choices];
}

function parseChoice(value: unknown): ChoiceV1 | null {
  const r = record(value, ['choiceId', 'label', 'description']);
  if (r === null || !isUuidV4(r.choiceId)) return null;
  const label = nonblank(r.label, LABEL_SCALARS);
  const description = optionalText(r.description, DESCRIPTION_SCALARS);
  if (label === null || description === undefined) return null;
  return { choiceId: r.choiceId, label, description };
}

function metaFrom(r: Record<string, unknown>): SceneMetaV1 | null {
  if (!isUuidV4(r.sceneId) || !isSequence(r.sequence)) return null;
  const parent = r.parentSceneId;
  if (r.sequence === 1 ? parent !== null : !isUuidV4(parent) || parent === r.sceneId) return null;
  const t = title(r.title);
  if (t === null) return null;
  return { sceneId: r.sceneId, sequence: r.sequence, parentSceneId: parent as UUID | null, title: t };
}

/** Strict public scene metadata (no body). */
export function parseSceneMeta(input: unknown): SceneMetaV1 | null {
  const r = record(input, ['sceneId', 'sequence', 'parentSceneId', 'title']);
  return r === null ? null : metaFrom(r);
}

function sceneFrom(input: unknown): SceneV1 | null {
  const r = record(input, ['sceneId', 'sequence', 'parentSceneId', 'title', 'paragraphs', 'offer']);
  if (r === null) return null;
  const meta = metaFrom({
    sceneId: r.sceneId,
    sequence: r.sequence,
    parentSceneId: r.parentSceneId,
    title: r.title,
  });
  const ps = paragraphs(r.paragraphs);
  const o = record(r.offer, ['offerId', 'prompt', 'choices']);
  if (meta === null || ps === null || o === null || !isUuidV4(o.offerId)) return null;
  const prompt = nonblank(o.prompt, PROMPT_SCALARS);
  const rows = list(o.choices, 1, CHOICE_MAX);
  if (prompt === null || rows === null) return null;
  const choices: ChoiceV1[] = [];
  for (const row of rows) {
    const c = parseChoice(row);
    if (c === null) return null;
    choices.push(c);
  }
  if (!allUnique(choices.map((c) => c.choiceId)) || !allUnique(choices.map((c) => dupKey(c.label)))) {
    return null;
  }
  return { ...meta, paragraphs: ps, offer: { offerId: o.offerId, prompt, choices } };
}

/** Strict public scene with offer (label/description only, no localKey or intent). */
export function parseScene(input: unknown): SceneV1 | null {
  const s = sceneFrom(input);
  return s !== null && withinCap(s, SCENE_MAX_BYTES) ? s : null;
}

/** Active operation: a valid non-published receipt for this campaign. */
function activeFrom(value: unknown, campaignId: UUID): OperationReceiptV1 | null | undefined {
  if (value === null) return null;
  const r = parseReceipt(value);
  if (r === null || r.state === 'published' || r.campaignId !== campaignId) return undefined;
  return r;
}

const isViewVersion = (v: unknown): v is number => isInt31(v) && v >= 1;

/** Strict current read DTO. */
export function parseCurrent(input: unknown): CurrentV1 | null {
  const r = record(input, ['campaignId', 'viewVersion', 'activeOperation', 'state', 'scene', 'canChoose']);
  if (r === null || !isUuidV4(r.campaignId) || !isViewVersion(r.viewVersion)) return null;
  const active = activeFrom(r.activeOperation, r.campaignId);
  if (active === undefined || typeof r.canChoose !== 'boolean') return null;
  const base = { campaignId: r.campaignId, viewVersion: r.viewVersion, activeOperation: active };
  let out: CurrentV1;
  if (r.state === 'opening') {
    if (r.scene !== null || r.canChoose !== false) return null;
    // A campaign without a published head always has its opening operation as the active slot.
    if (active === null || active.kind !== 'opening') return null;
    out = { ...base, state: 'opening', scene: null, canChoose: false };
  } else if (r.state === 'playable') {
    const scene = sceneFrom(r.scene);
    if (scene === null) return null;
    if (r.canChoose && (active !== null || scene.sequence >= 2048)) return null;
    out = { ...base, state: 'playable', scene, canChoose: r.canChoose };
  } else {
    return null;
  }
  return withinCap(out, SCENE_MAX_BYTES) ? out : null;
}

/** Strict metadata-only history page: descending contiguous sequences, exact continuation. */
export function parseHistory(input: unknown): HistoryV1 | null {
  const r = record(input, ['campaignId', 'items', 'nextBefore']);
  if (r === null || !isUuidV4(r.campaignId)) return null;
  const rows = list(r.items, 0, PAGE_MAX);
  if (rows === null) return null;
  const items: SceneMetaV1[] = [];
  for (const row of rows) {
    const m = parseSceneMeta(row);
    if (m === null) return null;
    const prev = items[items.length - 1];
    if (prev !== undefined) {
      if (m.sequence !== prev.sequence - 1 || prev.parentSceneId !== m.sceneId) return null;
    }
    items.push(m);
  }
  if (!allUnique(items.map((m) => m.sceneId))) return null;
  const last = items[items.length - 1];
  if (r.nextBefore === null) {
    if (last !== undefined && last.sequence !== 1) return null;
  } else if (last === undefined || !isSequence(r.nextBefore) || r.nextBefore !== last.sequence || last.sequence === 1) {
    return null;
  }
  const out: HistoryV1 = { campaignId: r.campaignId, items, nextBefore: r.nextBefore };
  return withinCap(out, HISTORY_MAX_BYTES) ? out : null;
}

/** Strict exact-sequence historical scene; never executable. */
export function parseHistoricalScene(input: unknown): HistoricalSceneV1 | null {
  const r = record(input, ['campaignId', 'scene', 'canChoose']);
  if (r === null || !isUuidV4(r.campaignId) || r.canChoose !== false) return null;
  const scene = sceneFrom(r.scene);
  if (scene === null) return null;
  const out: HistoricalSceneV1 = { campaignId: r.campaignId, scene, canChoose: false };
  return withinCap(out, SCENE_MAX_BYTES) ? out : null;
}

function isoMillis(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_MS.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function cursorFrom(input: unknown): CollectionCursorV1 | null {
  const r = record(input, ['createdAt', 'clientOperationId']);
  if (r === null || !isoMillis(r.createdAt) || !isUuidV4(r.clientOperationId)) return null;
  return { createdAt: r.createdAt, clientOperationId: r.clientOperationId };
}

/** Strict collection cursor: UTC millisecond timestamp plus public client key only. */
export function parseCollectionCursor(input: unknown): CollectionCursorV1 | null {
  return cursorFrom(input);
}

function summaryFrom(input: unknown): CampaignSummaryV1 | null {
  const r = record(input, ['campaignId', 'viewVersion', 'head', 'activeOperation']);
  if (r === null || !isUuidV4(r.campaignId) || !isViewVersion(r.viewVersion)) return null;
  const active = activeFrom(r.activeOperation, r.campaignId);
  if (active === undefined) return null;
  const head = r.head === null ? null : parseSceneMeta(r.head);
  if (r.head !== null && head === null) return null;
  if (head === null && (active === null || active.kind !== 'opening')) return null;
  return { campaignId: r.campaignId, viewVersion: r.viewVersion, head, activeOperation: active };
}

function itemFrom(input: unknown): CollectionItemV1 | null {
  const r = record(input, ['createdAt', 'openingReceipt', 'campaign']);
  if (r === null || !isoMillis(r.createdAt)) return null;
  const receipt = parseReceipt(r.openingReceipt);
  if (receipt === null || receipt.kind !== 'opening') return null;
  if (r.campaign === null) {
    // A published opening is always associated; an unassociated reservation has no campaign.
    return receipt.state === 'published'
      ? null
      : { createdAt: r.createdAt, openingReceipt: receipt, campaign: null };
  }
  const campaign = summaryFrom(r.campaign);
  if (campaign === null || campaign.campaignId !== receipt.campaignId) return null;
  if (receipt.state === 'published' && campaign.head === null) return null;
  return { createdAt: r.createdAt, openingReceipt: receipt, campaign };
}

/** Strict collection page: opening-keyed, strictly descending, exact next cursor. */
export function parseCollection(input: unknown): CollectionV1 | null {
  const r = record(input, ['items', 'next']);
  if (r === null) return null;
  const rows = list(r.items, 0, PAGE_MAX);
  if (rows === null) return null;
  const items: CollectionItemV1[] = [];
  for (const row of rows) {
    const item = itemFrom(row);
    if (item === null) return null;
    const prev = items[items.length - 1];
    if (prev !== undefined) {
      const a = prev.createdAt;
      const b = item.createdAt;
      const ka = prev.openingReceipt.clientOperationId;
      const kb = item.openingReceipt.clientOperationId;
      if (!(b < a || (b === a && kb < ka))) return null;
    }
    items.push(item);
  }
  let next: CollectionCursorV1 | null = null;
  if (r.next !== null) {
    next = cursorFrom(r.next);
    const last = items[items.length - 1];
    if (
      next === null ||
      last === undefined ||
      next.createdAt !== last.createdAt ||
      next.clientOperationId !== last.openingReceipt.clientOperationId
    ) {
      return null;
    }
  }
  const out: CollectionV1 = { items, next };
  return withinCap(out, COLLECTION_MAX_BYTES) ? out : null;
}
