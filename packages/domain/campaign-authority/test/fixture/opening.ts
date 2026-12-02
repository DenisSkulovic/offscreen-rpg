/* TEST-ONLY fixture opening preparation and verification (D04-E1-08.T02). Implements the prepareOriginalOpening and
   verifyOpening ports against the injected caller transaction. Nothing here opens a connection, commits, signals a
   wake or creates a table. The SQL is source-reviewed only (no database in this task); the pure derivation
   (deriveOpening, comparePreparation) carries the load-bearing semantics and has no SQL.
   Flow (FIXTURE 1 steps 2-3): the driver runs prepareOriginalOpening in its OWN managed transaction under the owner ->
   operation locks, writing one immutable fx_opening receipt plus the genesis fx_revision rows and NOTHING else (no
   root, campaign, stage or notice). A later admission transaction runs verifyOpening, which re-derives from the
   retained original setup, verifies the retained rows byte for byte, then installs the exact ordinal-0 root.
   Every id (genesis entries, root, prepId) comes from the retained Setup; prepId is derived deterministically from
   setupSha+requestSha, so a restart can never mint a new identity. After an unknown COMMIT outcome the caller must
   end the attempt and call readOriginalPreparation (fresh primary observation) before deciding anything. */
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { isUuidV4 } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Transaction } from '@offscreen/db';
import { checkRow, prospectiveRowBytes, ROW_CAP_BYTES } from '../../dist/server/bounds.js';
import type { Row } from '../../dist/server/bounds.js';
import { fail } from '../../dist/server/errors.js';
import { lookupOperationByClientKey } from '../../dist/server/rows.js';
import { activeContextBinding } from '../../dist/server/transactions.js';
import type { Binding, OwnerId, PortResult, PreparedOpening, TxContext } from '../../dist/server/ports.js';
import { buildRevision, buildRoot, decodeCatalogue, decodeExact, encodeExact, MAP_PATH, parseD, pointerPayload, SEED } from './codec.js';
import type { D, Encoded, Exact, F, G, Member, Setup } from './codec.js';
import { parseOpeningPrepared } from '../../dist/server/tuples.js';
import type { OpeningPrepared, V } from '../../dist/server/tuples.js';
import { fxCatalogue, fxOpening, fxRevision, fxRoot } from './schema.js';
import type { FixtureTx } from './seed.js';

const KIB = 1024;
const db = (tx: Transaction): FixtureTx => tx as unknown as FixtureTx;
const PREP_TAG = 'narrative.fixture-opening-prepared.v1';
const ATTACH_TAG = 'narrative.fixture-attachments.v1';
export const GENESIS_GENERATION = 1;

/* ------------------------------------------------------------------------------------------ pure derivation */

/** Everything derived once from the retained original Setup + request; nothing here allocates an id. */
export type Derived = {
  readonly setupSha: Sha256;
  readonly requestSha: Sha256;
  readonly prepared: Encoded<OpeningPrepared>;
  readonly refs: readonly F[];
  readonly entries: Exact;
  readonly revisions: readonly ReturnType<typeof buildRevision>[];
  readonly revisionRows: readonly {
    libraryId: UUID; documentId: UUID; revisionId: Sha256; versionId: UUID; storageScopeId: UUID; slotId: UUID;
    role: string; path: string; tupleCanonical: string; tupleSha: Sha256;
  }[];
  readonly root: ReturnType<typeof buildRoot>;
  readonly attachments: F;
  readonly v: V;
};

type EntryT = OpeningPrepared[6][number];
const isEntryList = (v: unknown): v is readonly EntryT[] =>
  Array.isArray(v) && v.length >= 1 && v.length <= 4 &&
  v.every((e) => Array.isArray(e) && e.length === 5 && typeof e[0] === 'string' && typeof e[1] === 'string' && isUuidV4(e[2]) && isUuidV4(e[3]) && parseD(e[4]) !== null);
const parseEntryList = (v: unknown): readonly EntryT[] | null => (isEntryList(v) ? v : null);
const parseAttach = (v: unknown): unknown => (Array.isArray(v) && v.length === 4 && v[0] === ATTACH_TAG ? v : null);

/** UUIDv4-shaped, deterministic from the original setup/request digests: identical bytes on every restart. */
export function derivePrepId(setupSha: string, requestSha: string): UUID {
  const h = createHash('sha256').update(`narrative.fixture-prep-id.v1\u0000${setupSha}\u0000${requestSha}`, 'utf8').digest();
  h[6] = ((h[6] as number) & 0x0f) | 0x40;
  h[8] = ((h[8] as number) & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}` as UUID;
}

/** Original prompt/custom prompt from the exact retained request tuple; never from a title or summary. */
export function premiseOf(request: Exact): string | null {
  if (createHash('sha256').update(request.canonical, 'utf8').digest('hex') !== request.sha256) return fail('corrupt-retained');
  let t: unknown;
  try { t = JSON.parse(request.canonical); } catch { return fail('corrupt-retained'); }
  if (!Array.isArray(t) || t.length !== 4 || t[0] !== 'narrative.request.v1' || t[1] !== 'opening.v1') return fail('corrupt-retained');
  const src: unknown = t[2];
  if (!Array.isArray(src)) return fail('corrupt-retained');
  if (src[0] === 'prompt' && typeof src[1] === 'string') return src[1];
  if (src[0] === 'prepared' && src.length === 4) return typeof src[3] === 'string' ? src[3] : null;
  return fail('corrupt-retained');
}

/**
 * Pure: derive the exact retained genesis entries, revision rows, original root, prep tuple and ref bytes from the
 * original Setup and request. `mapSource` is the catalogue source member (needed only for a mounted map pointer).
 * Deterministic: the same inputs give byte-identical output.
 */
export function deriveOpening(setup: Encoded<Setup>, request: Exact, mapSource: Member | null): Derived {
  const s = setup.value;
  const scope = s[1];
  const libraryId = s[5];
  const storageScopeId = s[6];
  const genesisRootId = s[8];
  const attachmentSetId = s[9];
  const storyAttachmentId = s[10];
  const grants: G = s[22];
  const prepared = s[15] === 'prepared';
  const premise = premiseOf(request);
  const mounted = grants.length === 1;
  if (mounted !== (mapSource !== null)) return fail('refused-shape');
  const payloads: Record<string, string | null> = {
    settings: JSON.stringify(['fixture-settings.v1', s[21], s[18], s[19]]),
    'request-premise': premise,
    'prepared-seed': prepared ? SEED.baseText : null,
    'map-seed': mounted ? pointerPayload(s[11], mapSource as Member, grants[0] as G[number]) : SEED.mapText,
  };
  const revisions = s[23].map((e) => {
    const payload = payloads[e[5]];
    if (payload === null || payload === undefined) return fail('refused-shape');
    if (e[5] === 'map-seed' && e[1] !== MAP_PATH) return fail('refused-shape');
    return buildRevision({ libraryId, storageScopeId, documentId: e[4], versionId: e[3], slotId: e[2], role: e[0], path: e[1], payload });
  });
  const entryTuples = s[23].map((e, i) => [e[0], e[1], e[2], e[3], (revisions[i] as { d: D }).d] as const);
  const entries = encodeExact(entryTuples, parseEntryList, 16 * KIB);
  const root = buildRoot(libraryId, genesisRootId, s[23].map((e, i) => [e[1], e[0], e[2], e[3], (revisions[i] as { d: D }).d] as const));
  const requestSha = request.sha256;
  const prep = encodeExact(
    [PREP_TAG, scope, setup.sha256, requestSha, derivePrepId(setup.sha256, requestSha), genesisRootId, entryTuples],
    parseOpeningPrepared, 512 * KIB,
  );
  const attach = encodeExact([ATTACH_TAG, attachmentSetId, storyAttachmentId, grants], parseAttach, 4 * KIB);
  const attachments: F = [attachmentSetId, attach.sha256];
  const refs = revisions.map((r, i) => [(s[23][i] as (typeof s)[23][number])[3], r.revisionId] as F);
  return {
    setupSha: setup.sha256, requestSha, prepared: prep, refs, entries, revisions,
    revisionRows: revisions.map((r, i) => {
      const e = s[23][i] as (typeof s)[23][number];
      return {
        libraryId, documentId: e[4], revisionId: r.revisionId, versionId: e[3], storageScopeId, slotId: e[2], role: e[0], path: e[1],
        tupleCanonical: r.canonical, tupleSha: r.sha256,
      };
    }),
    root, attachments, v: [root.r, attachments],
  };
}

/** Pure complete-tuple comparison of a retained receipt against the re-derivation (canonical bytes AND digest). */
export type RetainedPrep = {
  ownerId: string; setupSha: string; requestSha: string; prepId: string; prepCanonical: string; prepSha: string;
  genesisRootId: string; entriesCanonical: string; entriesSha: string;
};
export function comparePreparation(row: RetainedPrep, ownerId: string, d: Derived): void {
  const p = d.prepared.value;
  const same =
    row.ownerId === ownerId && row.setupSha === d.setupSha && row.requestSha === d.requestSha && row.prepId === p[4] &&
    row.genesisRootId === p[5] && row.prepCanonical === d.prepared.canonical && row.prepSha === d.prepared.sha256 &&
    row.entriesCanonical === d.entries.canonical && row.entriesSha === d.entries.sha256;
  if (!same) fail('corrupt-retained');
  // Digest and exact bytes of the retained bytes themselves, independent of the re-derivation.
  decodeExact({ canonical: row.prepCanonical, sha256: row.prepSha as Sha256 }, parseOpeningPrepared, 512 * KIB);
}

/* ------------------------------------------------------------------------------------------ SQL helpers */

type Ctxless = { ownerId: string; operationId: UUID; setup: Encoded<Setup>; request: Exact };

/** Mounted map pointer needs the immutable catalogue source member; local maps need none. */
async function mapSourceOf(tx: Transaction, ownerId: string, setup: Encoded<Setup>): Promise<Member | null> {
  if (setup.value[22].length !== 1) return null;
  const rows = await db(tx).select().from(fxCatalogue).where(eq(fxCatalogue.ownerId, ownerId));
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) return fail('corrupt-retained');
  const rec = decodeCatalogue({ canonical: row.seedCanonical, sha256: row.seedSha as Sha256 }).value;
  const f = setup.value[11];
  if (rec[1] !== ownerId || rec[2] !== f[0] || row.seedSha !== f[1]) return fail('corrupt-retained');
  return rec[12];
}

function fromBinding(tx: Transaction, ctx: TxContext): Ctxless {
  const ac = activeContextBinding(tx, ctx);
  if (ac === null || ac.action !== 'admit') return fail('refused-shape'); // recovery never prepares or derives new genesis
  const b: Binding = ac.binding;
  const op = b.operation;
  const scope = b.setup.value[1];
  if (b.campaign !== null || op.kind !== 'opening') return fail('refused-shape'); // unassociated opening operation only
  if (b.setup.sha256 !== op.setupSha || b.request.sha256 !== op.requestSha) return fail('corrupt-retained');
  if (scope[0] !== op.ownerId || scope[2] !== op.operationId) return fail('corrupt-retained');
  return { ownerId: op.ownerId, operationId: op.operationId, setup: b.setup, request: b.request };
}

async function readRetained(tx: Transaction, operationId: UUID): Promise<(typeof fxOpening.$inferSelect) | null> {
  const rows = await db(tx).select().from(fxOpening).where(eq(fxOpening.operationId, operationId));
  if (rows.length > 1) return fail('corrupt-retained');
  return rows[0] ?? null;
}

/** Each genesis revision must exist with exact bytes/digests, and nothing else may live in the genesis library. */
async function verifyRevisions(tx: Transaction, d: Derived): Promise<void> {
  const first = d.revisionRows[0];
  if (first === undefined) return fail('corrupt-retained');
  const all = await db(tx).select().from(fxRevision).where(eq(fxRevision.libraryId, first.libraryId));
  if (all.length !== d.revisionRows.length) return fail('corrupt-retained');
  for (const want of d.revisionRows) {
    const got = all.filter((r) => r.documentId === want.documentId && r.revisionId === want.revisionId && r.generation === GENESIS_GENERATION);
    const r = got[0];
    if (got.length !== 1 || r === undefined) return fail('corrupt-retained');
    const ok =
      r.origin === 'genesis' && r.versionId === want.versionId && r.storageScopeId === want.storageScopeId && r.slotId === want.slotId &&
      r.role === want.role && r.path === want.path && r.tupleCanonical === want.tupleCanonical && r.tupleSha === want.tupleSha;
    if (!ok) return fail('corrupt-retained');
  }
}

const REC_FULL = 4 * KIB; // one retained recovery slot: permit + retirement canonical caps
function checkCaps(d: Derived, row: Row): void {
  // fx_opening row incl. both maximum recovery slots must fit 512KiB now, not at a later recovery write.
  const slot = (n: 1 | 2) => [
    { column: `rec${n}PermitCanonical`, maxOctets: REC_FULL }, { column: `rec${n}PermitSha`, maxOctets: 64 },
    { column: `rec${n}Status`, maxOctets: 8 }, { column: `rec${n}RetireCanonical`, maxOctets: REC_FULL },
    { column: `rec${n}RetireSha`, maxOctets: 64 },
  ];
  checkRow('fx_opening', row);
  if (prospectiveRowBytes('fx_opening', row, { fixed: [...slot(1), ...slot(2)], alternatives: [[]] }) > ROW_CAP_BYTES.fx_opening) fail('over-cap');
  for (const r of d.revisionRows) {
    const octets = [r.revisionId, r.versionId, r.role, r.path, r.tupleCanonical, r.tupleSha].reduce((n, x) => n + Buffer.byteLength(x, 'utf8'), 0);
    if (octets > 192 * KIB) fail('over-cap'); // genesis revision row cap
  }
}

const rowOf = (ownerId: string, operationId: UUID, d: Derived) => {
  const p = d.prepared.value;
  return {
    operationId, ownerId, setupSha: d.setupSha, requestSha: d.requestSha, prepId: p[4], prepCanonical: d.prepared.canonical,
    prepSha: d.prepared.sha256, genesisRootId: p[5], entriesCanonical: d.entries.canonical, entriesSha: d.entries.sha256,
  };
};
const capRow = (r: ReturnType<typeof rowOf>): Row => ({
  ownerId: r.ownerId, setupSha: r.setupSha, requestSha: r.requestSha, prepCanonical: r.prepCanonical, prepSha: r.prepSha,
  entriesCanonical: r.entriesCanonical, entriesSha: r.entriesSha,
  rec1PermitCanonical: null, rec1PermitSha: null, rec1Status: null, rec1RetireCanonical: null, rec1RetireSha: null,
  rec2PermitCanonical: null, rec2PermitSha: null, rec2Status: null, rec2RetireCanonical: null, rec2RetireSha: null,
});

const asPrepared = (d: Derived): PreparedOpening => ({ prepared: d.prepared, refs: d.refs });

/* ------------------------------------------------------------------------------------------ prepare port */

/**
 * Driver-supplied OWN managed transaction, run under the owner -> operation locks (taken by the driver; campaign never
 * touched). Absent receipt: write exactly one fx_opening row and the genesis fx_revision rows. Existing receipt:
 * read-only complete-tuple comparison, returning the ORIGINAL ref; any mismatch is corrupt-retained. Never writes a
 * root, campaign, stage or notice, and never allocates an id. Not safe to blindly repeat after an unknown COMMIT:
 * use readOriginalPreparation with a fresh primary observation.
 */
export async function prepareOriginalOpening(tx: Transaction, ctx: TxContext): Promise<PortResult<PreparedOpening>> {
  const o = fromBinding(tx, ctx);
  const d = deriveOpening(o.setup, o.request, await mapSourceOf(tx, o.ownerId, o.setup));
  const existing = await readRetained(tx, o.operationId);
  if (existing !== null) {
    comparePreparation(existing, o.ownerId, d);
    await verifyRevisions(tx, d);
    return { status: 'ok', value: asPrepared(d) }; // original ref, read-only
  }
  // A genesis library that already holds rows without a receipt is foreign/corrupt, never adopted.
  const stray = await db(tx).select().from(fxRevision).where(eq(fxRevision.libraryId, (d.revisionRows[0] as { libraryId: UUID }).libraryId));
  if (stray.length !== 0) return fail('corrupt-retained');
  const row = rowOf(o.ownerId, o.operationId, d);
  checkCaps(d, capRow(row));
  await db(tx).insert(fxRevision).values(d.revisionRows.map((r) => ({ ...r, generation: GENESIS_GENERATION, origin: 'genesis' })));
  await db(tx).insert(fxOpening).values(row); // recovery slots stay null (CUSTODY 4.4)
  return { status: 'ok', value: asPrepared(d) };
}

/* ------------------------------------------------------------------------------------------ observation */

export type OriginalPreparation =
  | { readonly status: 'absent-operation' }
  | { readonly status: 'no-preparation'; readonly operationId: UUID; readonly associated: boolean }
  | { readonly status: 'prepared'; readonly operationId: UUID; readonly associated: boolean; readonly preparation: PreparedOpening };

/**
 * Fresh primary observation after an unknown COMMIT or a restart: exact original operation by owner/key, then its
 * retained receipt verified against the re-derivation from the retained setup. Read-only; never replaces identity.
 * Run it in a new read transaction against the primary; the caller decides whether to repeat prepare.
 */
export async function readOriginalPreparation(tx: Transaction, ownerId: OwnerId, clientKey: string): Promise<OriginalPreparation> {
  const op = await lookupOperationByClientKey(tx, ownerId, clientKey);
  if (op.status !== 'ok') return { status: 'absent-operation' };
  const rec = op.row;
  if (rec.kind !== 'opening') return fail('refused-shape');
  const row = await readRetained(tx, rec.id);
  const associated = rec.campaignId !== null;
  if (row === null) return { status: 'no-preparation', operationId: rec.id, associated };
  const d = deriveOpening(rec.setup, rec.request, await mapSourceOf(tx, ownerId, rec.setup));
  comparePreparation(row, ownerId, d);
  await verifyRevisions(tx, d);
  return { status: 'prepared', operationId: rec.id, associated, preparation: asPrepared(d) };
}

/* ------------------------------------------------------------------------------------------ verify + install root */

/**
 * Final admission callback only. Re-derives from the retained original setup, requires the supplied prepared value,
 * the retained receipt and every genesis revision to equal it byte for byte, then installs the exact original
 * ordinal-0 root (members from the entries) and returns V. An already-installed identical root is accepted (exact
 * replay: no new genesis); any differing root or altered preparation refuses. Never writes a campaign, stage or notice.
 */
export async function verifyOpening(tx: Transaction, ctx: TxContext, prepared: PreparedOpening): Promise<PortResult<V>> {
  const o = fromBinding(tx, ctx);
  const d = deriveOpening(o.setup, o.request, await mapSourceOf(tx, o.ownerId, o.setup));
  const row = await readRetained(tx, o.operationId);
  if (row === null) return { status: 'absent' };
  comparePreparation(row, o.ownerId, d);
  if (prepared.prepared.canonical !== d.prepared.canonical || prepared.prepared.sha256 !== d.prepared.sha256) return { status: 'mismatch' };
  if (prepared.refs.length !== d.refs.length || prepared.refs.some((r, i) => r[0] !== (d.refs[i] as F)[0] || r[1] !== (d.refs[i] as F)[1])) return { status: 'mismatch' };
  await verifyRevisions(tx, d);
  const libraryId = d.root.r[0];
  const roots = await db(tx).select().from(fxRoot).where(eq(fxRoot.libraryId, libraryId));
  if (roots.length > 1) return fail('corrupt-retained');
  const have = roots[0];
  if (have !== undefined) {
    const exact =
      have.ordinal === 0 && have.rootId === d.root.r[1] && have.rootDigest === d.root.r[2] && have.parentRootId === null &&
      have.membersCanonical === d.root.canonical && have.membersSha === d.root.sha256;
    if (!exact) return fail('corrupt-retained');
    return { status: 'ok', value: d.v };
  }
  const ins = await db(tx).insert(fxRoot).values({
    libraryId, ordinal: 0, rootId: d.root.r[1], rootDigest: d.root.r[2], parentOrdinal: null, parentRootId: null,
    membersCanonical: d.root.canonical, membersSha: d.root.sha256,
  }).returning({ id: fxRoot.rootId });
  if (ins.length !== 1) return fail('corrupt-retained');
  // Read-your-write under the same locks: the installed root is the exact original one.
  const back = await db(tx).select().from(fxRoot).where(and(eq(fxRoot.libraryId, libraryId), eq(fxRoot.ordinal, 0)));
  if (back.length !== 1 || back[0]?.membersSha !== d.root.sha256) return fail('corrupt-retained');
  return { status: 'ok', value: d.v };
}

export const openingPorts = { prepareOriginalOpening, verifyOpening } as const;
