import { getTableColumns, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  isOwnerId,
  isSequence,
  isUuidV4,
  parseCandidate,
  parseCollection,
  parseCollectionCursor,
  parseCurrent,
  parseHistoricalScene,
  parseHistory,
  parseSceneMeta,
  projectReceipt,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type {
  CollectionItemV1,
  CollectionV1,
  CurrentV1,
  HistoricalSceneV1,
  HistoryV1,
  OperationReceiptV1,
  SceneMetaV1,
  SceneV1,
  UUID,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type { Database, Transaction } from '@offscreen/db';
import { BYTE_LIMITS } from '../persistence/columns.js';
import { narrativeOperation, narrativeScene } from '../persistence/index.js';
import { captureDecoded, decodeExact } from './codec.js';
import { fail } from './errors.js';
import type { ComponentPorts, Deadline, OwnerId, Permission, ReadSelection } from './ports.js';
import {
  decodeOperationRow,
  decodeSceneRow,
  lookupCampaignById,
  lookupOperationByClientKey,
  lookupOperationById,
  lookupSceneInCampaign,
} from './rows.js';
import type { CampaignRecord, OperationRecord, SceneRecord } from './rows.js';
import { withRead } from './transactions.js';
import type { SqlExec } from './transactions.js';

// Authorized public reads (CONSTRUCTION 5 first paragraph; PLAYER-SEAM 3; PHYSICAL 3). Every method is read-only:
// plain SELECTs inside a repeatable-read READ ONLY transaction, no insert/update/delete, no row lock, no enqueue,
// no stage, no wake, no version change. The actor is authenticated synchronously first (unknown => concealed
// not-found with zero SQL), then a positive current owner read permission is required inside the snapshot; every
// row is selected through an owner-scoped exact key, never a global page filtered afterwards, so a foreign or absent
// row, campaign or cursor is the identical concealed not-found. SQL rendering and driver behavior are source-reviewed
// only (no database in this task).

export type ReadResult<T> =
  | { readonly status: 'ok'; readonly dto: T }
  | { readonly status: 'not-found' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'invalid-request' };

export type ReadDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: Pick<ComponentPorts, 'authenticateActor' | 'readPermission' | 'readPassage'>;
};

const NOT_FOUND = Object.freeze({ status: 'not-found' as const });
const UNAVAILABLE = Object.freeze({ status: 'unavailable' as const });
const INVALID = Object.freeze({ status: 'invalid-request' as const });
const ok = <T>(dto: T): ReadResult<T> => ({ status: 'ok', dto });

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_SEQUENCE_READ = 2048;
const REQUEST_CAP = 2048;

type Gate<T> = { readonly owner: OwnerId; readonly request: Record<string, unknown> } | ReadResult<T>;
const gated = <T>(g: Gate<T>): g is ReadResult<T> => 'status' in g;

/** Synchronous prelude: authenticate, then detach the request (no getter/toJSON/coercion). Runs before any await. */
function prelude<T>(deps: ReadDeps, actor: unknown, request: unknown): Gate<T> {
  let owner: OwnerId | null;
  try {
    owner = deps.ports.authenticateActor(actor);
  } catch {
    return UNAVAILABLE;
  }
  if (owner === null || !isOwnerId(owner)) return NOT_FOUND;
  try {
    const detached = captureDecoded(request, REQUEST_CAP);
    if (detached === null || typeof detached !== 'object' || Array.isArray(detached)) return INVALID;
    return { owner, request: detached as Record<string, unknown> };
  } catch {
    return INVALID;
  }
}

const hasOnly = (r: Record<string, unknown>, allowed: readonly string[]): boolean => Object.keys(r).every((k) => allowed.includes(k));
const present = (r: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(r, k) && r[k] !== undefined;
const limitOf = (v: unknown): number | null => (v === undefined ? DEFAULT_LIMIT : typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_LIMIT ? v : null);

const readable = (p: Permission | null, owner: OwnerId): p is Permission =>
  p != null && typeof p === 'object' && p.ownerId === owner && p.enabled && p.readAllowed;
const writable = (p: Permission): boolean => p.writeAllowed;

/** Public classification: only the closed redacted failure set exists below the read boundary. */
function mapError<T>(_error: unknown): ReadResult<T> {
  return UNAVAILABLE; // corrupt-retained, deadline, shape, driver: typed, no raw text
}

const exec = (tx: Transaction, query: SQL): Promise<{ readonly rows: readonly unknown[] }> => (tx as unknown as SqlExec).execute(query);
const projection = (table: Parameters<typeof getTableColumns>[0]): SQL =>
  sql.join(
    Object.entries(getTableColumns(table) as Record<string, { name: string }>).map(
      ([key, col]) => sql`${sql.identifier(col.name)} AS ${sql.identifier(key)}`,
    ),
    sql.raw(', '),
  );

const receiptOf = (row: OperationRecord): OperationReceiptV1 => {
  const r = projectReceipt(row);
  return r === null ? fail('corrupt-retained') : r;
};

function metaOf(scene: SceneRecord): SceneMetaV1 {
  const meta = parseSceneMeta({ sceneId: scene.id, sequence: scene.sequence, parentSceneId: scene.parentSceneId, title: scene.title });
  return meta === null ? fail('corrupt-retained') : meta;
}

/* --------------------------------------------------------------------------------------------- readOperation */

export async function readOperation(deps: ReadDeps, actor: unknown, request: unknown, deadline: Deadline): Promise<ReadResult<OperationReceiptV1>> {
  const g = prelude<OperationReceiptV1>(deps, actor, request);
  if (gated(g)) return g;
  const { clientOperationId } = g.request;
  if (!hasOnly(g.request, ['clientOperationId']) || typeof clientOperationId !== 'string' || !isUuidV4(clientOperationId)) return INVALID;
  try {
    return await withRead(deps.db, 'campaign-authority.read.operation', deadline, async ({ tx }) => {
      if (!readable(await deps.ports.readPermission(tx, g.owner), g.owner)) return NOT_FOUND;
      const found = await lookupOperationByClientKey(tx, g.owner, clientOperationId);
      if (found.status !== 'ok') return NOT_FOUND;
      return ok(receiptOf(found.row));
    });
  } catch (error) {
    return mapError(error);
  }
}

/* ----------------------------------------------------------------------------------- current / scene bodies */

type Snapshot = {
  readonly campaign: CampaignRecord;
  readonly active: OperationRecord | null;
  readonly scene: SceneRecord | null;
};

async function activeOf(tx: Transaction, owner: OwnerId, campaign: CampaignRecord): Promise<OperationRecord | null> {
  if (campaign.activeOperationId === null) return null;
  const a = await lookupOperationById(tx, owner, campaign.activeOperationId);
  if (a.status !== 'ok') return fail('corrupt-retained');
  return a.row;
}

async function sceneAt(tx: Transaction, campaignId: UUID, sequence: number): Promise<SceneRecord | null> {
  const result = await exec(tx, sql`SELECT ${projection(narrativeScene)} FROM ${narrativeScene} WHERE ${narrativeScene.campaignId} = ${campaignId} AND ${narrativeScene.sequence} = ${sequence}`);
  if (result.rows.length > 1) return fail('corrupt-retained');
  if (result.rows.length === 0) return null;
  const row = decodeSceneRow(result.rows[0]);
  if (row.campaignId !== campaignId || row.sequence !== sequence) return fail('corrupt-retained');
  return row;
}

async function currentSnapshot(tx: Transaction, owner: OwnerId, campaignId: UUID): Promise<Snapshot | null> {
  const c = await lookupCampaignById(tx, owner, campaignId);
  if (c.status !== 'ok') return null;
  const campaign = c.row;
  const active = await activeOf(tx, owner, campaign);
  let scene: SceneRecord | null = null;
  if (campaign.headSceneId !== null) {
    const s = await lookupSceneInCampaign(tx, campaign.id, campaign.headSceneId);
    if (s.status !== 'ok' || s.row.sequence !== campaign.headSequence) return fail('corrupt-retained');
    scene = s.row;
  } else if (campaign.headSequence !== null) {
    return fail('corrupt-retained');
  }
  return { campaign, active, scene };
}

function selectionOf(owner: OwnerId, scene: SceneRecord): ReadSelection {
  const a = scene.adoption.value;
  const handle = a[7];
  return {
    ownerId: owner,
    campaignId: scene.campaignId,
    sceneId: scene.id,
    sequence: scene.sequence,
    postView: a[5],
    passageHandle: handle,
    d: a[6],
    // The scene row carries only the adoption bytes digest; the adoption identity travels with the injected port.
    adoptionRef: [scene.id, scene.adoption.sha256],
    offerId: scene.offerId,
    title: scene.title,
    selectedVersions: [[handle[3], handle[4]]],
  };
}

/** Exact immutable body outside any authority transaction; bytes must be the retained passage and parse as the candidate. */
async function readBody(deps: ReadDeps, owner: OwnerId, scene: SceneRecord, deadline: Deadline): Promise<SceneV1> {
  const selection = selectionOf(owner, scene);
  if (!(performance.now() < deadline.monotonicEndMs && Date.now() < deadline.wallEndEpochMs)) return fail('refused-shape');
  const read = await deps.ports.readPassage(selection, deadline);
  if (read.status !== 'ok') return fail('corrupt-retained');
  const { selection: got, bodyCanonical } = read.value;
  const same =
    got.ownerId === owner && got.campaignId === scene.campaignId && got.sceneId === scene.id && got.sequence === scene.sequence &&
    got.offerId === scene.offerId && got.title === scene.title && JSON.stringify(got.d) === JSON.stringify(selection.d);
  if (!same || bodyCanonical.canonical !== scene.passage.canonical || bodyCanonical.sha256 !== scene.passage.sha256) return fail('corrupt-retained');
  const body = decodeExact(bodyCanonical, parseCandidate, BYTE_LIMITS.passage).value;
  if (body[0] !== scene.title) return fail('corrupt-retained');
  const offer = scene.offer.value;
  return {
    ...metaOf(scene),
    paragraphs: [...body[1]],
    offer: { offerId: scene.offerId, prompt: offer[2], choices: offer[3].map((c) => ({ choiceId: c[0], label: c[2], description: c[4] })) },
  };
}

const sameCurrentSelector = (a: Snapshot, b: Snapshot): boolean =>
  a.campaign.id === b.campaign.id && a.campaign.viewVersion === b.campaign.viewVersion && a.campaign.headSceneId === b.campaign.headSceneId &&
  a.campaign.headSequence === b.campaign.headSequence && a.campaign.activeOperationId === b.campaign.activeOperationId &&
  (a.active?.version ?? null) === (b.active?.version ?? null) && (a.active?.phase ?? null) === (b.active?.phase ?? null) &&
  a.scene?.passage.sha256 === b.scene?.passage.sha256 && a.scene?.adoption.sha256 === b.scene?.adoption.sha256;

export async function readCurrent(deps: ReadDeps, actor: unknown, request: unknown, deadline: Deadline): Promise<ReadResult<CurrentV1>> {
  const g = prelude<CurrentV1>(deps, actor, request);
  if (gated(g)) return g;
  const { campaignId } = g.request;
  if (!hasOnly(g.request, ['campaignId']) || typeof campaignId !== 'string' || !isUuidV4(campaignId)) return INVALID;
  const { owner } = g;
  try {
    const first = await withRead(deps.db, 'campaign-authority.read.current.select', deadline, async ({ tx }) => {
      if (!readable(await deps.ports.readPermission(tx, owner), owner)) return null;
      return currentSnapshot(tx, owner, campaignId);
    });
    if (first === null) return NOT_FOUND;
    const { campaign, active, scene } = first;
    if (scene === null) {
      // Associated opening without a head: no origin read; the opening slot is always the active receipt.
      const dto = parseCurrent({
        campaignId: campaign.id, viewVersion: campaign.viewVersion, activeOperation: active === null ? null : receiptOf(active),
        state: 'opening', scene: null, canChoose: false,
      });
      return dto === null ? UNAVAILABLE : ok(dto);
    }
    const body = await readBody(deps, owner, scene, deadline);
    return await withRead(deps.db, 'campaign-authority.read.current.verify', deadline, async ({ tx }): Promise<ReadResult<CurrentV1>> => {
      const permission = await deps.ports.readPermission(tx, owner);
      if (!readable(permission, owner)) return NOT_FOUND;
      const second = await currentSnapshot(tx, owner, campaignId);
      if (second === null) return NOT_FOUND;
      if (!sameCurrentSelector(first, second)) return UNAVAILABLE;
      // Advisory only, from the fresh permission and fresh slot/sequence. The decision re-checks everything.
      // A read-only grant predicate is not part of the closed ports; see receipt gap.
      const canChoose = writable(permission) && second.active === null && scene.sequence < MAX_SEQUENCE_READ;
      const dto = parseCurrent({
        campaignId: campaign.id, viewVersion: second.campaign.viewVersion,
        activeOperation: second.active === null ? null : receiptOf(second.active),
        state: 'playable', scene: body, canChoose,
      });
      return dto === null ? UNAVAILABLE : ok(dto);
    });
  } catch (error) {
    return mapError(error);
  }
}

export async function readScene(deps: ReadDeps, actor: unknown, request: unknown, deadline: Deadline): Promise<ReadResult<HistoricalSceneV1>> {
  const g = prelude<HistoricalSceneV1>(deps, actor, request);
  if (gated(g)) return g;
  const { campaignId, sequence } = g.request;
  if (!hasOnly(g.request, ['campaignId', 'sequence']) || typeof campaignId !== 'string' || !isUuidV4(campaignId) || !isSequence(sequence)) return INVALID;
  const { owner } = g;
  try {
    const first = await withRead(deps.db, 'campaign-authority.read.scene.select', deadline, async ({ tx }) => {
      if (!readable(await deps.ports.readPermission(tx, owner), owner)) return null;
      const c = await lookupCampaignById(tx, owner, campaignId);
      if (c.status !== 'ok') return null;
      return sceneAt(tx, campaignId, sequence);
    });
    if (first === null) return NOT_FOUND;
    const body = await readBody(deps, owner, first, deadline);
    return await withRead(deps.db, 'campaign-authority.read.scene.verify', deadline, async ({ tx }): Promise<ReadResult<HistoricalSceneV1>> => {
      if (!readable(await deps.ports.readPermission(tx, owner), owner)) return NOT_FOUND;
      const c = await lookupCampaignById(tx, owner, campaignId);
      if (c.status !== 'ok') return NOT_FOUND;
      // Exact historical tuple: independent of later head advancement and of any current mount.
      const again = await sceneAt(tx, campaignId, sequence);
      if (again === null || again.id !== first.id || again.passage.sha256 !== first.passage.sha256 || again.adoption.sha256 !== first.adoption.sha256) return UNAVAILABLE;
      const dto = parseHistoricalScene({ campaignId, scene: body, canChoose: false });
      return dto === null ? UNAVAILABLE : ok(dto);
    });
  } catch (error) {
    return mapError(error);
  }
}

/* ------------------------------------------------------------------------------------------------ history */

export async function readHistory(deps: ReadDeps, actor: unknown, request: unknown, deadline: Deadline): Promise<ReadResult<HistoryV1>> {
  const g = prelude<HistoryV1>(deps, actor, request);
  if (gated(g)) return g;
  const { campaignId, beforeSequence } = g.request;
  const limit = limitOf(g.request.limit);
  if (
    !hasOnly(g.request, ['campaignId', 'beforeSequence', 'limit']) || typeof campaignId !== 'string' || !isUuidV4(campaignId) || limit === null ||
    (present(g.request, 'beforeSequence') && !isSequence(beforeSequence))
  ) {
    return INVALID;
  }
  const before = present(g.request, 'beforeSequence') ? (beforeSequence as number) : MAX_SEQUENCE_READ + 1;
  const { owner } = g;
  try {
    return await withRead(deps.db, 'campaign-authority.read.history', deadline, async ({ tx }) => {
      if (!readable(await deps.ports.readPermission(tx, owner), owner)) return NOT_FOUND;
      const c = await lookupCampaignById(tx, owner, campaignId);
      if (c.status !== 'ok') return NOT_FOUND;
      // Metadata columns only; owner proven by the campaign join, never filtered after a global page.
      const result = await exec(tx, sql`
        SELECT ${narrativeScene.id} AS "sceneId", ${narrativeScene.sequence} AS "sequence", ${narrativeScene.parentSceneId} AS "parentSceneId", ${narrativeScene.title} AS "title"
        FROM ${narrativeScene}
        WHERE ${narrativeScene.campaignId} = ${campaignId} AND ${narrativeScene.sequence} < ${before}
        ORDER BY ${narrativeScene.sequence} DESC
        LIMIT ${limit + 1}`);
      if (result.rows.length > limit + 1) return UNAVAILABLE;
      const metas = result.rows.map((r) => parseSceneMeta(r));
      if (metas.some((m) => m === null)) return UNAVAILABLE;
      const all = metas as SceneMetaV1[];
      const items = all.slice(0, limit);
      const last = items[items.length - 1];
      const nextBefore = all.length > limit && last !== undefined ? last.sequence : null;
      const dto = parseHistory({ campaignId, items, nextBefore });
      return dto === null ? UNAVAILABLE : ok(dto);
    });
  } catch (error) {
    return mapError(error);
  }
}

/* ------------------------------------------------------------------------------------------------- collection */

export async function listCampaigns(deps: ReadDeps, actor: unknown, request: unknown, deadline: Deadline): Promise<ReadResult<CollectionV1>> {
  const g = prelude<CollectionV1>(deps, actor, request);
  if (gated(g)) return g;
  const limit = limitOf(g.request.limit);
  const cursor = present(g.request, 'cursor') ? parseCollectionCursor(g.request.cursor) : undefined;
  if (!hasOnly(g.request, ['cursor', 'limit']) || limit === null || cursor === null) return INVALID;
  const { owner } = g;
  try {
    return await withRead(deps.db, 'campaign-authority.read.collection', deadline, async ({ tx }) => {
      if (!readable(await deps.ports.readPermission(tx, owner), owner)) return NOT_FOUND;
      let keyset: SQL = sql`TRUE`;
      if (cursor !== undefined) {
        // Cursor is correlation only: it must name an opening row owned by this actor with exactly this timestamp.
        const anchor = await lookupOperationByClientKey(tx, owner, cursor.clientOperationId);
        if (anchor.status !== 'ok' || anchor.row.kind !== 'opening' || anchor.row.createdAt.toISOString() !== cursor.createdAt) return NOT_FOUND;
        keyset = sql`(${narrativeOperation.createdAt}, ${narrativeOperation.clientKey}) < (${cursor.createdAt}::timestamptz, ${cursor.clientOperationId}::uuid)`;
      }
      const result = await exec(tx, sql`
        SELECT ${projection(narrativeOperation)} FROM ${narrativeOperation}
        WHERE ${narrativeOperation.ownerId} = ${owner} AND ${narrativeOperation.kind} = 'opening' AND ${keyset}
        ORDER BY ${narrativeOperation.createdAt} DESC, ${narrativeOperation.clientKey} DESC
        LIMIT ${limit + 1}`);
      if (result.rows.length > limit + 1) return UNAVAILABLE;
      const rows = result.rows.map((r) => decodeOperationRow(r));
      if (rows.some((r) => r.ownerId !== owner || r.kind !== 'opening')) return UNAVAILABLE;
      const page = rows.slice(0, limit);
      const items: CollectionItemV1[] = [];
      for (const op of page) {
        let campaign: CollectionItemV1['campaign'] = null;
        if (op.campaignId !== null) {
          const c = await lookupCampaignById(tx, owner, op.campaignId);
          if (c.status !== 'ok' || c.row.openingOperationId !== op.id) return UNAVAILABLE;
          let head: SceneMetaV1 | null = null;
          if (c.row.headSceneId !== null) {
            const s = await lookupSceneInCampaign(tx, c.row.id, c.row.headSceneId);
            if (s.status !== 'ok' || s.row.sequence !== c.row.headSequence) return UNAVAILABLE;
            head = metaOf(s.row);
          }
          const active = await activeOf(tx, owner, c.row);
          campaign = { campaignId: c.row.id, viewVersion: c.row.viewVersion, head, activeOperation: active === null ? null : receiptOf(active) };
        }
        items.push({ createdAt: op.createdAt.toISOString(), openingReceipt: receiptOf(op), campaign });
      }
      const last = page[page.length - 1];
      const next = rows.length > limit && last !== undefined ? { createdAt: last.createdAt.toISOString(), clientOperationId: last.clientKey } : null;
      const dto = parseCollection({ items, next });
      return dto === null ? UNAVAILABLE : ok(dto);
    });
  } catch (error) {
    return mapError(error);
  }
}
