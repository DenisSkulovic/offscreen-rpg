/**
 * LIB-E1-12 R12-03 part a: shared REAL seed lifecycle (budget/scope allocation, reference and opening
 * reserve/admit, openMission). Test-only and SOURCE ONLY until a separately authorized native run.
 * Independent of the case executor registries (imports no native-* case file). Every effect goes through
 * the actual fixture modules (admission/lifecycle) and the public service facades; no committed domain
 * row is inserted by SQL here. Offline tests prove ordering, linkage and typed results, never storage.
 * Part b (invoke/consult/publish/continueMission) and the other seeds are intentionally NOT here.
 */
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database, Transaction, TransactionPolicy } from '@offscreen/db';
import type { AccountId, KnowledgeView, MissionScope, UUID } from '@offscreen/library/contracts';
import type { NamespaceConfig } from '@offscreen/library/server';
import {
  createFixtureOwner, createFixturePublisherPermission, mapOperationRow, reserveOpeningIntent, reserveReferenceIntent,
  type FixtureIntentRow, type FixtureOperationRow,
} from './admission.js';
import { runFixtureInvocation } from './composition.js';
import {
  admitFixtureOpening, admitFixtureReference, type FixtureAdmissionReceipt, type FixtureLibraryService,
} from './lifecycle.js';
import { nativeWritePolicy } from './native-policy.js';
import {
  commitmentNamespace, originalOpening, originalOperationReservation, originalReference,
} from '../../dist/server/identity-codec.js';

// ------------------------------------------------------------------ errors, ids, budget

export class JourneySeedError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'JourneySeedError'; this.code = code; }
}

/** Deterministic UUID (fixed seed): sha256(nonce|caseId|label) formatted as a v4-shaped id. */
export function seedUuid(nonce: string, caseId: string, label: string): UUID {
  const h = createHash('sha256').update(`${nonce}|${caseId}|${label}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` as UUID;
}

/** Normal (contract) maxima of the one fixture budget; equals CAPACITY_CONTRACT (pinned by a test). */
export const NORMAL_FIXTURE_BUDGET = {
  maxOpeningIntents: 4, maxOperationKeys: 12, maxReferenceIntents: 4, maxWriteUnits: 1024, maxLogicalBytes: '268435456',
} as const;

/** Initializes the single budget row once at zero. Plain INSERT: a conflict is a failure, not authorization. */
export async function insertFixtureBudget(tx: Transaction, budgetId: UUID): Promise<void> {
  const m = NORMAL_FIXTURE_BUDGET;
  await tx.execute(sql`
    INSERT INTO library_fixture_budget (id, max_opening_intents, max_operation_keys, max_reference_intents,
      max_write_units, max_logical_bytes, opening_count, operation_count, reference_count,
      write_units_charged, logical_bytes_charged)
    VALUES (${budgetId}, ${m.maxOpeningIntents}, ${m.maxOperationKeys}, ${m.maxReferenceIntents},
      ${m.maxWriteUnits}, ${m.maxLogicalBytes}::bigint, 0, 0, 0, 0, 0)
  ` as never);
}

// ------------------------------------------------------------------ canonical reservation builders (moved intact)

type OpeningData = Parameters<typeof originalOpening>[0];
export type ReferenceData = Parameters<typeof originalReference>[0];
type OpeningGrants = Parameters<typeof originalOperationReservation>[0]['base'] extends infer B
  ? B extends { kind: 'opening'; grants: infer G } ? G : never : never;
export type OpeningReserveData = OpeningData & Readonly<{ grants: OpeningGrants }>;
type RootRef = OpeningData['attachments'][number]['root'];
type EntryMetadata = ReferenceData['entries'][number]['metadata'];

/** Canonical commitments + fixture reservation in lock order (allocation gate/owner inside helpers). */
export async function reserveOpeningFromData(tx: Transaction, data: OpeningReserveData) {
  const { grants, ...input } = data;
  const request = originalOpening(input);
  const reservation = originalOperationReservation({
    budgetId: input.budgetId, scope: input.scope, sceneId: input.sceneId, libraryId: input.libraryId,
    namespace: input.namespace, intentId: input.intentId, clientKey: input.clientKey, requestDigest: request.digest,
    base: { kind: 'opening', genesisRootId: input.genesisRootId, attachmentSetId: input.attachmentSetId, storyAttachmentId: input.storyAttachmentId, grants },
  });
  await createFixtureOwner(tx, input.ownerId);
  const intent = await reserveOpeningIntent(tx, {
    ownerId: input.ownerId, clientKey: input.clientKey, intentId: input.intentId,
    requestCanonical: request.canonical, requestDigest: request.digest,
    sourceCapture: JSON.stringify({
      reservation: {
        budgetId: input.budgetId, scope: input.scope, sceneId: input.sceneId, libraryId: input.libraryId,
        namespace: { storageScopeId: input.namespace.scopeId, namespaceDigest: input.namespace.namespaceDigest },
        intentId: input.intentId, clientKey: input.clientKey, requestDigest: request.digest,
        base: { kind: 'opening', genesisRootId: input.genesisRootId, attachmentSetId: input.attachmentSetId, storyAttachmentId: input.storyAttachmentId, grants },
      },
      entries: input.entries, attachments: input.attachments,
    }),
    issuerCapture: '[]', reservedCampaignId: input.scope.campaignId, reservedOperationId: input.scope.operationId,
  });
  return { intent, request, reservation };
}

export async function reserveReferenceFromData(tx: Transaction, data: ReferenceData) {
  const request = originalReference(data);
  await createFixtureOwner(tx, data.authorId);
  const intent = await reserveReferenceIntent(tx, {
    ownerId: data.authorId, clientKey: data.clientKey, intentId: data.intentId,
    requestCanonical: request.canonical, requestDigest: request.digest,
    sourceCapture: JSON.stringify({
      reservation: {
        budgetId: data.budgetId, libraryId: data.libraryId,
        namespace: { storageScopeId: data.namespace.scopeId, namespaceDigest: data.namespace.namespaceDigest },
        purpose: data.purpose, predecessor: data.parent, rootId: data.rootId, releaseId: data.releaseId,
        label: data.label, permission: data.permission,
      },
      entries: data.entries,
    }),
    issuerCapture: '[]', reservedReferenceReleaseId: data.releaseId,
  });
  return { intent, request };
}

// ------------------------------------------------------------------ env, scopes

type SqlRow = Record<string, unknown>;
export type SeedSql = Readonly<{
  query: (text: string, values?: readonly unknown[]) => Promise<{ rows: SqlRow[] }>;
  close: () => Promise<void>;
}>;
export type SeedComposed = Readonly<{ service: FixtureLibraryService; database: Pick<Database, 'transaction'> }>;
export type SeedOps = Readonly<{
  createOwner: typeof createFixtureOwner;
  createPermission: typeof createFixturePublisherPermission;
  reserveReference: typeof reserveReferenceFromData;
  reserveOpening: typeof reserveOpeningFromData;
  admitReference: typeof admitFixtureReference;
  admitOpening: typeof admitFixtureOpening;
}>;
const REAL_OPS: SeedOps = {
  createOwner: createFixtureOwner, createPermission: createFixturePublisherPermission,
  reserveReference: reserveReferenceFromData, reserveOpening: reserveOpeningFromData,
  admitReference: admitFixtureReference, admitOpening: admitFixtureOpening,
};

export type SeedEnv = Readonly<{
  nonce: string;
  /** Selection (fresh DB) id; defaults to the first caseId seen. One budget per selection. */
  selectionId?: string;
  ownerId: AccountId;
  /** Owned manifest scopes only; a scope is never invented or shared across unrelated collections. */
  namespaces: readonly NamespaceConfig[];
  compose: (scenarioId: string) => SeedComposed;
  openSql: (label: string) => Promise<SeedSql>;
  /** Test seam; defaults to the actual fixture modules. */
  ops?: Partial<SeedOps>;
}>;

export type OwnedScope = Readonly<{ scopeId: UUID; namespaceDigest: string }>;

/** One configured scope per NEW collection; the same scope again only for the same collection's successor. */
export class ScopeAllocator {
  private readonly byCollection = new Map<string, number>();
  private readonly used = new Set<number>();
  constructor(private readonly namespaces: readonly NamespaceConfig[]) {
    if (new Set(namespaces.map((n) => n.scopeId)).size !== namespaces.length) throw new JourneySeedError('scope-pool-duplicate');
  }
  private describe(index: number): OwnedScope {
    const cfg = this.namespaces[index] as NamespaceConfig;
    const digest = commitmentNamespace({ deploymentId: cfg.deploymentId, endpoint: cfg.endpoint, region: cfg.region, bucket: cfg.bucket }).digest;
    return { scopeId: cfg.scopeId, namespaceDigest: digest };
  }
  has(collection: string): boolean { return this.byCollection.has(collection); }
  remaining(): number { return this.namespaces.length - this.used.size; }
  /** Pure pre-effect check: how many more NEW collections can be given a scope. */
  assertAvailable(newCollections: number): void {
    if (this.remaining() < newCollections) throw new JourneySeedError('scope-pool-exhausted');
  }
  /** New collection => next unused owned scope; existing collection (its successor) => same scope. */
  scopeFor(collection: string): OwnedScope {
    const known = this.byCollection.get(collection);
    if (known !== undefined) return this.describe(known);
    const next = this.namespaces.findIndex((_, i) => !this.used.has(i));
    if (next < 0) throw new JourneySeedError('scope-pool-exhausted');
    this.used.add(next);
    this.byCollection.set(collection, next);
    return this.describe(next);
  }
  /** Resume: bind a collection to the scope recorded in its retained capture (must be owned and unclaimed). */
  adopt(collection: string, storageScopeId: string): OwnedScope {
    const known = this.byCollection.get(collection);
    const idx = this.namespaces.findIndex((n) => n.scopeId === storageScopeId);
    if (idx < 0) throw new JourneySeedError('retained-scope-not-owned');
    if (known !== undefined) {
      if (known !== idx) throw new JourneySeedError('retained-scope-mismatch');
      return this.describe(idx);
    }
    if (this.used.has(idx)) throw new JourneySeedError('retained-scope-claimed');
    this.used.add(idx);
    this.byCollection.set(collection, idx);
    return this.describe(idx);
  }
}

// ------------------------------------------------------------------ typed data

export type SeedKey = Readonly<{ originalId: UUID; expectedRequestDigest: string }>;
export type ReferenceSeedOptions = Readonly<{
  /** Collection label (scope owner); a successor release of the same collection reuses its scope. */
  collection?: string;
  release?: string;
  entries?: readonly Readonly<{ path: string; title: string; body: string }>[];
}>;
export type ReservedReference = Readonly<{
  caseId: string;
  ownerId: AccountId;
  intentId: UUID;
  key: SeedKey;
  data: ReferenceData;
  intent: FixtureIntentRow;
  scope: OwnedScope;
  collection: string;
  composed: SeedComposed;
  /** True when the intent already existed with this exact canonical capture (retry/resume). */
  retained: boolean;
}>;
export type AdmittedMember = Readonly<{
  path: string; slotId: UUID; versionId: UUID; documentId: UUID; scopeId: UUID; revisionId: string; generation: string; ordinal: number;
}>;
export type AdmittedReference = Readonly<{
  reserved: ReservedReference;
  intentId: UUID;
  libraryId: UUID;
  releaseId: UUID;
  releaseEpoch: number;
  label: string;
  eligibility: string;
  ordinal: number;
  rootId: UUID;
  digest: string;
  format: string;
  root: RootRef;
  members: readonly AdmittedMember[];
  key: SeedKey;
}>;
export type OpeningSeedOptions = Readonly<{ collection?: string }>;
export type ReservedOpening = Readonly<{
  caseId: string;
  ownerId: AccountId;
  intentId: UUID;
  key: SeedKey;
  data: OpeningReserveData;
  intent: FixtureIntentRow;
  scope: OwnedScope;
  missionScope: MissionScope;
  sceneId: UUID;
  budgetId: UUID;
  storyLibraryId: UUID;
  world: AdmittedReference;
  composed: SeedComposed;
  retained: boolean;
}>;
export type AdmittedOpening = Readonly<{
  reserved: ReservedOpening;
  receipt: FixtureAdmissionReceipt;
  operation: FixtureOperationRow;
  stage: Readonly<{ id: UUID; operationId: UUID; missionId: UUID; fence: number; state: string }>;
  intentState: string;
  budget: Readonly<{ id: UUID; operationCount: number; openingCount: number; referenceCount: number; writeUnitsCharged: number }>;
}>;
type StageSnapshotOf = Awaited<ReturnType<ReturnType<FixtureLibraryService['mission']>['inspectStage']>>;
export type OpenedMission = Readonly<{
  admitted: AdmittedOpening;
  scope: MissionScope;
  view: KnowledgeView;
  stage: StageSnapshotOf;
}>;
export type BudgetState = Readonly<{ id: UUID; initializedNow: boolean; counters: Readonly<Record<string, number>> }>;

// ------------------------------------------------------------------ lifecycle

const META = (role: 'world-reference' | 'premise' | 'creative-guidance', title: string): EntryMetadata =>
  ({ role, authority: 'source', visibility: 'storyteller-private', title, provenance: [] }) as unknown as EntryMetadata;
const SEED_POLICY = nativeWritePolicy('library.fixture-seed');
const ADMIT_POLICY = nativeWritePolicy('library.fixture-admit');
const GRANT_EPOCH = 1;
const PERMISSION_EPOCH = 1;
const DEFAULT_WORLD_ENTRIES = [
  { path: 'world/README.md', title: 'World', body: 'world one' },
  { path: 'world/places.md', title: 'Places', body: 'places one' },
] as const;

export type SeedLifecycle = ReturnType<typeof createSeedLifecycle>;

export function createSeedLifecycle(env: SeedEnv) {
  const ops: SeedOps = { ...REAL_OPS, ...(env.ops ?? {}) };
  const allocator = new ScopeAllocator(env.namespaces);
  let selection = env.selectionId;
  const selectionOf = (caseId: string): string => (selection ??= caseId);
  const budgetIdOf = (caseId: string): UUID => seedUuid(env.nonce, selectionOf(caseId), 'budget');
  let txDepth = 0;
  let budgetReady: BudgetState | null = null;

  /** The ONLY caller-transaction boundary: one managed transaction, full native write policy. */
  const managed = async <T>(c: SeedComposed, policy: TransactionPolicy, run: (tx: Transaction) => Promise<T>): Promise<T> => {
    if (txDepth !== 0) throw new JourneySeedError('nested-caller-transaction');
    txDepth += 1;
    try { return await c.database.transaction(policy, run); } finally { txDepth -= 1; }
  };
  /** Origin-capable service calls (prepare*) run strictly outside any caller transaction. */
  const origin = async <T>(scenarioId: string, run: () => Promise<T>): Promise<T> => {
    if (txDepth !== 0) throw new JourneySeedError('origin-inside-caller-transaction');
    return runFixtureInvocation(scenarioId, run);
  };
  const withSession = async <T>(label: string, run: (s: SeedSql) => Promise<T>): Promise<T> => {
    const s = await env.openSql(label);
    try { return await run(s); } finally { await s.close(); }
  };
  const one = (rows: readonly SqlRow[], code: string): SqlRow => {
    const r = rows[0];
    if (rows.length !== 1 || r === undefined) throw new JourneySeedError(code);
    return r;
  };

  async function readBudget(s: SeedSql): Promise<readonly SqlRow[]> {
    return (await s.query(
      `SELECT id, max_opening_intents, max_operation_keys, max_reference_intents, max_write_units, max_logical_bytes,
              opening_count, operation_count, reference_count, write_units_charged, logical_bytes_charged
         FROM library_fixture_budget`, [])).rows;
  }
  function verifyBudget(rows: readonly SqlRow[], budgetId: UUID, initializedNow: boolean): BudgetState {
    const r = one(rows, 'budget-row-count');
    const m = NORMAL_FIXTURE_BUDGET;
    if (String(r.id) !== budgetId) throw new JourneySeedError('budget-foreign');
    if (Number(r.max_opening_intents) !== m.maxOpeningIntents || Number(r.max_operation_keys) !== m.maxOperationKeys
      || Number(r.max_reference_intents) !== m.maxReferenceIntents || Number(r.max_write_units) !== m.maxWriteUnits
      || String(r.max_logical_bytes) !== m.maxLogicalBytes) throw new JourneySeedError('budget-maxima-mismatch');
    const counters = {
      opening: Number(r.opening_count), operation: Number(r.operation_count), reference: Number(r.reference_count),
      units: Number(r.write_units_charged), bytes: Number(r.logical_bytes_charged),
    };
    if (initializedNow && Object.values(counters).some((n) => n !== 0)) throw new JourneySeedError('budget-not-zero');
    return { id: budgetId, initializedNow, counters };
  }

  /** One budget per fresh DB: read; insert once at zero when absent; exact readback before use. */
  async function ensureBudget(caseId: string): Promise<BudgetState> {
    if (budgetReady !== null) return budgetReady;
    const budgetId = budgetIdOf(caseId);
    let inserted = false;
    const before = await withSession(`${selectionOf(caseId)}-budget-read`, readBudget);
    if (before.length === 0) {
      const c = env.compose(`${selectionOf(caseId)}-budget`);
      await managed(c, SEED_POLICY, (tx) => insertFixtureBudget(tx, budgetId));
      inserted = true;
    }
    const after = await withSession(`${selectionOf(caseId)}-budget-readback`, readBudget);
    budgetReady = verifyBudget(after, budgetId, inserted);
    return budgetReady;
  }

  async function readRetainedIntent(intentId: UUID): Promise<Readonly<{ kind: string; state: string; requestDigest: string; originalRequest: string; capture: SqlRow }> | null> {
    const rows = (await withSession(`retained-${intentId.slice(0, 8)}`, (s) => s.query(
      `SELECT kind, state, request_digest, original_request, source_capture FROM fixture_intent WHERE id = $1`, [intentId]))).rows;
    if (rows.length === 0) return null;
    const r = one(rows, 'retained-intent-count');
    return {
      kind: String(r.kind), state: String(r.state), requestDigest: String(r.request_digest),
      originalRequest: String(r.original_request), capture: JSON.parse(String(r.source_capture)) as SqlRow,
    };
  }
  const captureScopeId = (capture: SqlRow): string => {
    const reservation = capture.reservation as { namespace?: { storageScopeId?: unknown } } | undefined;
    const id = reservation?.namespace?.storageScopeId;
    if (typeof id !== 'string') throw new JourneySeedError('retained-capture-corrupt');
    return id;
  };

  // ---------------------------------------------------------------- reference
  async function reserveReference(caseId: string, options: ReferenceSeedOptions = {}): Promise<ReservedReference> {
    const collection = options.collection ?? 'world';
    const release = options.release ?? 'W1';
    const entriesIn = options.entries ?? DEFAULT_WORLD_ENTRIES;
    const ownerId = env.ownerId;
    const L = (l: string): UUID => seedUuid(env.nonce, caseId, `ref:${collection}:${l}`);
    const R = (l: string): UUID => seedUuid(env.nonce, caseId, `ref:${collection}:${release}:${l}`);
    const intentId = R('intent');
    // Scope decision (read-only retained capture first), BEFORE any effect.
    const retainedIntent = await readRetainedIntent(intentId);
    let scope: OwnedScope;
    if (retainedIntent !== null) {
      if (retainedIntent.kind !== 'reference') throw new JourneySeedError('retained-intent-kind');
      scope = allocator.adopt(collection, captureScopeId(retainedIntent.capture));
    } else {
      allocator.assertAvailable(allocator.has(collection) ? 0 : 1);
      scope = allocator.scopeFor(collection);
    }
    const budget = await ensureBudget(caseId);
    const permission = { permissionId: L('author-permission'), epoch: PERMISSION_EPOCH, ownerId, libraryId: L('library'), purpose: 'world' as const };
    const data: ReferenceData = {
      intentId, authorId: ownerId, clientKey: `ref-${intentId.slice(0, 8)}` as ReferenceData['clientKey'], budgetId: budget.id,
      libraryId: L('library'), namespace: scope as ReferenceData['namespace'], purpose: 'world', parent: null, rootId: R('root'),
      releaseId: R('release'), label: release, permission,
      entries: entriesIn.map((e, i) => ({
        slotId: R(`slot${i + 1}`), versionId: R(`version${i + 1}`), documentId: R(`doc${i + 1}`), path: e.path,
        metadata: META('world-reference', e.title), body: e.body, base: null,
      })),
    };
    const composed = env.compose(`${caseId}-${collection}-reserve`);
    // Fixture allocation lock order: owner and publisher permission PRECEDE the reference intent.
    const out = await managed(composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, ownerId);
      await ops.createPermission(tx, {
        permissionId: permission.permissionId, ownerId, permissionKind: 'author', purpose: 'world', collectionId: data.libraryId,
      });
      return ops.reserveReference(tx, data);
    });
    const expected = originalReference(data);
    if (out.request.digest !== expected.digest || out.request.canonical !== expected.canonical || out.intent.requestDigest !== expected.digest) {
      throw new JourneySeedError('reference-commitment-mismatch');
    }
    if (retainedIntent !== null && (retainedIntent.requestDigest !== expected.digest || retainedIntent.originalRequest !== expected.canonical)) {
      throw new JourneySeedError('retained-capture-mismatch');
    }
    return {
      caseId, ownerId, intentId, key: { originalId: intentId, expectedRequestDigest: expected.digest }, data, intent: out.intent,
      scope, collection, composed, retained: retainedIntent !== null,
    };
  }

  async function readAdmittedReference(s: SeedSql, r: ReservedReference): Promise<AdmittedReference> {
    const d = r.data;
    const rel = one((await s.query(
      `SELECT r.id AS release_id, r.library_id, r.ordinal, r.root_id, r.label, r.eligibility, r.epoch,
              ro.id AS ro_id, ro.digest, ro.format, ro.member_count
         FROM library_release r JOIN library_root ro
           ON ro.library_id = r.library_id AND ro.ordinal = r.ordinal AND ro.id = r.root_id
        WHERE r.id = $1`, [d.releaseId])).rows, 'admitted-release-not-found');
    if (String(rel.library_id) !== d.libraryId || String(rel.root_id) !== d.rootId || String(rel.label) !== d.label) {
      throw new JourneySeedError('admitted-release-identity-mismatch');
    }
    const digest = String(rel.digest);
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new JourneySeedError('admitted-root-digest-invalid');
    const ordinal = Number(rel.ordinal);
    if (ordinal !== 0 || Number(rel.member_count) !== d.entries.length) throw new JourneySeedError('admitted-root-shape-mismatch');
    const rows = (await s.query(
      `SELECT s.id AS slot_id, s.path, s.document_id, s.scope_id, v.id AS version_id, v.revision_id, v.generation, v.ordinal
         FROM library_member_slot s JOIN library_member_version v ON v.library_id = s.library_id AND v.slot_id = s.id
        WHERE s.library_id = $1 AND v.ordinal = $2 ORDER BY s.path`, [d.libraryId, ordinal])).rows;
    if (rows.length !== d.entries.length) throw new JourneySeedError('admitted-member-count-mismatch');
    const members: AdmittedMember[] = d.entries.map((e) => {
      const hits = rows.filter((x) => String(x.path) === e.path);
      const x = one(hits, 'admitted-member-not-unique');
      if (String(x.slot_id) !== e.slotId || String(x.version_id) !== e.versionId || String(x.document_id) !== e.documentId) {
        throw new JourneySeedError('admitted-member-identity-mismatch');
      }
      const generation = BigInt(String(x.generation));
      if (generation < 1n) throw new JourneySeedError('admitted-member-generation-invalid');
      if (!/^[0-9a-f]{64}$/.test(String(x.revision_id))) throw new JourneySeedError('admitted-member-revision-invalid');
      return {
        path: e.path, slotId: e.slotId, versionId: e.versionId, documentId: e.documentId, scopeId: String(x.scope_id) as UUID,
        revisionId: String(x.revision_id), generation: generation.toString(), ordinal: Number(x.ordinal),
      };
    });
    const intentRow = one((await s.query(`SELECT state FROM fixture_intent WHERE id = $1`, [r.intentId])).rows, 'admitted-intent-not-found');
    if (String(intentRow.state) !== 'admitted') throw new JourneySeedError('admitted-intent-state');
    return {
      reserved: r, intentId: r.intentId, libraryId: d.libraryId, releaseId: d.releaseId, releaseEpoch: Number(rel.epoch),
      label: String(rel.label), eligibility: String(rel.eligibility), ordinal, rootId: d.rootId, digest, format: String(rel.format),
      root: { libraryId: d.libraryId, rootId: d.rootId, digest, format: String(rel.format) } as RootRef, members, key: r.key,
    };
  }

  /** prepareReference OUTSIDE any caller transaction; admitFixtureReference INSIDE one managed transaction. */
  async function admitReference(r: ReservedReference): Promise<AdmittedReference> {
    const prepared = await origin(`${r.caseId}-${r.collection}-prepare`, () => r.composed.service.reference.prepareReference(r.intentId));
    await managed(r.composed, ADMIT_POLICY, (tx) =>
      ops.admitReference(tx, r.composed.service, { ownerId: r.ownerId, intentId: r.intentId, prepared: prepared as never }));
    return withSession(`${r.caseId}-${r.collection}-admitted`, (s) => readAdmittedReference(s, r));
  }

  // ---------------------------------------------------------------- opening
  async function reserveOpening(world: AdmittedReference, options: OpeningSeedOptions = {}): Promise<ReservedOpening> {
    const collection = options.collection ?? 'story';
    const caseId = world.reserved.caseId;
    const ownerId = env.ownerId;
    const S = (l: string): UUID => seedUuid(env.nonce, caseId, `story:${collection}:${l}`);
    const intentId = S('intent');
    const retainedIntent = await readRetainedIntent(intentId);
    let scope: OwnedScope;
    if (retainedIntent !== null) {
      if (retainedIntent.kind !== 'opening') throw new JourneySeedError('retained-intent-kind');
      scope = allocator.adopt(collection, captureScopeId(retainedIntent.capture));
    } else {
      allocator.assertAvailable(allocator.has(collection) ? 0 : 1);
      scope = allocator.scopeFor(collection);
    }
    if (scope.scopeId === world.reserved.scope.scopeId) throw new JourneySeedError('story-scope-not-distinct');
    const budget = await ensureBudget(caseId);
    const attachmentId = S('attachment');
    const storyLibraryId = S('library');
    const attachPermissionId = S('attach-permission');
    const grantId = S('grant');
    const issuer = {
      permissionId: attachPermissionId, epoch: PERMISSION_EPOCH, ownerId, libraryId: world.libraryId,
      purpose: 'world' as const, releaseId: world.releaseId,
    };
    const missionScope = { ownerId, campaignId: S('campaign'), operationId: S('operation'), missionId: S('mission') } as MissionScope;
    const data: OpeningReserveData = {
      intentId, ownerId, clientKey: `open-${intentId.slice(0, 8)}` as OpeningData['clientKey'], budgetId: budget.id,
      scope: missionScope, sceneId: S('scene'), libraryId: storyLibraryId, namespace: scope as OpeningData['namespace'],
      genesisRootId: S('genesis-root'), attachmentSetId: S('attachment-set'), storyAttachmentId: S('story-attachment'),
      entries: [
        { slotId: S('slot1'), versionId: S('version1'), documentId: S('doc1'), path: 'STORY_PROMPT.md', metadata: META('premise', 'Prompt'), body: 'story prompt' },
        { slotId: S('slot2'), versionId: S('version2'), documentId: S('doc2'), path: 'STORYTELLER_PROFILE.md', metadata: META('creative-guidance', 'Profile'), body: 'story profile' },
      ],
      attachments: [{
        attachmentId, alias: 'world', purpose: 'world', releaseId: world.releaseId, root: world.root, label: world.label,
        releaseEpoch: world.releaseEpoch, grantId, issuer,
      }],
      grants: [[attachmentId, world.releaseId, world.releaseEpoch, grantId, GRANT_EPOCH]] as unknown as OpeningGrants,
    };
    const composed = env.compose(`${caseId}-${collection}-reserve`);
    const out = await managed(composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, ownerId);
      await ops.createPermission(tx, {
        permissionId: attachPermissionId, ownerId, permissionKind: 'attach', purpose: 'world', collectionId: world.libraryId,
        releaseId: world.releaseId, reservedCollectionId: storyLibraryId, epoch: PERMISSION_EPOCH,
      });
      return ops.reserveOpening(tx, data);
    });
    const { grants, ...input } = data;
    const expected = originalOpening(input);
    const expectedReservation = originalOperationReservation({
      budgetId: data.budgetId, scope: data.scope, sceneId: data.sceneId, libraryId: data.libraryId, namespace: data.namespace,
      intentId, clientKey: data.clientKey, requestDigest: expected.digest,
      base: { kind: 'opening', genesisRootId: data.genesisRootId, attachmentSetId: data.attachmentSetId, storyAttachmentId: data.storyAttachmentId, grants },
    });
    if (out.request.digest !== expected.digest || out.request.canonical !== expected.canonical || out.intent.requestDigest !== expected.digest
      || out.reservation.canonical !== expectedReservation.canonical) throw new JourneySeedError('opening-commitment-mismatch');
    if (retainedIntent !== null && (retainedIntent.requestDigest !== expected.digest || retainedIntent.originalRequest !== expected.canonical)) {
      throw new JourneySeedError('retained-capture-mismatch');
    }
    return {
      caseId, ownerId, intentId, key: { originalId: intentId, expectedRequestDigest: expected.digest }, data, intent: out.intent,
      scope, missionScope, sceneId: data.sceneId, budgetId: budget.id, storyLibraryId, world, composed, retained: retainedIntent !== null,
    };
  }

  /** prepareOpening OUTSIDE any caller transaction; admitFixtureOpening INSIDE one managed transaction. */
  async function admitOpening(o: ReservedOpening): Promise<AdmittedOpening> {
    const prepared = await origin(`${o.caseId}-open-prepare`, () => o.composed.service.publication.prepareOpening(o.intentId));
    const receipt = await managed(o.composed, ADMIT_POLICY, (tx) =>
      ops.admitOpening(tx, o.composed.service, { ownerId: o.ownerId, intentId: o.intentId, prepared: prepared as never }));
    return withSession(`${o.caseId}-open-admitted`, async (s) => {
      const op = mapOperationRow(one((await s.query(
        `SELECT id, campaign_id, owner_id, scene_id, reserved_mission_id, base_view, base_view_digest, grant_vector,
                grant_vector_digest, budget_id, phase, result_binding_digest, intent_id
           FROM fixture_operation WHERE id = $1`, [o.missionScope.operationId])).rows, 'admitted-operation-not-found'));
      const m = o.missionScope;
      if (op.campaignId !== m.campaignId || op.ownerId !== m.ownerId || op.reservedMissionId !== m.missionId || op.sceneId !== o.sceneId
        || op.budgetId !== o.budgetId || op.intentId !== o.intentId) throw new JourneySeedError('admitted-operation-identity-mismatch');
      if (op.grantVector !== JSON.stringify(o.data.grants)) throw new JourneySeedError('admitted-grants-mismatch');
      if (op.phase !== 'running') throw new JourneySeedError('admitted-operation-phase');
      if (receipt.operation.id !== op.id || receipt.operation.baseViewDigest !== op.baseViewDigest) throw new JourneySeedError('admitted-receipt-mismatch');
      const st = one((await s.query(
        `SELECT id, operation_id, mission_id, fence, state FROM library_stage WHERE operation_id = $1`, [m.operationId])).rows, 'admitted-stage-not-found');
      const stage = { id: String(st.id) as UUID, operationId: String(st.operation_id) as UUID, missionId: String(st.mission_id) as UUID, fence: Number(st.fence), state: String(st.state) };
      if (stage.missionId !== m.missionId || stage.id !== receipt.stage.id || stage.fence !== receipt.stage.fence) throw new JourneySeedError('admitted-stage-mismatch');
      const intent = one((await s.query(`SELECT state FROM fixture_intent WHERE id = $1`, [o.intentId])).rows, 'admitted-intent-not-found');
      if (String(intent.state) !== 'admitted') throw new JourneySeedError('admitted-intent-state');
      const b = verifyBudget(await readBudget(s), o.budgetId, false);
      return {
        reserved: o, receipt, operation: op, stage, intentState: String(intent.state),
        budget: { id: b.id, operationCount: b.counters.operation as number, openingCount: b.counters.opening as number, referenceCount: b.counters.reference as number, writeUnitsCharged: b.counters.units as number },
      };
    });
  }

  /** Admit the opening, then verify the actual stage through the public mission facade (fence 0, open). */
  async function openMission(o: ReservedOpening): Promise<OpenedMission> {
    const admitted = await admitOpening(o);
    const view = admitted.operation.baseView;
    const snapshot = await o.composed.service.mission({ scope: o.missionScope, view }).inspectStage();
    if (snapshot.stageId !== admitted.stage.id) throw new JourneySeedError('inspect-stage-id-mismatch');
    if (snapshot.fence !== 0 || admitted.stage.fence !== 0) throw new JourneySeedError('inspect-stage-fence-not-zero');
    if (snapshot.state !== 'open' || snapshot.pending) throw new JourneySeedError('inspect-stage-not-open');
    return { admitted, scope: o.missionScope, view, stage: snapshot };
  }

  return { reserveReference, admitReference, reserveOpening, admitOpening, openMission, ensureBudget, budgetIdOf, allocator };
}
