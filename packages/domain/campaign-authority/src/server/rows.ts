import { createHash } from 'node:crypto';
import { AffectedRowConflictError, expectOneAffected } from '@offscreen/db';
import type { Transaction } from '@offscreen/db';
import { getTableColumns, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  isOwnerId,
  isSha256,
  isUuidV4,
  parseRequestTuple,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { parseOffer } from '@offscreen/campaign-contracts/narrative-campaign';
import {
  BYTE_LIMITS,
  CAMPAIGN_PROFILE,
  HELD_REASONS,
  INT31_MAX,
  MAX_SEQUENCE,
  OBSTRUCTIONS,
  OPERATION_KINDS,
  OPERATION_PHASES,
  REJECTED_REASONS,
  UNCERTAIN_REASONS,
} from '../persistence/columns.js';
import { narrativeCampaign, narrativeOperation, narrativeScene } from '../persistence/index.js';
import { decodeExact } from './codec.js';
import type { Encoded, Exact, Parser } from './codec.js';
import { checkRow } from './bounds.js';
import type { ColumnValue, Row } from './bounds.js';
import { CampaignAuthorityFailure, fail } from './errors.js';
import { parseAdoption, parseCapture, parseMark, parseResult, parseSetup } from './tuples.js';
import type { Adoption, Capture, Mark, Result, Setup, Scope } from './tuples.js';
import type { SqlExec } from './transactions.js';

// Strict row readers and transition CAS primitives (CONSTRUCTION section 3, PHYSICAL sections 3-4, CUSTODY 4.3).
// Readers never write or wake anything. A row that fails any shape, domain, pair or digest check is
// 'corrupt-retained' (unavailable), never repaired and never reported as a changed key or conflict. CAS primitives
// carry exact expected version AND phase in the WHERE clause; the outcome is typed and no constraint error is
// ever interpreted as replay. Actual SQL rendering and driver affected-row behavior are source-reviewed only.

export type Phase = (typeof OPERATION_PHASES)[number];
export type Obstruction = (typeof OBSTRUCTIONS)[number];
export type OperationKind = (typeof OPERATION_KINDS)[number];

export type OperationRecord = {
  readonly id: UUID;
  readonly ownerId: string;
  readonly clientKey: UUID;
  readonly kind: OperationKind;
  readonly reservedCampaignId: UUID;
  readonly campaignId: UUID | null;
  readonly missionId: UUID;
  readonly reservedSceneId: UUID;
  readonly baseSequence: number;
  readonly baseSceneId: UUID | null;
  readonly baseOfferId: UUID | null;
  readonly selectedChoiceId: UUID | null;
  readonly request: Encoded<NonNullable<ReturnType<typeof parseRequestTuple>>>;
  readonly setup: Encoded<Setup>;
  readonly capture: Encoded<Capture> | null;
  readonly permissionEpoch: number;
  readonly phase: Phase;
  readonly obstruction: Obstruction | null;
  readonly reason: string | null;
  readonly version: number;
  readonly lastMark: Encoded<Mark> | null;
  readonly result: Encoded<Result> | null;
  readonly publishedSceneId: UUID | null;
  readonly publishedSequence: number | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

export type CampaignRecord = {
  readonly id: UUID;
  readonly ownerId: string;
  readonly openingOperationId: UUID;
  readonly profile: typeof CAMPAIGN_PROFILE;
  readonly headSceneId: UUID | null;
  readonly headSequence: number | null;
  readonly activeOperationId: UUID | null;
  readonly viewVersion: number;
  readonly createdAt: Date;
};

export type SceneRecord = {
  readonly id: UUID;
  readonly campaignId: UUID;
  readonly sequence: number;
  readonly operationId: UUID;
  readonly parentSceneId: UUID | null;
  readonly postView: Exact;
  readonly passage: Exact;
  readonly adoption: Encoded<Adoption>;
  readonly offerId: UUID;
  readonly offer: Encoded<NonNullable<ReturnType<typeof parseOffer>>>;
  readonly title: string;
  readonly createdAt: Date;
};

/* ------------------------------------------------------------------------------------------------ decoding */

const corrupt = (): never => fail('corrupt-retained');
const sealed = <T>(value: T): T => deepFreeze(value);

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    if (!(value instanceof Date)) for (const v of Object.values(value as object)) deepFreeze(v);
  }
  return value;
}

type Kind = 'uuid' | 'uuid?' | 'text' | 'text?' | 'int' | 'int?' | 'date';

/** Exact own-key set and per-column JS type; a non-record or key mismatch is a mapping fault (refused-shape). */
function readColumns<K extends string>(table: keyof typeof DECLARED, raw: unknown, kinds: Readonly<Record<K, Kind>>): Record<K, ColumnValue> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('refused-shape');
  const names = DECLARED[table] as readonly string[];
  const keys = Object.keys(raw as object);
  if (keys.length !== names.length || !names.every((n) => Object.prototype.hasOwnProperty.call(raw, n))) {
    return fail('refused-shape');
  }
  const out: Record<string, ColumnValue> = {};
  for (const name of names) {
    const v = (raw as Record<string, unknown>)[name];
    const kind = (kinds as Readonly<Record<string, Kind>>)[name] as Kind;
    const nullable = kind.endsWith('?');
    if (v === null) {
      if (!nullable) return corrupt();
      out[name] = null;
      continue;
    }
    const base = nullable ? kind.slice(0, -1) : kind;
    if (base === 'uuid') {
      if (!isUuidV4(v)) return corrupt();
      out[name] = v;
    } else if (base === 'text') {
      if (typeof v !== 'string') return corrupt();
      out[name] = v;
    } else if (base === 'int') {
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) return corrupt();
      out[name] = v;
    } else {
      if (!(v instanceof Date) || Number.isNaN(v.getTime())) return corrupt();
      out[name] = new Date(v.getTime());
    }
  }
  return out as Record<K, ColumnValue>;
}

const DECLARED = {
  narrative_operation: Object.keys(getTableColumns(narrativeOperation)),
  narrative_campaign: Object.keys(getTableColumns(narrativeCampaign)),
  narrative_scene: Object.keys(getTableColumns(narrativeScene)),
} as const;

const checked = (table: keyof typeof DECLARED, row: Row, cap?: number): void => {
  try {
    checkRow(table, row, cap);
  } catch (error) {
    if (error instanceof CampaignAuthorityFailure) return corrupt();
    throw error;
  }
};

const inSet = <T extends string>(set: readonly T[], v: unknown): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);
const intIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const sameTuple = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Both null, or both present and verified through the named parser (decodeExact re-encodes and re-digests). */
function pairOf<T>(canonical: ColumnValue, sha: ColumnValue, parser: Parser<T>, max: number): Encoded<T> | null {
  if (canonical === null && sha === null) return null;
  if (typeof canonical !== 'string' || typeof sha !== 'string') return corrupt();
  try {
    return decodeExact({ canonical, sha256: sha as Sha256 }, parser, max);
  } catch (error) {
    if (error instanceof CampaignAuthorityFailure) return corrupt();
    throw error;
  }
}

/** Parser-less retained text (post-view, passage): must be valid JSON whose digest matches byte for byte. */
function digestOnly(canonical: ColumnValue, sha: ColumnValue, max: number): Exact {
  if (typeof canonical !== 'string' || !isSha256(sha) || Buffer.byteLength(canonical, 'utf8') > max) return corrupt();
  try {
    JSON.parse(canonical);
  } catch {
    return corrupt();
  }
  if (createHash('sha256').update(canonical, 'utf8').digest('hex') !== sha) return corrupt();
  return { canonical, sha256: sha };
}

const OPERATION_KINDS_MAP = {
  id: 'uuid', ownerId: 'text', clientKey: 'uuid', kind: 'text', reservedCampaignId: 'uuid', campaignId: 'uuid?',
  missionId: 'uuid', reservedSceneId: 'uuid', baseSequence: 'int', baseSceneId: 'uuid?', baseOfferId: 'uuid?',
  selectedChoiceId: 'uuid?', requestCanonical: 'text', requestSha: 'text', setupCanonical: 'text', setupSha: 'text',
  captureCanonical: 'text?', captureSha: 'text?', permissionEpoch: 'int', phase: 'text', obstruction: 'text?',
  reason: 'text?', version: 'int', lastMarkCanonical: 'text?', lastMarkSha: 'text?', resultCanonical: 'text?',
  resultSha: 'text?', publishedSceneId: 'uuid?', publishedSequence: 'int?', createdAt: 'date', updatedAt: 'date',
} as const satisfies Record<string, Kind>;

/** Decode one raw driver row of narrative_operation; any defect throws 'corrupt-retained' (or 'refused-shape' for a non-row). */
export function decodeOperationRow(raw: unknown): OperationRecord {
  const r = readColumns('narrative_operation', raw, OPERATION_KINDS_MAP);
  checked('narrative_operation', r);
  const ownerId = r.ownerId as string;
  const { kind, phase, obstruction, reason } = r;
  if (!isOwnerId(ownerId) || !inSet(OPERATION_KINDS, kind) || !inSet(OPERATION_PHASES, phase)) return corrupt();
  if (obstruction !== null && !inSet(OBSTRUCTIONS, obstruction)) return corrupt();
  if (!intIn(r.baseSequence, 0, MAX_SEQUENCE - 1) || !intIn(r.permissionEpoch, 1, INT31_MAX) || !intIn(r.version, 1, INT31_MAX)) return corrupt();
  if (r.publishedSequence !== null && !intIn(r.publishedSequence, 1, MAX_SEQUENCE)) return corrupt();

  const nul = (k: keyof typeof r): boolean => r[k] === null;
  // kind/base shape
  if (kind === 'opening') {
    if (r.baseSequence !== 0 || !nul('baseSceneId') || !nul('baseOfferId') || !nul('selectedChoiceId')) return corrupt();
  } else if (nul('campaignId') || (r.baseSequence as number) < 1 || nul('baseSceneId') || nul('baseOfferId') || nul('selectedChoiceId')) {
    return corrupt();
  }
  // association / capture / phase
  const unassociated = nul('campaignId');
  if (unassociated) {
    if (!nul('captureCanonical') || kind !== 'opening' || (phase !== 'opening-preparing' && phase !== 'rejected')) return corrupt();
  } else if (nul('captureCanonical') || r.campaignId !== r.reservedCampaignId || phase === 'opening-preparing') {
    return corrupt();
  }
  // result by phase
  const hasResult = r.resultCanonical !== null;
  if ((phase === 'opening-preparing' || phase === 'admitted' || phase === 'running') && hasResult) return corrupt();
  if ((phase === 'result-ready' || phase === 'published') && !hasResult) return corrupt();
  // published tuple present iff published; sequence = base + 1; scene = reserved scene
  if ((r.publishedSceneId !== null) !== (phase === 'published') || (r.publishedSequence !== null) !== (phase === 'published')) return corrupt();
  if (phase === 'published' && (r.publishedSequence !== (r.baseSequence as number) + 1 || r.publishedSceneId !== r.reservedSceneId)) return corrupt();
  // obstruction/reason pairing
  if (obstruction === null) {
    if (phase === 'rejected' ? !inSet(REJECTED_REASONS, reason) : reason !== null) return corrupt();
  } else {
    if (phase === 'published' || phase === 'rejected') return corrupt();
    if (obstruction === 'held' ? !inSet(HELD_REASONS, reason) : !inSet(UNCERTAIN_REASONS, reason)) return corrupt();
  }

  const request = pairOf(r.requestCanonical, r.requestSha, parseRequestTuple, BYTE_LIMITS.request);
  const setup = pairOf(r.setupCanonical, r.setupSha, parseSetup, BYTE_LIMITS.setup);
  const capture = pairOf(r.captureCanonical, r.captureSha, parseCapture, BYTE_LIMITS.capture);
  const lastMark = pairOf(r.lastMarkCanonical, r.lastMarkSha, parseMark, BYTE_LIMITS.mark);
  const result = pairOf(r.resultCanonical, r.resultSha, parseResult, BYTE_LIMITS.result);
  if (request === null || setup === null) return corrupt();

  // Captured and marked scope must name exactly this operation (owner, reserved campaign, operation, mission).
  const scope: Scope = [ownerId, r.reservedCampaignId as UUID, r.id as UUID, r.missionId as UUID];
  if (capture !== null) {
    const c = capture.value;
    if (!sameTuple(c[1], scope) || c[2] !== r.reservedSceneId || c[3] !== request.sha256 || c[4] !== setup.sha256 || c[5] !== r.permissionEpoch) return corrupt();
  }
  if (lastMark !== null && !sameTuple(lastMark.value[1], scope)) return corrupt();

  return sealed({
    id: r.id as UUID, ownerId, clientKey: r.clientKey as UUID, kind, reservedCampaignId: r.reservedCampaignId as UUID,
    campaignId: r.campaignId as UUID | null, missionId: r.missionId as UUID, reservedSceneId: r.reservedSceneId as UUID,
    baseSequence: r.baseSequence, baseSceneId: r.baseSceneId as UUID | null, baseOfferId: r.baseOfferId as UUID | null,
    selectedChoiceId: r.selectedChoiceId as UUID | null, request, setup, capture, permissionEpoch: r.permissionEpoch,
    phase, obstruction, reason: reason as string | null, version: r.version, lastMark, result,
    publishedSceneId: r.publishedSceneId as UUID | null, publishedSequence: r.publishedSequence as number | null,
    createdAt: r.createdAt as Date, updatedAt: r.updatedAt as Date,
  });
}

const CAMPAIGN_CAP_BYTES = 1024; // narrative_campaign states no whole-row cap; fixed ids/ints plus owner <= 256 fit well inside.

/** Decode one raw narrative_campaign row. */
export function decodeCampaignRow(raw: unknown): CampaignRecord {
  const r = readColumns('narrative_campaign', raw, {
    id: 'uuid', ownerId: 'text', openingOperationId: 'uuid', profile: 'text', headSceneId: 'uuid?', headSequence: 'int?',
    activeOperationId: 'uuid?', viewVersion: 'int', createdAt: 'date',
  } as const satisfies Record<string, Kind>);
  checked('narrative_campaign', r, CAMPAIGN_CAP_BYTES);
  if (!isOwnerId(r.ownerId) || r.profile !== CAMPAIGN_PROFILE || !intIn(r.viewVersion, 1, INT31_MAX)) return corrupt();
  if ((r.headSceneId === null) !== (r.headSequence === null)) return corrupt();
  if (r.headSequence !== null && !intIn(r.headSequence, 1, MAX_SEQUENCE)) return corrupt();
  return sealed({
    id: r.id as UUID, ownerId: r.ownerId, openingOperationId: r.openingOperationId as UUID, profile: CAMPAIGN_PROFILE,
    headSceneId: r.headSceneId as UUID | null, headSequence: r.headSequence as number | null,
    activeOperationId: r.activeOperationId as UUID | null, viewVersion: r.viewVersion, createdAt: r.createdAt as Date,
  });
}

/** Decode one raw narrative_scene row. */
export function decodeSceneRow(raw: unknown): SceneRecord {
  const r = readColumns('narrative_scene', raw, {
    id: 'uuid', campaignId: 'uuid', sequence: 'int', operationId: 'uuid', parentSceneId: 'uuid?', postViewCanonical: 'text',
    postViewSha: 'text', passageCanonical: 'text', passageSha: 'text', adoptionCanonical: 'text', adoptionSha: 'text',
    offerId: 'uuid', offerCanonical: 'text', offerSha: 'text', title: 'text', createdAt: 'date',
  } as const satisfies Record<string, Kind>);
  checked('narrative_scene', r);
  if (!intIn(r.sequence, 1, MAX_SEQUENCE) || (r.sequence === 1) !== (r.parentSceneId === null)) return corrupt();
  const title = r.title as string;
  if (Buffer.byteLength(title, 'utf8') < 1 || Buffer.byteLength(title, 'utf8') > BYTE_LIMITS.title) return corrupt();
  const postView = digestOnly(r.postViewCanonical, r.postViewSha, BYTE_LIMITS.postView);
  const passage = digestOnly(r.passageCanonical, r.passageSha, BYTE_LIMITS.passage);
  const adoption = pairOf(r.adoptionCanonical, r.adoptionSha, parseAdoption, BYTE_LIMITS.adoption);
  const offer = pairOf(r.offerCanonical, r.offerSha, parseOffer, BYTE_LIMITS.offer);
  if (adoption === null || offer === null || offer.value[1] !== r.offerId) return corrupt();
  return sealed({
    id: r.id as UUID, campaignId: r.campaignId as UUID, sequence: r.sequence, operationId: r.operationId as UUID,
    parentSceneId: r.parentSceneId as UUID | null, postView, passage, adoption, offerId: r.offerId as UUID, offer, title,
    createdAt: r.createdAt as Date,
  });
}

/* ------------------------------------------------------------------------------------------ scoped lookups */

export type Lookup<T> =
  | { readonly status: 'ok'; readonly row: T }
  | { readonly status: 'missing' }
  | { readonly status: 'forbidden' };

type AnyTable = typeof narrativeOperation | typeof narrativeCampaign | typeof narrativeScene;

/** Explicit "col" AS "key" projection so raw driver rows carry the declared camel-case keys. */
function projection(table: AnyTable): SQL {
  const cols = getTableColumns(table) as Record<string, { name: string }>;
  return sql.join(
    Object.entries(cols).map(([key, col]) => sql`${sql.identifier(col.name)} AS ${sql.identifier(key)}`),
    sql.raw(', '),
  );
}

/** Plain SELECT (never FOR UPDATE, never an UPDATE): reads cannot wake or change anything. At most one row (unique keys). */
async function selectOne(tx: Transaction, table: AnyTable, where: SQL): Promise<unknown | undefined> {
  const result = await (tx as unknown as SqlExec).execute(sql`SELECT ${projection(table)} FROM ${table} WHERE ${where}`);
  if (result.rows.length > 1) return corrupt();
  return result.rows[0];
}

const rawOwner = (raw: unknown): unknown => (raw !== null && typeof raw === 'object' ? (raw as { ownerId?: unknown }).ownerId : undefined);

/** By (owner, client_key); the owner is part of the key, so the only misses are missing. */
export async function lookupOperationByClientKey(tx: Transaction, ownerId: string, clientKey: string): Promise<Lookup<OperationRecord>> {
  if (!isOwnerId(ownerId) || !isUuidV4(clientKey)) return fail('refused-shape');
  const raw = await selectOne(tx, narrativeOperation, sql`${narrativeOperation.ownerId} = ${ownerId} AND ${narrativeOperation.clientKey} = ${clientKey}`);
  if (raw === undefined) return { status: 'missing' };
  const row = decodeOperationRow(raw);
  if (row.ownerId !== ownerId || row.clientKey !== clientKey) return corrupt();
  return { status: 'ok', row };
}

/** By operation id; a row owned by someone else is 'forbidden' and is not decoded or returned. */
export async function lookupOperationById(tx: Transaction, ownerId: string, operationId: string): Promise<Lookup<OperationRecord>> {
  if (!isOwnerId(ownerId) || !isUuidV4(operationId)) return fail('refused-shape');
  const raw = await selectOne(tx, narrativeOperation, sql`${narrativeOperation.id} = ${operationId}`);
  if (raw === undefined) return { status: 'missing' };
  if (rawOwner(raw) !== ownerId) return { status: 'forbidden' };
  const row = decodeOperationRow(raw);
  if (row.id !== operationId) return corrupt();
  return { status: 'ok', row };
}

/** By campaign id; foreign owner is 'forbidden'. */
export async function lookupCampaignById(tx: Transaction, ownerId: string, campaignId: string): Promise<Lookup<CampaignRecord>> {
  if (!isOwnerId(ownerId) || !isUuidV4(campaignId)) return fail('refused-shape');
  const raw = await selectOne(tx, narrativeCampaign, sql`${narrativeCampaign.id} = ${campaignId}`);
  if (raw === undefined) return { status: 'missing' };
  if (rawOwner(raw) !== ownerId) return { status: 'forbidden' };
  const row = decodeCampaignRow(raw);
  if (row.id !== campaignId) return corrupt();
  return { status: 'ok', row };
}

/** Scene of a campaign the caller has already scoped (campaign lookup first); mismatch of campaign is corrupt. */
export async function lookupSceneInCampaign(tx: Transaction, campaignId: string, sceneId: string): Promise<Lookup<SceneRecord>> {
  if (!isUuidV4(campaignId) || !isUuidV4(sceneId)) return fail('refused-shape');
  const raw = await selectOne(tx, narrativeScene, sql`${narrativeScene.campaignId} = ${campaignId} AND ${narrativeScene.id} = ${sceneId}`);
  if (raw === undefined) return { status: 'missing' };
  const row = decodeSceneRow(raw);
  if (row.id !== sceneId || row.campaignId !== campaignId) return corrupt();
  return { status: 'ok', row };
}

/* ----------------------------------------------------------------------------------- legal transition data */

export type Disposition = { readonly phase: Phase; readonly obstruction: Obstruction | null; readonly reason: string | null };

/** Phase edges (CUSTODY 4.1/4.3). `fromObstruction` is the set of obstruction states the edge may leave. Terminal phases have none. */
type PhaseEdge = { readonly from: Phase; readonly to: Phase; readonly fromObstruction: readonly (Obstruction | null)[] };
const RAW_EDGES: readonly PhaseEdge[] = [
  // held is legal only for the private recovery final admit (CUSTODY 4.1 recovery admit); the ordinary admit path refuses any obstruction itself.
  { from: 'opening-preparing', to: 'admitted', fromObstruction: [null, 'held'] },
  { from: 'opening-preparing', to: 'rejected', fromObstruction: [null, 'held', 'uncertain'] },
  { from: 'admitted', to: 'running', fromObstruction: [null] },
  { from: 'admitted', to: 'rejected', fromObstruction: [null, 'held', 'uncertain'] },
  { from: 'running', to: 'result-ready', fromObstruction: [null] },
  { from: 'running', to: 'rejected', fromObstruction: [null, 'held', 'uncertain'] },
  { from: 'result-ready', to: 'published', fromObstruction: [null, 'held'] },
  { from: 'result-ready', to: 'rejected', fromObstruction: [null, 'held', 'uncertain'] },
];
export const PHASE_EDGES: readonly PhaseEdge[] = Object.freeze(RAW_EDGES.map((e) => Object.freeze({ ...e, fromObstruction: Object.freeze([...e.fromObstruction]) })));

/** Same-phase obstruction edges via an ordinary mark: unobstructed->held|uncertain, held->uncertain. Never uncertain->held, held->held, clear. */
export const OBSTRUCTION_EDGES: readonly { readonly from: Obstruction | null; readonly to: Obstruction }[] = Object.freeze([
  Object.freeze({ from: null, to: 'held' as const }),
  Object.freeze({ from: null, to: 'uncertain' as const }),
  Object.freeze({ from: 'held' as const, to: 'uncertain' as const }),
]);

/** held->uncertain only with the evidence-bearing reasons (CUSTODY 4.3 table). */
export const HELD_TO_UNCERTAIN_REASONS: readonly string[] = Object.freeze(['custody-conflict', 'effect-unsettled']);

const TERMINAL: readonly Phase[] = ['published', 'rejected'];

function validDisposition(d: Disposition): boolean {
  if (!inSet(OPERATION_PHASES, d.phase)) return false;
  if (d.obstruction === null) return d.phase === 'rejected' ? inSet(REJECTED_REASONS, d.reason) : d.reason === null;
  if (TERMINAL.includes(d.phase)) return false;
  return d.obstruction === 'held' ? inSet(HELD_REASONS, d.reason) : d.obstruction === 'uncertain' ? inSet(UNCERTAIN_REASONS, d.reason) : false;
}

/** True only for an enumerated edge between two well-formed dispositions. Equal dispositions and terminal sources are refused. */
export function isLegalTransition(from: Disposition, to: Disposition): boolean {
  if (!validDisposition(from) || !validDisposition(to)) return false;
  if (TERMINAL.includes(from.phase)) return false;
  if (from.phase === to.phase) {
    if (to.obstruction === null) return false;
    if (!OBSTRUCTION_EDGES.some((e) => e.from === from.obstruction && e.to === to.obstruction)) return false;
    return from.obstruction === 'held' ? HELD_TO_UNCERTAIN_REASONS.includes(to.reason as string) : true;
  }
  const edge = PHASE_EDGES.find((e) => e.from === from.phase && e.to === to.phase);
  return edge !== undefined && edge.fromObstruction.includes(from.obstruction);
}

/* ------------------------------------------------------------------------------------------- CAS primitives */

export type CasOutcome =
  | { readonly status: 'applied'; readonly version: number }
  | { readonly status: 'stale' }
  | { readonly status: 'refused'; readonly reason: 'illegal-edge' | 'bad-patch' | 'version-exhausted' };

export type OperationTransition = {
  readonly operationId: string;
  readonly ownerId: string;
  readonly expectedVersion: number;
  readonly expected: Disposition;
  /** Required where the transition depends on admitted capture identity; null asserts no capture. Omit when irrelevant. */
  readonly expectedCaptureSha?: string | null;
  readonly to: Disposition;
  readonly updatedAt: Date;
  readonly lastMark?: Exact;
  readonly result?: Exact;
  readonly published?: { readonly sceneId: string; readonly sequence: number };
};

const ident = (col: { name: string }) => sql.identifier(col.name);

/** Run a one-row conditional write: exactly one RETURNING row is applied, zero is stale, more is corruption. No retry, no catch-as-replay. */
async function conditional(tx: Transaction, statement: SQL): Promise<boolean> {
  const result = await (tx as unknown as SqlExec).execute(statement);
  if (result.rows.length > 1) return corrupt();
  try {
    expectOneAffected(result.rows.length);
    return true;
  } catch (error) {
    if (error instanceof AffectedRowConflictError) return false;
    throw error;
  }
}

/**
 * Conditional UPDATE of one operation: WHERE id, owner, exact version, exact phase and obstruction/reason (and optional capture).
 * Bumps version exactly once. A legal edge is checked before any SQL; a stale/wrong-owner/wrong-phase row stays untouched.
 */
export async function casOperationTransition(tx: Transaction, t: OperationTransition): Promise<CasOutcome> {
  if (!isUuidV4(t.operationId) || !isOwnerId(t.ownerId) || !Number.isSafeInteger(t.expectedVersion) || t.expectedVersion < 1) return fail('refused-shape');
  if (t.expectedVersion >= INT31_MAX) return { status: 'refused', reason: 'version-exhausted' };
  if (!isLegalTransition(t.expected, t.to)) return { status: 'refused', reason: 'illegal-edge' };
  if (t.expectedCaptureSha !== undefined && t.expectedCaptureSha !== null && !isSha256(t.expectedCaptureSha)) return fail('refused-shape');
  // Patch consistency with the row CHECKs: result-ready needs a result; published needs the published tuple; neither otherwise.
  const sceneOk = t.published !== undefined && isUuidV4(t.published.sceneId) && intIn(t.published.sequence, 1, MAX_SEQUENCE);
  if ((t.to.phase === 'result-ready' && t.result === undefined) || (t.to.phase === 'published') !== (t.published !== undefined) || (t.published !== undefined && !sceneOk)) {
    return { status: 'refused', reason: 'bad-patch' };
  }
  if (t.lastMark !== undefined) pairOf(t.lastMark.canonical, t.lastMark.sha256, parseMark, BYTE_LIMITS.mark);
  if (t.result !== undefined) pairOf(t.result.canonical, t.result.sha256, parseResult, BYTE_LIMITS.result);
  if (!(t.updatedAt instanceof Date) || Number.isNaN(t.updatedAt.getTime())) return fail('refused-shape');

  const T = narrativeOperation;
  const sets: SQL[] = [
    sql`${ident(T.phase)} = ${t.to.phase}`,
    sql`${ident(T.obstruction)} = ${t.to.obstruction}`,
    sql`${ident(T.reason)} = ${t.to.reason}`,
    sql`${ident(T.version)} = ${ident(T.version)} + 1`,
    sql`${ident(T.updatedAt)} = ${t.updatedAt}`,
  ];
  if (t.lastMark) sets.push(sql`${ident(T.lastMarkCanonical)} = ${t.lastMark.canonical}`, sql`${ident(T.lastMarkSha)} = ${t.lastMark.sha256}`);
  if (t.result) sets.push(sql`${ident(T.resultCanonical)} = ${t.result.canonical}`, sql`${ident(T.resultSha)} = ${t.result.sha256}`);
  if (t.published) sets.push(sql`${ident(T.publishedSceneId)} = ${t.published.sceneId}`, sql`${ident(T.publishedSequence)} = ${t.published.sequence}`);
  const where: SQL[] = [
    sql`${ident(T.id)} = ${t.operationId}`,
    sql`${ident(T.ownerId)} = ${t.ownerId}`,
    sql`${ident(T.version)} = ${t.expectedVersion}`,
    sql`${ident(T.phase)} = ${t.expected.phase}`,
    sql`${ident(T.obstruction)} IS NOT DISTINCT FROM ${t.expected.obstruction}`,
    sql`${ident(T.reason)} IS NOT DISTINCT FROM ${t.expected.reason}`,
  ];
  if (t.expectedCaptureSha !== undefined) where.push(sql`${ident(T.captureSha)} IS NOT DISTINCT FROM ${t.expectedCaptureSha}`);

  const applied = await conditional(
    tx,
    sql`UPDATE ${T} SET ${sql.join(sets, sql.raw(', '))} WHERE ${sql.join(where, sql.raw(' AND '))} RETURNING ${ident(T.id)}`,
  );
  return applied ? { status: 'applied', version: t.expectedVersion + 1 } : { status: 'stale' };
}

export type CampaignHeadAdvance = {
  readonly campaignId: string;
  readonly ownerId: string;
  readonly expectedViewVersion: number;
  readonly expectedHeadSequence: number | null;
  readonly expectedActiveOperationId: string | null;
  readonly to: { readonly headSceneId: string; readonly headSequence: number; readonly activeOperationId: string | null };
};

/** Conditional UPDATE of the campaign head: exact view version, head sequence and active operation; head advances by exactly one. */
export async function casCampaignHead(tx: Transaction, t: CampaignHeadAdvance): Promise<CasOutcome> {
  if (!isUuidV4(t.campaignId) || !isOwnerId(t.ownerId) || !isUuidV4(t.to.headSceneId) || !Number.isSafeInteger(t.expectedViewVersion) || t.expectedViewVersion < 1) return fail('refused-shape');
  if (t.expectedActiveOperationId !== null && !isUuidV4(t.expectedActiveOperationId)) return fail('refused-shape');
  if (t.to.activeOperationId !== null && !isUuidV4(t.to.activeOperationId)) return fail('refused-shape');
  if (t.expectedViewVersion >= INT31_MAX) return { status: 'refused', reason: 'version-exhausted' };
  const next = (t.expectedHeadSequence ?? 0) + 1;
  if ((t.expectedHeadSequence !== null && !intIn(t.expectedHeadSequence, 1, MAX_SEQUENCE)) || t.to.headSequence !== next || next > MAX_SEQUENCE) {
    return { status: 'refused', reason: 'illegal-edge' };
  }
  const C = narrativeCampaign;
  const applied = await conditional(
    tx,
    sql`UPDATE ${C} SET ${ident(C.headSceneId)} = ${t.to.headSceneId}, ${ident(C.headSequence)} = ${t.to.headSequence}, ${ident(C.activeOperationId)} = ${t.to.activeOperationId}, ${ident(C.viewVersion)} = ${ident(C.viewVersion)} + 1 WHERE ${ident(C.id)} = ${t.campaignId} AND ${ident(C.ownerId)} = ${t.ownerId} AND ${ident(C.viewVersion)} = ${t.expectedViewVersion} AND ${ident(C.headSequence)} IS NOT DISTINCT FROM ${t.expectedHeadSequence} AND ${ident(C.activeOperationId)} IS NOT DISTINCT FROM ${t.expectedActiveOperationId} RETURNING ${ident(C.id)}`,
  );
  return applied ? { status: 'applied', version: t.expectedViewVersion + 1 } : { status: 'stale' };
}
