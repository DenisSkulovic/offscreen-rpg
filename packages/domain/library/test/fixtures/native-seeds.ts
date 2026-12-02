/**
 * LIB-E1-12 R12-03 part a: shared REAL seed lifecycle (budget/scope allocation, reference and opening
 * reserve/admit, openMission). Test-only and SOURCE ONLY until a separately authorized native run.
 * Independent of the case executor registries (imports no native-* case file). Every effect goes through
 * the actual fixture modules (admission/lifecycle) and the public service facades; no committed domain
 * row is inserted by SQL here. Offline tests prove ordering, linkage and typed results, never storage.
 * Part b adds invoke / consult / prepareScene / publishPrepared / publish / continueMission on the same
 * lifecycle. The non-lifecycle seeds (history, mixed successor, substitution, mutation/adoption/capacity)
 * stay explicit seed-unimplemented HOLD in native-journey.ts. Offline tests with recording adapters prove
 * ordering/linkage only; they are NOT storage or database proof.
 */
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database, Transaction, TransactionPolicy } from '@offscreen/db';
import type {
  AccountId, ArtifactRef, BodyRef, ConsultationRecord, EvidenceRef, GrantTuple, KnowledgeView, MissionScope, Mutation,
  MutationReceipt, MutationRequest, PreparedRef, ReadResult, ResultRef, Sha256, SourceHandle, StageSealRef, UUID,
} from '@offscreen/library/contracts';
import {
  parseBodyRef, parseEvidenceRef, parseGrantTuple, parseInvocationId, parseMutationRequest, parseResultRef,
} from '@offscreen/library/contracts';
import type { AuthorityPort, InvocationBinding, NamespaceConfig, ValidatedBodyBinding, ValidatedResultBinding } from '@offscreen/library/server';
import { LibraryError } from '@offscreen/library/server';
import {
  FIXTURE_ALLOCATION_CHARGES, createFixtureOwner, createFixturePublisherPermission, disableFixtureOwner, lockFixtureAllocationGate, mapOperationRow, reserveContinuationIntent, reserveOpeningIntent,
  reserveReferenceIntent, type FixtureIntentRow, type FixtureOperationRow,
} from './admission.js';
import { FIXTURE_SINGLETON_USED_BYTES } from './schema.js';
import { canonicalKnowledgeViewText, fixtureSha256Hex } from './canonical.js';
import { runFixtureInvocation } from './composition.js';
import {
  admitFixtureContinuation, admitFixtureOpening, admitFixtureReference, type FixtureAdmissionReceipt, type FixtureLibraryService,
} from './lifecycle.js';
import {
  commitmentFixtureBody, commitmentFixtureResult, issueFixtureInvocation, recordFixtureConsultation, storeFixtureBody,
  storeFixtureResult,
} from './mission.js';
import { publishFixtureCaller } from './publication.js';
import { terminateFixtureOperation } from './lifecycle.js';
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

/**
 * Per-case reduced D02 unit maximum, applied ONLY when the single budget row is first created for a fresh case DB
 * (never an UPDATE of a retained cap). 32 = exactly one reference charge; 97 = reference 32 + opening 32 + operation 33.
 * a6-losing-key-retained uses 32 so the second reference reservation loses at D02 (not at the fixture allocation).
 */
export const CASE_BUDGET_MAX_WRITE_UNITS: Readonly<Record<string, number>> = {
  'a6-budget-race-last-unit': 32,
  'a6-zero-unallocated-settlement': 97,
  'a6-losing-key-retained': 32,
};
export function caseBudgetMaxWriteUnits(caseId: string): number {
  return Object.prototype.hasOwnProperty.call(CASE_BUDGET_MAX_WRITE_UNITS, caseId)
    ? (CASE_BUDGET_MAX_WRITE_UNITS[caseId] as number) : NORMAL_FIXTURE_BUDGET.maxWriteUnits;
}

/** Fixture-allocation bytes preseeded before the byte race: singleton + two actors (owner + author permission each). */
export const BYTE_RACE_CASE_ID = 'a6-global-race-last-bytes';
export const BYTE_RACE_ACTORS = 2;
export function byteRacePreseedUsedBytes(): bigint {
  const c = FIXTURE_ALLOCATION_CHARGES;
  return FIXTURE_SINGLETON_USED_BYTES + BigInt(BYTE_RACE_ACTORS) * BigInt(c.owner.bytes + c.permission.bytes);
}
/**
 * Fresh-schema `maxBytes` for the byte race: preseed used bytes plus EXACTLY ONE reference intent charge, computed from the
 * actual FIXTURE_ALLOCATION_CHARGES constants. undefined for every other case (normal FIXTURE_MAX_BYTES).
 */
export function caseFixtureMaxBytes(caseId: string): bigint | undefined {
  return caseId === BYTE_RACE_CASE_ID ? byteRacePreseedUsedBytes() + BigInt(FIXTURE_ALLOCATION_CHARGES.reference.bytes) : undefined;
}

/** Initializes the single budget row once at zero. Plain INSERT: a conflict is a failure, not authorization. */
export async function insertFixtureBudget(tx: Transaction, budgetId: UUID, maxWriteUnits: number = NORMAL_FIXTURE_BUDGET.maxWriteUnits): Promise<void> {
  const m = { ...NORMAL_FIXTURE_BUDGET, maxWriteUnits };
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
export type SeedComposed = Readonly<{
  service: FixtureLibraryService;
  database: Pick<Database, 'transaction'>;
  /** The composed (trusted-actor) authority; publishFixtureCaller needs this exact instance. */
  authority: AuthorityPort;
}>;
export type SeedOps = Readonly<{
  createOwner: typeof createFixtureOwner;
  createPermission: typeof createFixturePublisherPermission;
  reserveReference: typeof reserveReferenceFromData;
  reserveOpening: typeof reserveOpeningFromData;
  admitReference: typeof admitFixtureReference;
  admitOpening: typeof admitFixtureOpening;
  issueInvocation: typeof issueFixtureInvocation;
  recordConsultation: typeof recordFixtureConsultation;
  storeBody: typeof storeFixtureBody;
  storeResult: typeof storeFixtureResult;
  publishCaller: typeof publishFixtureCaller;
  reserveContinuation: typeof reserveContinuationIntent;
  admitContinuation: typeof admitFixtureContinuation;
  /** Fixture lock order only: the allocation gate is taken first in the revoke caller tx (no state change). */
  lockGate: (tx: Transaction) => Promise<unknown>;
}>;
const REAL_OPS: SeedOps = {
  createOwner: createFixtureOwner, createPermission: createFixturePublisherPermission,
  reserveReference: reserveReferenceFromData, reserveOpening: reserveOpeningFromData,
  admitReference: admitFixtureReference, admitOpening: admitFixtureOpening,
  issueInvocation: issueFixtureInvocation, recordConsultation: recordFixtureConsultation,
  storeBody: storeFixtureBody, storeResult: storeFixtureResult, publishCaller: publishFixtureCaller,
  reserveContinuation: reserveContinuationIntent, admitContinuation: admitFixtureContinuation,
  lockGate: (tx) => lockFixtureAllocationGate(tx),
};

export type SeedEnv = Readonly<{
  nonce: string;
  /** Selection (fresh DB) id; defaults to the first caseId seen. One budget per selection. */
  selectionId?: string;
  ownerId: AccountId;
  /** Owned manifest scopes only; a scope is never invented or shared across unrelated collections. */
  namespaces: readonly NamespaceConfig[];
  /** `actor` overrides the trusted composition actor (race actors); never an operation argument. */
  compose: (scenarioId: string, actor?: AccountId) => SeedComposed;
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
export type ReferenceSuccessor = Readonly<{
  /** The exact admitted predecessor (its root is the successor's parent); same collection and scope. */
  predecessor: AdmittedReference;
  /** Existing slots revised from their exact retained version/revision (actual SQL values of the predecessor delta). */
  revise: readonly Readonly<{ member: AdmittedMember; title: string; body: string }>[];
  /** Fresh null-base members. */
  add: readonly Readonly<{ path: string; title: string; body: string }>[];
}>;
export type ReferenceSeedOptions = Readonly<{
  /** Collection label (scope owner); a successor release of the same collection reuses its scope. */
  collection?: string;
  release?: string;
  /** Genesis entries; `documentId` pins an exact document identity (namespace-swap seeds only). */
  entries?: readonly Readonly<{ path: string; title: string; body: string; documentId?: UUID }>[];
  successor?: ReferenceSuccessor;
  /** Race/actor seeds: the genuine author owner of this reservation (own permission); defaults to the lifecycle owner. */
  ownerId?: AccountId;
  /** Legal opaque client key override (quote/backslash are legal; NUL is not). Default `ref-<id8>`. */
  clientKey?: string;
  /** Reference purpose; default 'world'. 'rules' authors a rule release (role rule-reference, rules author permission). */
  purpose?: 'world' | 'rules';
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
  /** Exact admitted predecessor (successor releases only). */
  predecessor?: AdmittedReference;
}>;
export type AdmittedMember = Readonly<{
  path: string; slotId: UUID; versionId: UUID; documentId: UUID; scopeId: UUID; revisionId: string; generation: string; ordinal: number;
  /** Actual `library_member_slot.born_ordinal`. */
  bornOrdinal: number;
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
  /** The member DELTA of this root's ordinal as read from SQL (genesis: every member). */
  members: readonly AdmittedMember[];
  /** Actual SQL delta split: slots born before this ordinal (revised) and slots born at it (new). */
  delta: Readonly<{ revised: readonly AdmittedMember[]; added: readonly AdmittedMember[] }>;
  /** Actual `library_root.member_count` (resulting full member count). */
  memberCount: number;
  key: SeedKey;
  /** The exact public preparation (retained for replay) and the fixture admission receipt. */
  preparation?: unknown;
  admission?: unknown;
}>;
export type OpeningSeedOptions = Readonly<{ collection?: string; ownerId?: AccountId; clientKey?: string; /** Optional admitted rules release attached as a second pinned attachment (alias 'rules'). */ rules?: AdmittedReference }>;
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
/** Everything a mission-scoped helper needs; identical shape for an opened and a continued mission. */
export type MissionCtx = Readonly<{
  caseId: string;
  ownerId: AccountId;
  scope: MissionScope;
  view: KnowledgeView;
  sceneId: UUID;
  budgetId: UUID;
  storyLibraryId: UUID;
  /** The Story's owned storage scope (same scope for every continuation). */
  storyScope: OwnedScope;
  grants: readonly GrantTuple[];
  composed: SeedComposed;
}>;
export type OpenedMission = Readonly<{
  admitted: AdmittedOpening;
  scope: MissionScope;
  view: KnowledgeView;
  stage: StageSnapshotOf;
  ctx: MissionCtx;
}>;
type AppliedReceipt = Extract<MutationReceipt, { disposition: 'applied' }>;
export type InvokeOutcome =
  | Readonly<{ kind: 'applied'; receipt: AppliedReceipt; artifact: ArtifactRef }>
  | Readonly<{ kind: 'settled'; receipt: Exclude<MutationReceipt, { disposition: 'applied' }> }>
  | Readonly<{ kind: 'failed'; code: string }>;
export type InvocationRow = Readonly<{
  operationId: UUID; invocationId: string; missionId: UUID; logicalPosition: number; stageId: UUID; expectedFence: number; mutationDigest: string;
}>;
export type InvokeResult = Readonly<{
  request: MutationRequest;
  logicalPosition: number;
  binding: InvocationBinding;
  stageBefore: StageSnapshotOf;
  outcome: InvokeOutcome;
  row: InvocationRow;
  stageAfter: StageSnapshotOf;
}>;
/** A request issued (authorized at the exact current fence) but not yet run through the public mutate. */
export type IssuedInvocation = Readonly<{
  ctx: MissionCtx;
  request: MutationRequest;
  logicalPosition: number;
  binding: InvocationBinding;
  stageBefore: StageSnapshotOf;
  row: InvocationRow;
}>;
export type RunOutcome = Readonly<{ outcome: InvokeOutcome; stageAfter: StageSnapshotOf }>;
export type ListedEntry = Readonly<{ path: string; handle: SourceHandle }>;
export type ConsultInput = Readonly<{
  handle: SourceHandle; offset: number; length: number; relation?: 'supports' | 'attributed-report' | 'inspiration';
}>;
export type ConsultResult = Readonly<{ read: ReadResult; record: ConsultationRecord; evidence: EvidenceRef }>;
export type SceneInput = Readonly<{
  title: string;
  paragraphs: readonly string[];
  /** Empty selection is supported. Each selected artifact must be in the actual stage snapshot. */
  selected?: readonly ArtifactRef[];
  evidence?: readonly EvidenceRef[];
  consultations?: readonly ConsultationRecord[];
}>;
export type ResultReadyScene = Readonly<{
  ctx: MissionCtx;
  stageId: UUID;
  fence: number;
  bodyBinding: ValidatedBodyBinding;
  body: BodyRef;
  seal: StageSealRef;
  resultBinding: ValidatedResultBinding;
  result: ResultRef;
}>;
export type PreparedScene = ResultReadyScene & Readonly<{ prepared: PreparedRef }>;
type AdoptionResultOf = Awaited<ReturnType<typeof publishFixtureCaller>>;
export type SelectorState = Readonly<{ currentView: string; publishedSceneId: string | null; activeOperationId: string | null }>;
export type PublishedScene = Readonly<{
  ctx: MissionCtx;
  prepared: PreparedScene;
  adoption: AdoptionResultOf;
  scene: Readonly<{ id: UUID; operationId: UUID; sequence: number; resultRef: string; preparedRef: string; postView: string }>;
  currentView: KnowledgeView;
  selectorBefore: SelectorState;
  selectorAfter: SelectorState;
}>;
export type ContinuedMission = Readonly<{
  from: PublishedScene;
  intentId: UUID;
  key: SeedKey;
  request: Readonly<{ canonical: string; digest: Sha256 }>;
  reservationCanonical: string;
  receipt: FixtureAdmissionReceipt;
  operation: FixtureOperationRow;
  stage: StageSnapshotOf;
  ctx: MissionCtx;
}>;
export type BudgetState = Readonly<{ id: UUID; initializedNow: boolean; counters: Readonly<Record<string, number>> }>;


// ------------------------------------------------------------------ scenario types (R12-05 part a)

export type OpeningBindingOf = Awaited<ReturnType<AuthorityPort['lockOpening']>>;
export type PagedPaths = readonly (readonly string[])[];
export type HistoryScenario = Readonly<{
  caseId: string;
  w1: AdmittedReference;
  w2: AdmittedReference;
  /** Story A: eligible mission pinned to W1. Story B: bound to W2. */
  a: OpenedMission;
  b: OpenedMission;
  /** Actual W1->W2 SQL delta (1 revised + 1 new), read from rows. */
  delta: AdmittedReference['delta'];
  oldView: KnowledgeView;
  w2View: KnowledgeView;
  attachmentId: UUID;
  w2AttachmentId: UUID;
  filterPrefix: string;
  limit: number;
  /** Derived from the ACTUAL W1 root members (ordered, prefix-filtered, chunked by limit). */
  expectedFilteredPages: PagedPaths;
  /** A real listing handle from A's W1-pinned view / a real listing handle of B (foreign to A). */
  readHandle: SourceHandle;
  foreignHandle: SourceHandle;
  /**
   * ACTUAL service.reference.revokeAttachment caller transaction (own managed tx, full native write policy) for A's retained
   * campaign / view attachment set / attachment with the grant epoch captured from SQL. Owner authorization is not touched.
   */
  revokeReadAuthority: () => Promise<RevokeReceipt>;
}>;
export type RevokeReceipt = Readonly<{
  setId: UUID;
  attachmentId: UUID;
  /** Captured from `library_attachment_grant.epoch` (state active) immediately before the call. */
  expectedEpoch: number;
  returned: Readonly<{ attachmentId: UUID; epoch: number; state: 'revoked' }>;
}>;
/** Exact README bodies the history seeds write (the oracle reads them back through the service). */
/** R12-07: RESULT-READY adoption scenario (real lifecycle up to prepareAdoption; never publishes). */
export type AdoptionScenarioOptions = Readonly<{ nonEmpty?: boolean; collectionSuffix?: string }>;
export type AdoptionScenario = Readonly<{
  caseId: string;
  nonEmpty: boolean;
  mission: OpenedMission;
  ctx: MissionCtx;
  prepared: PreparedScene;
  selected: readonly ArtifactRef[];
  control: Readonly<{ revokeGrant: (ownPid?: { pid: number | undefined }) => Promise<void>; cancelOperation: (ownPid?: { pid: number | undefined }) => Promise<void>; disableOwner: (ownPid?: { pid: number | undefined }) => Promise<void> }>;
  /** ONE managed caller transaction running publishFixtureCaller (nativeWritePolicy). */
  publish: () => Promise<AdoptionResultOf>;
}>;
export const W1_README_BODY = 'world one';
export const W2_README_BODY = 'world two';
export type MixedSuccessorScenario = Readonly<{
  caseId: string;
  w1: AdmittedReference;
  w2: AdmittedReference;
  o1: PublishedScene;
  o2: ContinuedMission;
  /** Real SQL-derived counts of the W2 delta. */
  revisedSlots: number;
  newSlots: number;
  w2Preparation: unknown;
  w2Admission: unknown;
  /** Publishes W3 (legitimate later head) over the W2 root. */
  newerHead: () => Promise<AdmittedReference>;
  head: () => AdmittedReference | null;
  oldPinnedBind: Readonly<{ campaign: Readonly<{ ownerId: AccountId; campaignId: UUID }>; sceneId: UUID }>;
  oldPinnedView: KnowledgeView;
  oldPinnedAttachmentId: UUID;
  expectedOldPinnedPaths: readonly string[];
  expectedOldPassage: Readonly<{ title: string; paragraphs: readonly string[] }>;
}>;
export type SubstitutionScenario = Readonly<{
  caseId: string;
  world: AdmittedReference;
  /** Same genuine W1 release, distinct reserved Story collections, two distinct attach permissions. */
  a: ReservedOpening;
  b: ReservedOpening;
  /** A's original prepared receipt and B's exact prepared ref (both via the public service). */
  aPrepared: unknown;
  bPrepared: unknown;
  /** B's issuer as positively authorized in B's own managed tx (captured, never locked for A). */
  bBinding: OpeningBindingOf;
  bIssuer: OpeningBindingOf['attachments'][number]['issuer'];
  aIssuerPermissionId: UUID;
  bIssuerPermissionId: UUID;
}>;
/** SQL-observed namespace record of one owned scope (library_scope descriptor + digest). */
export type ObservedScopeRecord = Readonly<{ scopeId: string; namespaceDigest: string; namespaceDescriptor: string }>;
/** Story opening premise: the SAME immutable document is also a legitimate W1 reference member, in two owned scopes. */
export type OpeningNamespaceSwapScenario = Readonly<{
  caseId: string;
  world: AdmittedReference;
  story: AdmittedOpening;
  /** Deterministic premise document id (openingPremiseDocumentId), mirrored as the W1 member's document id. */
  documentId: UUID;
  /** All below are OBSERVED from SQL (library_member_version/slot joined to library_scope), not asserted. */
  scopesDistinct: boolean;
  identicalDocument: boolean;
  identicalRevision: boolean;
  revisions: Readonly<{ world: string; story: string }>;
  generations: Readonly<{ world: string; story: string }>;
  scopes: Readonly<{ world: ObservedScopeRecord; story: ObservedScopeRecord }>;
}>;
export type NamespaceSwapScenario = Readonly<{
  caseId: string;
  a: AdmittedReference;
  b: AdmittedReference;
  documentId: UUID;
  scopesDistinct: boolean;
  identicalDocument: boolean;
  /** Observed from SQL: whether the two scopes retained the same immutable revision id/generation. */
  identicalRevision: boolean;
  revisions: Readonly<{ a: string; b: string }>;
  /** Library imposes no cross-scope document-id constraint (schema uniqueness is per library+scope+document). */
  constraint: string;
}>;

// ------------------------------------------------------------------ lifecycle

const META = (role: 'world-reference' | 'rule-reference' | 'premise' | 'creative-guidance', title: string): EntryMetadata =>
  ({ role, authority: 'source', visibility: 'storyteller-private', title, provenance: [] }) as unknown as EntryMetadata;
/** Genesis STORY_PROMPT.md premise body of every seeded Story opening. */
export const STORY_PROMPT_BODY = 'story prompt';
/**
 * The deterministic premise (STORY_PROMPT.md) document id of the Story opening seeded for `collection`
 * (the exact id reserveOpening gives genesis entry slot1). Shared so a W1 member can mirror it exactly.
 */
export const openingPremiseDocumentId = (nonce: string, caseId: string, collection = 'story'): UUID =>
  seedUuid(nonce, caseId, `story:${collection}:doc1`);
const SEED_POLICY = nativeWritePolicy('library.fixture-seed');
const ADMIT_POLICY = nativeWritePolicy('library.fixture-admit');
const GRANT_EPOCH = 1;
const PERMISSION_EPOCH = 1;
const DEFAULT_WORLD_ENTRIES = [
  { path: 'world/README.md', title: 'World', body: W1_README_BODY },
  { path: 'world/places.md', title: 'Places', body: 'places one' },
] as const;

/**
 * R12-08d over-cap witness: INDIVIDUALLY VALID reference entries (each body exactly BODY_MAX 32768 UTF-8 bytes, unique legal
 * paths, aggregate original canonical below the 1.5 MiB parser cap) whose retained preparation row (request + duplicated
 * per-item originals + both attempt records) exceeds the 2 MiB row cap, so only the R06 full-row precheck refuses.
 */
export const OVER_CAP_BODY_BYTES = 32_768;
export const OVER_CAP_ENTRY_COUNT = 40;
export const overCapReferenceEntries = (count: number = OVER_CAP_ENTRY_COUNT, bodyBytes: number = OVER_CAP_BODY_BYTES) =>
  Array.from({ length: count }, (_, i) => ({
    path: i === 0 ? 'world/README.md' : `world/over-cap-${String(i).padStart(3, '0')}.md`,
    title: `Over cap ${i}`, body: 'x'.repeat(bodyBytes),
  }));

export type SeedLifecycle = ReturnType<typeof createSeedLifecycle>;

export function createSeedLifecycle(env: SeedEnv) {
  const ops: SeedOps = { ...REAL_OPS, ...(env.ops ?? {}) };
  const allocator = new ScopeAllocator(env.namespaces);
  let selection = env.selectionId;
  const selectionOf = (caseId: string): string => (selection ??= caseId);
  const budgetIdOf = (caseId: string): UUID => seedUuid(env.nonce, selectionOf(caseId), 'budget');
  let txDepth = 0;
  let budgetReady: BudgetState | null = null;
  let budgetMaxUnits: number = NORMAL_FIXTURE_BUDGET.maxWriteUnits;

  /** The ONLY caller-transaction boundary: one managed transaction, full native write policy. */
  type PidSink = { pid: number | undefined };
  /** The control transaction's OWN backend PID, read as its first statement BEFORE any locking operation (undefined when unreadable). */
  const captureOwnPid = async (tx: Transaction, sink: PidSink | undefined): Promise<void> => {
    if (sink === undefined) return;
    const r = (await tx.execute(sql`SELECT pg_backend_pid()::int AS pid` as never)) as unknown as { rows?: Record<string, unknown>[] };
    const v = r.rows?.[0]?.pid;
    sink.pid = typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : undefined;
  };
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
  function verifyBudget(rows: readonly SqlRow[], budgetId: UUID, initializedNow: boolean, maxWriteUnits: number = budgetMaxUnits): BudgetState {
    const r = one(rows, 'budget-row-count');
    const m = { ...NORMAL_FIXTURE_BUDGET, maxWriteUnits };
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
    const maxUnits = caseBudgetMaxWriteUnits(caseId);
    budgetMaxUnits = maxUnits;
    let inserted = false;
    const before = await withSession(`${selectionOf(caseId)}-budget-read`, readBudget);
    if (before.length === 0) {
      const c = env.compose(`${selectionOf(caseId)}-budget`);
      await managed(c, SEED_POLICY, (tx) => insertFixtureBudget(tx, budgetId, maxUnits));
      inserted = true;
    }
    const after = await withSession(`${selectionOf(caseId)}-budget-readback`, readBudget);
    budgetReady = verifyBudget(after, budgetId, inserted, maxUnits);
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
  async function buildReference(caseId: string, options: ReferenceSeedOptions) {
    const collection = options.collection ?? 'world';
    const release = options.release ?? 'W1';
    const entriesIn = options.entries ?? DEFAULT_WORLD_ENTRIES;
    const ownerId = options.ownerId ?? env.ownerId;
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
    const purpose = options.purpose ?? 'world';
    const refRole = purpose === 'world' ? 'world-reference' as const : 'rule-reference' as const;
    const permission = { permissionId: L('author-permission'), epoch: PERMISSION_EPOCH, ownerId, libraryId: L('library'), purpose };
    const succ = options.successor;
    if (succ !== undefined && (succ.predecessor.libraryId !== L('library') || succ.predecessor.reserved.scope.scopeId !== scope.scopeId)) {
      throw new JourneySeedError('successor-collection-mismatch');
    }
    const entries: ReferenceData['entries'] = succ === undefined
      ? entriesIn.map((e, i) => ({
        slotId: R(`slot${i + 1}`), versionId: R(`version${i + 1}`), documentId: (e as { documentId?: UUID }).documentId ?? R(`doc${i + 1}`), path: e.path,
        metadata: META(refRole, e.title), body: e.body, base: null,
      }))
      : [
        ...succ.revise.map((x, i) => ({
          slotId: x.member.slotId, versionId: R(`rev${i + 1}-version`), documentId: x.member.documentId, path: x.member.path,
          metadata: META(refRole, x.title), body: x.body,
          base: { versionId: x.member.versionId, revision: { documentId: x.member.documentId, revisionId: x.member.revisionId, generation: Number(x.member.generation) } },
        })),
        ...succ.add.map((x, i) => ({
          slotId: R(`add${i + 1}-slot`), versionId: R(`add${i + 1}-version`), documentId: R(`add${i + 1}-doc`), path: x.path,
          metadata: META(refRole, x.title), body: x.body, base: null,
        })),
      ] as ReferenceData['entries'];
    const data: ReferenceData = {
      intentId, authorId: ownerId, clientKey: (options.clientKey ?? `ref-${intentId.slice(0, 8)}`) as ReferenceData['clientKey'], budgetId: budget.id,
      libraryId: L('library'), namespace: scope as ReferenceData['namespace'], purpose, parent: succ === undefined ? null : succ.predecessor.root,
      rootId: R('root'), releaseId: R('release'), label: release, permission, entries,
    };
    const composed = options.ownerId === undefined ? env.compose(`${caseId}-${collection}-reserve`) : env.compose(`${caseId}-${collection}-reserve`, options.ownerId);
    return { caseId, collection, ownerId, intentId, data, permission, scope, composed, retainedIntent, succ };
  }

  /** Initializes ONLY the actor's owner and genuine author permission (no intent); returns the exact data for the race reservation. */
  async function planReference(caseId: string, options: ReferenceSeedOptions) {
    const b = await buildReference(caseId, options);
    await managed(b.composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, b.ownerId);
      await ops.createPermission(tx, {
        permissionId: b.permission.permissionId, ownerId: b.ownerId, permissionKind: 'author', purpose: b.data.purpose, collectionId: b.data.libraryId,
      });
    });
    return b;
  }

  async function reserveReference(caseId: string, options: ReferenceSeedOptions = {}): Promise<ReservedReference> {
    const { collection, ownerId, intentId, data, permission, scope, composed, retainedIntent, succ } = await buildReference(caseId, options);
    // Fixture allocation lock order: owner and publisher permission PRECEDE the reference intent.
    const out = await managed(composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, ownerId);
      await ops.createPermission(tx, {
        permissionId: permission.permissionId, ownerId, permissionKind: 'author', purpose: data.purpose, collectionId: data.libraryId,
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
      scope, collection, composed, retained: retainedIntent !== null, ...(succ === undefined ? {} : { predecessor: succ.predecessor }),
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
    const pred = r.predecessor;
    const fresh = d.entries.filter((e) => e.base === null).length;
    const expectedOrdinal = pred === undefined ? 0 : pred.ordinal + 1;
    const expectedCount = pred === undefined ? d.entries.length : pred.memberCount + fresh;
    if (ordinal !== expectedOrdinal || Number(rel.member_count) !== expectedCount) throw new JourneySeedError('admitted-root-shape-mismatch');
    const rows = (await s.query(
      `SELECT s.id AS slot_id, s.path, s.document_id, s.scope_id, s.born_ordinal, v.scope_id AS version_scope_id, v.id AS version_id, v.revision_id, v.generation, v.ordinal
         FROM library_member_slot s JOIN library_member_version v ON v.library_id = s.library_id AND v.slot_id = s.id
        WHERE s.library_id = $1 AND v.ordinal = $2 ORDER BY s.path`, [d.libraryId, ordinal])).rows;
    if (rows.length !== d.entries.length) throw new JourneySeedError('admitted-member-count-mismatch');
    const members: AdmittedMember[] = d.entries.map((e) => {
      const hits = rows.filter((x) => String(x.path) === e.path);
      const x = one(hits, 'admitted-member-not-unique');
      if (String(x.slot_id) !== e.slotId || String(x.version_id) !== e.versionId || String(x.document_id) !== e.documentId) {
        throw new JourneySeedError('admitted-member-identity-mismatch');
      }
      // New members (and every genesis member) are generation exactly 1 (document-versioning D01); a revised member
      // advances beyond its exact base generation. All live in exactly the reserved scope.
      const generation = BigInt(String(x.generation));
      const born = Number(x.born_ordinal);
      if (e.base === null) {
        if (generation !== 1n || born !== ordinal) throw new JourneySeedError('admitted-member-generation-invalid');
      } else if (generation !== BigInt(e.base.revision.generation) + 1n || born >= ordinal || String(x.revision_id) === e.base.revision.revisionId) {
        throw new JourneySeedError('admitted-member-revision-invalid');
      }
      if (String(x.scope_id) !== r.scope.scopeId || String(x.version_scope_id) !== r.scope.scopeId) throw new JourneySeedError('admitted-member-scope-mismatch');
      if (!/^[0-9a-f]{64}$/.test(String(x.revision_id))) throw new JourneySeedError('admitted-member-revision-invalid');
      return {
        path: e.path, slotId: e.slotId, versionId: e.versionId, documentId: e.documentId, scopeId: String(x.scope_id) as UUID,
        revisionId: String(x.revision_id), generation: generation.toString(), ordinal: Number(x.ordinal), bornOrdinal: born,
      };
    });
    const intentRow = one((await s.query(`SELECT state FROM fixture_intent WHERE id = $1`, [r.intentId])).rows, 'admitted-intent-not-found');
    if (String(intentRow.state) !== 'admitted') throw new JourneySeedError('admitted-intent-state');
    return {
      reserved: r, intentId: r.intentId, libraryId: d.libraryId, releaseId: d.releaseId, releaseEpoch: Number(rel.epoch),
      label: String(rel.label), eligibility: String(rel.eligibility), ordinal, rootId: d.rootId, digest, format: String(rel.format),
      root: { libraryId: d.libraryId, rootId: d.rootId, digest, format: String(rel.format) } as RootRef, members, key: r.key,
      delta: { revised: members.filter((m) => m.bornOrdinal < ordinal), added: members.filter((m) => m.bornOrdinal === ordinal) },
      memberCount: Number(rel.member_count),
    };
  }

  /** prepareReference OUTSIDE any caller transaction; admitFixtureReference INSIDE one managed transaction. */
  async function admitReference(r: ReservedReference): Promise<AdmittedReference> {
    const prepared = await origin(`${r.caseId}-${r.collection}-prepare`, () => r.composed.service.reference.prepareReference(r.intentId));
    const admission = await managed(r.composed, ADMIT_POLICY, (tx) =>
      ops.admitReference(tx, r.composed.service, { ownerId: r.ownerId, intentId: r.intentId, prepared: prepared as never }));
    const admitted = await withSession(`${r.caseId}-${r.collection}-admitted`, (s) => readAdmittedReference(s, r));
    return { ...admitted, preparation: prepared, admission };
  }

  /**
   * Combined W1 -> Story preflight (read-only): every NEW collection needs one owned scope; a collection already bound
   * (successor) needs none; a retained intent capture must adopt an owned, unclaimed scope. Refuses before any write.
   */
  async function preflightOpening(caseId: string, collection = 'world', storyCollection = 'story'): Promise<void> {
    await preflightCollections([
      [collection, seedUuid(env.nonce, caseId, `ref:${collection}:W1:intent`)],
      [storyCollection, seedUuid(env.nonce, caseId, `story:${storyCollection}:intent`)],
    ]);
  }
  /** Read-only: every collection not yet bound needs one owned scope (retained captures adopt theirs). Refuses before any write. */
  async function preflightCollections(pairs: readonly (readonly [string, UUID])[]): Promise<void> {
    const claimed = new Set<string>();
    let fresh = 0;
    for (const [coll, intentId] of pairs) {
      if (allocator.has(coll)) continue;
      const retained = await readRetainedIntent(intentId);
      if (retained !== null) {
        const sid = captureScopeId(retained.capture);
        if (!env.namespaces.some((n) => n.scopeId === sid)) throw new JourneySeedError('retained-scope-not-owned');
        claimed.add(sid);
      } else fresh += 1;
    }
    allocator.assertAvailable(claimed.size + fresh);
  }

  // ---------------------------------------------------------------- opening
  async function reserveOpening(world: AdmittedReference, options: OpeningSeedOptions = {}): Promise<ReservedOpening> {
    const collection = options.collection ?? 'story';
    const caseId = world.reserved.caseId;
    const ownerId = options.ownerId ?? env.ownerId;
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
    const rules = options.rules;
    const rulesAttachmentId = S('rules-attachment');
    const rulesGrantId = S('rules-grant');
    const rulesPermissionId = S('rules-attach-permission');
    const issuer = {
      permissionId: attachPermissionId, epoch: PERMISSION_EPOCH, ownerId, libraryId: world.libraryId,
      purpose: 'world' as const, releaseId: world.releaseId,
    };
    const missionScope = { ownerId, campaignId: S('campaign'), operationId: S('operation'), missionId: S('mission') } as MissionScope;
    const data: OpeningReserveData = {
      intentId, ownerId, clientKey: (options.clientKey ?? `open-${intentId.slice(0, 8)}`) as OpeningData['clientKey'], budgetId: budget.id,
      scope: missionScope, sceneId: S('scene'), libraryId: storyLibraryId, namespace: scope as OpeningData['namespace'],
      genesisRootId: S('genesis-root'), attachmentSetId: S('attachment-set'), storyAttachmentId: S('story-attachment'),
      entries: [
        { slotId: S('slot1'), versionId: S('version1'), documentId: openingPremiseDocumentId(env.nonce, caseId, collection), path: 'STORY_PROMPT.md', metadata: META('premise', 'Prompt'), body: STORY_PROMPT_BODY },
        { slotId: S('slot2'), versionId: S('version2'), documentId: S('doc2'), path: 'STORYTELLER_PROFILE.md', metadata: META('creative-guidance', 'Profile'), body: 'story profile' },
      ],
      attachments: [{
        attachmentId, alias: 'world', purpose: 'world', releaseId: world.releaseId, root: world.root, label: world.label,
        releaseEpoch: world.releaseEpoch, grantId, issuer,
      }, ...(rules === undefined ? [] : [{
        attachmentId: rulesAttachmentId, alias: 'rules', purpose: 'rules', releaseId: rules.releaseId, root: rules.root, label: rules.label,
        releaseEpoch: rules.releaseEpoch, grantId: rulesGrantId,
        issuer: { permissionId: rulesPermissionId, epoch: PERMISSION_EPOCH, ownerId, libraryId: rules.libraryId, purpose: 'rules' as const, releaseId: rules.releaseId },
      }])] as OpeningData['attachments'],
      grants: [[attachmentId, world.releaseId, world.releaseEpoch, grantId, GRANT_EPOCH],
        ...(rules === undefined ? [] : [[rulesAttachmentId, rules.releaseId, rules.releaseEpoch, rulesGrantId, GRANT_EPOCH]])] as unknown as OpeningGrants,
    };
    const composed = options.ownerId === undefined ? env.compose(`${caseId}-${collection}-reserve`) : env.compose(`${caseId}-${collection}-reserve`, options.ownerId);
    const out = await managed(composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, ownerId);
      await ops.createPermission(tx, {
        permissionId: attachPermissionId, ownerId, permissionKind: 'attach', purpose: 'world', collectionId: world.libraryId,
        releaseId: world.releaseId, reservedCollectionId: storyLibraryId, epoch: PERMISSION_EPOCH,
      });
      if (rules !== undefined) {
        await ops.createPermission(tx, {
          permissionId: rulesPermissionId, ownerId, permissionKind: 'attach', purpose: 'rules', collectionId: rules.libraryId,
          releaseId: rules.releaseId, reservedCollectionId: storyLibraryId, epoch: PERMISSION_EPOCH,
        });
      }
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

  const grantsOf = (vector: string): readonly GrantTuple[] => {
    const parsed: unknown = JSON.parse(vector);
    if (!Array.isArray(parsed)) throw new JourneySeedError('admitted-grants-not-array');
    return parsed.map((g) => parseGrantTuple(g));
  };
  const inspect = (c: MissionCtx): Promise<StageSnapshotOf> => c.composed.service.mission({ scope: c.scope, view: c.view }).inspectStage();
  const sceneCanon = (v: KnowledgeView): string => canonicalKnowledgeViewText(v);

  /** Admit the opening, then verify the actual stage through the public mission facade (fence 0, open). */
  async function openMission(o: ReservedOpening): Promise<OpenedMission> {
    const admitted = await admitOpening(o);
    const view = admitted.operation.baseView;
    const snapshot = await o.composed.service.mission({ scope: o.missionScope, view }).inspectStage();
    if (snapshot.stageId !== admitted.stage.id) throw new JourneySeedError('inspect-stage-id-mismatch');
    if (snapshot.fence !== 0 || admitted.stage.fence !== 0) throw new JourneySeedError('inspect-stage-fence-not-zero');
    if (snapshot.state !== 'open' || snapshot.pending) throw new JourneySeedError('inspect-stage-not-open');
    const ctx: MissionCtx = {
      caseId: o.caseId, ownerId: o.ownerId, scope: o.missionScope, view, sceneId: o.sceneId, budgetId: o.budgetId,
      storyLibraryId: o.storyLibraryId, storyScope: o.scope, grants: grantsOf(admitted.operation.grantVector), composed: o.composed,
    };
    return { admitted, scope: o.missionScope, view, stage: snapshot, ctx };
  }

  // ---------------------------------------------------------------- part b: mission mutation
  const INVOKE_POLICY = nativeWritePolicy('library.fixture-invoke');
  const CONSULT_POLICY = nativeWritePolicy('library.fixture-consult');
  const BODY_POLICY = nativeWritePolicy('library.fixture-body');
  const RESULT_POLICY = nativeWritePolicy('library.fixture-result');
  const PUBLISH_POLICY = nativeWritePolicy('library.fixture-publish');
  const isLibraryError = (e: unknown): e is LibraryError => e instanceof LibraryError;

  async function readInvocationRow(operationId: UUID, invocationId: string): Promise<InvocationRow> {
    return withSession(`invocation-${invocationId.slice(0, 8)}`, async (s) => {
      const r = one((await s.query(
        `SELECT operation_id, invocation_id, mission_id, logical_position, stage_id, expected_fence, mutation_digest
           FROM fixture_invocation WHERE operation_id = $1 AND invocation_id = $2`, [operationId, invocationId])).rows, 'invocation-row-not-found');
      return {
        operationId: String(r.operation_id) as UUID, invocationId: String(r.invocation_id), missionId: String(r.mission_id) as UUID,
        logicalPosition: Number(r.logical_position), stageId: String(r.stage_id) as UUID, expectedFence: Number(r.expected_fence),
        mutationDigest: String(r.mutation_digest),
      };
    });
  }
  async function countOf(table: 'fixture_invocation' | 'fixture_consultation', column: 'logical_position' | 'consultation_id', operationId: UUID): Promise<number> {
    const text = column === 'logical_position'
      ? `SELECT COALESCE(MAX(logical_position), 0) AS n FROM ${table} WHERE operation_id = $1`
      : `SELECT COUNT(*) AS n FROM ${table} WHERE operation_id = $1`;
    return withSession(`count-${table}`, async (s) => Number(one((await s.query(text, [operationId])).rows, 'count-row').n));
  }
  async function readSelector(ctx: MissionCtx): Promise<SelectorState> {
    return withSession('selector', async (s) => {
      const r = one((await s.query(
        `SELECT current_view, published_scene_id, active_operation_id FROM fixture_campaign WHERE id = $1 AND owner_id = $2`,
        [ctx.scope.campaignId, ctx.scope.ownerId])).rows, 'selector-row-not-found');
      return {
        currentView: String(r.current_view), publishedSceneId: r.published_scene_id === null ? null : String(r.published_scene_id),
        activeOperationId: r.active_operation_id === null ? null : String(r.active_operation_id),
      };
    });
  }
  const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

  /**
   * Inspect the exact active stage/fence, assign the next deterministic invocation id and logical position,
   * issue ONLY that request (at the current fence) in one managed fixture tx, run the public mutation OUTSIDE
   * it (no retry), then verify the returned ref or explicit failure plus the persisted invocation row.
   */
  async function invoke(ctx: MissionCtx, mutation: Mutation): Promise<InvokeResult> {
    const stageBefore = await inspect(ctx);
    if (stageBefore.state !== 'open') throw new JourneySeedError('invoke-stage-not-open');
    if (stageBefore.pending) throw new JourneySeedError('invoke-stage-pending');
    const logicalPosition = (await countOf('fixture_invocation', 'logical_position', ctx.scope.operationId)) + 1;
    const invocationId = parseInvocationId(seedUuid(env.nonce, selectionOf(ctx.caseId), `invocation:${ctx.scope.operationId}:${logicalPosition}`));
    const request = parseMutationRequest({ invocationId, expectedFence: stageBefore.fence, mutation });
    const binding = await managed(ctx.composed, INVOKE_POLICY, (tx) =>
      ops.issueInvocation(tx, { scope: ctx.scope, invocationId, logicalPosition, request }));
    if (binding.stageId !== stageBefore.stageId || binding.expectedFence !== stageBefore.fence || binding.invocationId !== invocationId) {
      throw new JourneySeedError('invocation-binding-mismatch');
    }
    let outcome: InvokeOutcome;
    try {
      const out = await origin(`${ctx.caseId}-invoke-${logicalPosition}`, () =>
        ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).mutate(request));
      if (out.disposition === 'applied') {
        if (out.invocationId !== invocationId || out.requestDigest !== binding.requestDigest) throw new JourneySeedError('mutation-receipt-mismatch');
        outcome = { kind: 'applied', receipt: out, artifact: out.artifact.artifact };
      } else {
        if (out.invocationId !== invocationId) throw new JourneySeedError('mutation-receipt-mismatch');
        outcome = { kind: 'settled', receipt: out };
      }
    } catch (error) {
      if (!isLibraryError(error)) throw error;
      outcome = { kind: 'failed', code: error.code };
    }
    const row = await readInvocationRow(ctx.scope.operationId, invocationId);
    if (row.missionId !== ctx.scope.missionId || row.stageId !== binding.stageId || row.expectedFence !== binding.expectedFence
      || row.mutationDigest !== binding.requestDigest || row.logicalPosition !== logicalPosition) throw new JourneySeedError('invocation-row-mismatch');
    const stageAfter = await inspect(ctx);
    if (outcome.kind === 'applied' && !stageAfter.artifacts.some((a) => sameJson(a.artifact, (outcome as { artifact: ArtifactRef }).artifact))) {
      throw new JourneySeedError('applied-artifact-not-in-stage');
    }
    return { request, logicalPosition, binding, stageBefore, outcome, row, stageAfter };
  }

  /** Issue ONLY (no public mutate): exact current fence, one managed fixture tx, verified invocation row. */
  async function issue(ctx: MissionCtx, mutation: Mutation): Promise<IssuedInvocation> {
    const stageBefore = await inspect(ctx);
    if (stageBefore.state !== 'open') throw new JourneySeedError('invoke-stage-not-open');
    if (stageBefore.pending) throw new JourneySeedError('invoke-stage-pending');
    const logicalPosition = (await countOf('fixture_invocation', 'logical_position', ctx.scope.operationId)) + 1;
    const invocationId = parseInvocationId(seedUuid(env.nonce, selectionOf(ctx.caseId), `invocation:${ctx.scope.operationId}:${logicalPosition}`));
    const request = parseMutationRequest({ invocationId, expectedFence: stageBefore.fence, mutation });
    const binding = await managed(ctx.composed, INVOKE_POLICY, (tx) =>
      ops.issueInvocation(tx, { scope: ctx.scope, invocationId, logicalPosition, request }));
    if (binding.stageId !== stageBefore.stageId || binding.expectedFence !== stageBefore.fence || binding.invocationId !== invocationId) {
      throw new JourneySeedError('invocation-binding-mismatch');
    }
    const row = await readInvocationRow(ctx.scope.operationId, invocationId);
    if (row.stageId !== binding.stageId || row.expectedFence !== binding.expectedFence || row.mutationDigest !== binding.requestDigest
      || row.logicalPosition !== logicalPosition) throw new JourneySeedError('invocation-row-mismatch');
    return { ctx, request, logicalPosition, binding, stageBefore, row };
  }

  /** Run a retained request through the public mutate OUTSIDE any caller tx (no retry); typed outcome. */
  async function runRequest(ctx: MissionCtx, label: string, request: MutationRequest, requestDigest: string | null): Promise<RunOutcome> {
    let outcome: InvokeOutcome;
    try {
      const out = await origin(`${ctx.caseId}-${label}`, () => ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).mutate(request));
      if (out.invocationId !== request.invocationId) throw new JourneySeedError('mutation-receipt-mismatch');
      if (out.disposition === 'applied') {
        if (requestDigest !== null && out.requestDigest !== requestDigest) throw new JourneySeedError('mutation-receipt-mismatch');
        outcome = { kind: 'applied', receipt: out, artifact: out.artifact.artifact };
      } else outcome = { kind: 'settled', receipt: out };
    } catch (error) {
      if (!isLibraryError(error)) throw error;
      outcome = { kind: 'failed', code: error.code };
    }
    return { outcome, stageAfter: await inspect(ctx) };
  }
  const runIssued = (issued: IssuedInvocation, label = 'run-issued'): Promise<RunOutcome> =>
    runRequest(issued.ctx, label, issued.request, issued.binding.requestDigest);
  /** Exact replay: the SAME retained issued request (same invocation id/digest), public mutate, no new issuance. */
  const replayInvocation = (ctx: MissionCtx, issued: IssuedInvocation): Promise<RunOutcome> => {
    if (issued.ctx.scope.operationId !== ctx.scope.operationId) throw new JourneySeedError('replay-foreign-invocation');
    return runRequest(ctx, 'replay', issued.request, issued.binding.requestDigest);
  };
  /** Same invocation id and fence, CHANGED mutation content; never issued. Accessor: builds the request only. */
  function changedRequestOf(issued: IssuedInvocation, mutation?: Mutation): MutationRequest {
    const m = issued.request.mutation;
    const changed = mutation ?? ({ ...m, ...('body' in m ? { body: `${m.body}-changed` } : { title: 'changed' }) } as Mutation);
    const request = parseMutationRequest({ invocationId: issued.request.invocationId, expectedFence: issued.request.expectedFence, mutation: changed });
    if (JSON.stringify(request) === JSON.stringify(issued.request)) throw new JourneySeedError('changed-original-not-changed');
    return request;
  }
  /** Same invocation id and fence, CHANGED mutation content; never issued, so the refusal is production's. */
  async function changedOriginal(ctx: MissionCtx, issued: IssuedInvocation, mutation?: Mutation): Promise<RunOutcome> {
    return runRequest(ctx, 'changed-original', changedRequestOf(issued, mutation), null);
  }
  /** Real browse (origin outside tx) of one attachment; path and handle only. */
  const list = (ctx: MissionCtx, attachmentId: UUID, prefix = ''): Promise<readonly ListedEntry[]> => listing(ctx, attachmentId, prefix);
  /** Fixture terminate in one managed tx (real terminateFixtureOperation under the composed authority). */
  const terminate = (ctx: MissionCtx, ownPid?: PidSink): Promise<void> =>
    managed(ctx.composed, CONTROL_POLICY, async (tx) => {
      await captureOwnPid(tx, ownPid);
      return terminateFixtureOperation(tx, ctx.composed.authority, ctx.scope);
    });

  /** Actual authorized public read (origin outside any tx), then record the consultation from that ReadResult. */
  async function consult(ctx: MissionCtx, input: ConsultInput): Promise<ConsultResult> {
    return recordConsultationFrom(ctx, input, await authorizedRead(ctx, input));
  }
  /** The authorized public read ALONE (origin outside any tx); the caller records it later (per-op cap 65th measured after its read). */
  async function authorizedRead(ctx: MissionCtx, input: ConsultInput): Promise<ReadResult> {
    return origin(`${ctx.caseId}-consult`, () =>
      ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).read({ handle: input.handle, offset: input.offset, length: input.length }));
  }
  /** Record the consultation of an already performed authorized read (no further origin). */
  async function recordConsultationFrom(ctx: MissionCtx, input: ConsultInput, read: ReadResult): Promise<ConsultResult> {
    const n = (await countOf('fixture_consultation', 'consultation_id', ctx.scope.operationId)) + 1;
    const consultationId = seedUuid(env.nonce, selectionOf(ctx.caseId), `consultation:${ctx.scope.operationId}:${n}`);
    const record = await managed(ctx.composed, CONSULT_POLICY, (tx) =>
      ops.recordConsultation(tx, { scope: ctx.scope, consultationId, read }));
    if (record.consultationId !== consultationId || record.sliceSha256 !== read.sliceSha256 || record.actualLength !== read.slice.actualLength
      || record.offset !== read.slice.offset || !sameJson(record.handle, read.descriptor.handle)) throw new JourneySeedError('consultation-record-mismatch');
    const evidence = parseEvidenceRef({
      handle: record.handle, relation: input.relation ?? 'supports', projectionId: record.projectionId, offset: record.offset,
      length: record.actualLength, consultationId: record.consultationId, sliceSha256: record.sliceSha256,
    });
    return { read, record, evidence };
  }

  /** Real body only (validated scene + storeFixtureBody in one managed tx); no seal, result or prepare. */
  async function storeSceneBody(ctx: MissionCtx, scene: SceneInput): Promise<Readonly<{ stageId: UUID; fence: number; bodyBinding: ValidatedBodyBinding; body: BodyRef }>> {
    const stage = await inspect(ctx);
    if (stage.state !== 'open') throw new JourneySeedError('prepare-stage-not-open');
    if (stage.pending) throw new JourneySeedError('prepare-stage-pending');
    const selected = scene.selected ?? [];
    const evidence = scene.evidence ?? [];
    const consultations = scene.consultations ?? [];
    for (const a of selected) {
      if (a.stageId !== stage.stageId || !stage.artifacts.some((x) => sameJson(x.artifact, a))) throw new JourneySeedError('selected-artifact-not-in-stage');
    }
    for (const e of evidence) {
      if ('consultationId' in e && !consultations.some((c) => c.consultationId === e.consultationId)) throw new JourneySeedError('evidence-without-consultation');
    }
    const label = (l: string): UUID => seedUuid(env.nonce, selectionOf(ctx.caseId), `${l}:${ctx.scope.operationId}`);
    const bodyCommit = commitmentFixtureBody({
      bodyId: label('body'), scope: ctx.scope, view: ctx.view, stageId: stage.stageId, fence: stage.fence, selected, evidence,
      sceneId: ctx.sceneId, title: scene.title, paragraphs: scene.paragraphs,
    });
    const body = parseBodyRef({ id: label('body'), digest: bodyCommit.digest });
    const bodyBinding: ValidatedBodyBinding = {
      body, scope: ctx.scope, view: ctx.view, stageId: stage.stageId, fence: stage.fence, selected, evidence, consultations,
      sceneId: ctx.sceneId, title: scene.title, paragraphs: scene.paragraphs,
    };
    const stored = await managed(ctx.composed, BODY_POLICY, (tx) => ops.storeBody(tx, { scope: ctx.scope, binding: bodyBinding }));
    if (stored.id !== body.id || stored.digest !== body.digest) throw new JourneySeedError('stored-body-mismatch');
    return { stageId: stage.stageId, fence: stage.fence, bodyBinding, body };
  }
  /** Seal-only: real stored body, then the public seal (outside any tx). NO result/prepare steps. */
  async function sealOnly(ctx: MissionCtx, scene: SceneInput): Promise<Readonly<{ body: BodyRef; seal: StageSealRef; fence: number }>> {
    const b = await storeSceneBody(ctx, scene);
    const seal = await origin(`${ctx.caseId}-seal-only`, () => ctx.composed.service.publication.seal({ scope: ctx.scope, body: b.body }));
    return { body: b.body, seal, fence: b.fence };
  }

  /** Body, seal and stored result only: the pre-prepare result-ready lifecycle (no prepareAdoption). Reused by prepareScene and the passage custody. */
  async function seedResultReady(ctx: MissionCtx, scene: SceneInput): Promise<ResultReadyScene> {
    const { stageId, fence, bodyBinding, body } = await storeSceneBody(ctx, scene);
    const label = (l: string): UUID => seedUuid(env.nonce, selectionOf(ctx.caseId), `${l}:${ctx.scope.operationId}`);
    const seal = await origin(`${ctx.caseId}-seal`, () => ctx.composed.service.publication.seal({ scope: ctx.scope, body }));
    const resultCommit = commitmentFixtureResult({ resultId: label('result'), scope: ctx.scope, view: ctx.view, body, seal, sceneId: ctx.sceneId });
    const result = parseResultRef({ id: label('result'), digest: resultCommit.digest });
    const resultBinding: ValidatedResultBinding = { result, body, seal, scope: ctx.scope, view: ctx.view, sceneId: ctx.sceneId, outcome: 'fixture-success' };
    const storedResult = await managed(ctx.composed, RESULT_POLICY, (tx) => ops.storeResult(tx, { scope: ctx.scope, binding: resultBinding }));
    if (storedResult.id !== result.id || storedResult.digest !== result.digest) throw new JourneySeedError('stored-result-mismatch');
    return { ctx, stageId, fence, bodyBinding, body, seal, resultBinding, result };
  }

  /** Body, seal, result and prepareAdoption; stops BEFORE publication (A5 controls start here). */
  async function prepareScene(ctx: MissionCtx, scene: SceneInput): Promise<PreparedScene> {
    const ready = await seedResultReady(ctx, scene);
    const prepared = await origin(`${ctx.caseId}-prepare-adoption`, () =>
      ctx.composed.service.publication.prepareAdoption({ scope: ctx.scope, result: ready.result }));
    return { ...ready, prepared };
  }

  /**
   * Duplicate result at the SAME operation (retained key) with a CHANGED result id and the exact recomputed canonical digest
   * (commitmentFixtureResult), through the real storeFixtureResult in one managed tx. The existing-row/digest check precedes the
   * phase check, so production refuses it as `conflict` with no write. Never faked; the refusal is production's.
   */
  async function storeChangedResult(p: PreparedScene): Promise<never> {
    const ctx = p.ctx;
    const changedId = seedUuid(env.nonce, selectionOf(ctx.caseId), `result-changed:${ctx.scope.operationId}`);
    const commit = commitmentFixtureResult({ resultId: changedId, scope: ctx.scope, view: ctx.view, body: p.body, seal: p.seal, sceneId: ctx.sceneId });
    if (commit.digest === p.result.digest) throw new JourneySeedError('changed-result-digest-not-changed');
    const result = parseResultRef({ id: changedId, digest: commit.digest });
    const binding: ValidatedResultBinding = { result, body: p.body, seal: p.seal, scope: ctx.scope, view: ctx.view, sceneId: ctx.sceneId, outcome: 'fixture-success' };
    await managed(ctx.composed, RESULT_POLICY, (tx) => ops.storeResult(tx, { scope: ctx.scope, binding }));
    throw new JourneySeedError('changed-result-was-accepted');
  }

  /** ONE managed caller transaction runs publishFixtureCaller; the selector must not have advanced before it. */
  async function publishPrepared(p: PreparedScene): Promise<PublishedScene> {
    const ctx = p.ctx;
    const selectorBefore = await readSelector(ctx);
    if (selectorBefore.currentView !== sceneCanon(ctx.view) || selectorBefore.publishedSceneId === ctx.sceneId
      || selectorBefore.activeOperationId !== ctx.scope.operationId) throw new JourneySeedError('selector-advanced-before-adoption');
    const adoption = await managed(ctx.composed, PUBLISH_POLICY, (tx) =>
      ops.publishCaller(tx, ctx.composed.service, { scope: ctx.scope, result: p.result, prepared: p.prepared, authority: ctx.composed.authority }));
    const after = await withSession('published-readback', async (s) => {
      const sc = one((await s.query(
        `SELECT id, operation_id, sequence, post_view, result_ref, prepared_ref FROM fixture_scene WHERE operation_id = $1`,
        [ctx.scope.operationId])).rows, 'published-scene-not-found');
      const op = one((await s.query(`SELECT phase FROM fixture_operation WHERE id = $1`, [ctx.scope.operationId])).rows, 'published-operation-not-found');
      return { sc, phase: String(op.phase) };
    });
    const selectorAfter = await readSelector(ctx);
    const postView = sceneCanon(adoption.view);
    if (String(after.sc.id) !== ctx.sceneId || String(after.sc.result_ref) !== p.result.id || String(after.sc.prepared_ref) !== p.prepared.id
      || String(after.sc.post_view) !== postView || after.phase !== 'published') throw new JourneySeedError('published-scene-mismatch');
    if (selectorAfter.currentView !== postView || selectorAfter.publishedSceneId !== ctx.sceneId || selectorAfter.activeOperationId !== null) {
      throw new JourneySeedError('selector-not-advanced-after-adoption');
    }
    return {
      ctx, prepared: p, adoption, currentView: adoption.view, selectorBefore, selectorAfter,
      scene: { id: ctx.sceneId, operationId: ctx.scope.operationId, sequence: Number(after.sc.sequence), resultRef: String(after.sc.result_ref), preparedRef: String(after.sc.prepared_ref), postView },
    };
  }
  async function publish(ctx: MissionCtx, scene: SceneInput): Promise<PublishedScene> {
    return publishPrepared(await prepareScene(ctx, scene));
  }

  const CONTINUATION_POLICY = nativeWritePolicy('library.fixture-continuation-reserve');
  /** Fixture-only request tuple (no recursive digest: the digest is over the tuple, never inside it). */
  function continuationRequest(intentId: UUID, scope: MissionScope, sceneId: UUID, view: KnowledgeView, grants: readonly GrantTuple[]) {
    const canonical = JSON.stringify([
      'library.fixture.continuation.v1', intentId, [scope.ownerId, scope.campaignId, scope.operationId, scope.missionId],
      sceneId, canonicalKnowledgeViewText(view), grants,
    ]);
    return { canonical, digest: fixtureSha256Hex(canonical) };
  }

  /** New operation/mission/scene over the actual prior post-view; never re-opens the completed mission. */
  async function continueMission(from: PublishedScene): Promise<ContinuedMission> {
    const prior = from.ctx;
    const selector = await readSelector(prior);
    if (selector.activeOperationId !== null || selector.publishedSceneId !== from.scene.id || selector.currentView !== from.scene.postView) {
      throw new JourneySeedError('continue-source-not-published');
    }
    const L = (l: string): UUID => seedUuid(env.nonce, selectionOf(prior.caseId), `continue:${prior.scope.operationId}:${l}`);
    const intentId = L('intent');
    const scope = { ownerId: prior.ownerId, campaignId: prior.scope.campaignId, operationId: L('operation'), missionId: L('mission') } as MissionScope;
    const sceneId = L('scene');
    const view = from.currentView;
    const grants = prior.grants;
    const request = continuationRequest(intentId, scope, sceneId, view, grants);
    const clientKey = `cont-${intentId.slice(0, 8)}` as Parameters<typeof reserveContinuationIntent>[1]['clientKey'];
    const namespace = prior.storyScope as OpeningData['namespace'];
    const reservationInput = {
      budgetId: prior.budgetId, scope, sceneId, libraryId: prior.storyLibraryId, namespace, intentId, clientKey, requestDigest: request.digest,
      base: { kind: 'continuation' as const, view, grants },
    };
    const reservation = originalOperationReservation(reservationInput);
    const sourceCapture = JSON.stringify({
      reservation: {
        budgetId: prior.budgetId, scope, sceneId, libraryId: prior.storyLibraryId,
        namespace: { storageScopeId: namespace.scopeId, namespaceDigest: namespace.namespaceDigest },
        intentId, clientKey, requestDigest: request.digest, base: { kind: 'continuation', view, grants },
      },
      view, grants, scope,
    });
    const intent = await managed(prior.composed, CONTINUATION_POLICY, (tx) => ops.reserveContinuation(tx, {
      ownerId: prior.ownerId, clientKey, intentId, requestCanonical: request.canonical, requestDigest: request.digest,
      sourceCapture, issuerCapture: '[]', reservedOperationId: scope.operationId,
    }));
    if (intent.requestDigest !== request.digest || intent.originalRequest !== request.canonical || intent.reservedOperationId !== scope.operationId) {
      throw new JourneySeedError('continuation-commitment-mismatch');
    }
    const receipt = await managed(prior.composed, ADMIT_POLICY, (tx) =>
      ops.admitContinuation(tx, prior.composed.service, { ownerId: prior.ownerId, campaignId: scope.campaignId, intentId }));
    const operation = await withSession(`${prior.caseId}-continue-admitted`, async (s) => {
      const op = mapOperationRow(one((await s.query(
        `SELECT id, campaign_id, owner_id, scene_id, reserved_mission_id, base_view, base_view_digest, grant_vector,
                grant_vector_digest, budget_id, phase, result_binding_digest, intent_id
           FROM fixture_operation WHERE id = $1`, [scope.operationId])).rows, 'continued-operation-not-found'));
      if (op.campaignId !== scope.campaignId || op.ownerId !== scope.ownerId || op.reservedMissionId !== scope.missionId || op.sceneId !== sceneId
        || op.budgetId !== prior.budgetId || op.intentId !== intentId) throw new JourneySeedError('continued-operation-identity-mismatch');
      if (op.baseViewCanonical !== canonicalKnowledgeViewText(view)) throw new JourneySeedError('continued-view-mismatch');
      if (op.grantVector !== JSON.stringify(grants)) throw new JourneySeedError('continued-grants-mismatch');
      if (op.phase !== 'running' || receipt.operation.id !== op.id) throw new JourneySeedError('continued-operation-phase');
      verifyBudget(await readBudget(s), prior.budgetId, false);
      return op;
    });
    const ctx: MissionCtx = { ...prior, scope, view, sceneId, grants, composed: prior.composed };
    const stage = await inspect(ctx);
    if (stage.stageId !== receipt.stage.id) throw new JourneySeedError('inspect-stage-id-mismatch');
    if (stage.fence !== 0 || receipt.stage.fence !== 0) throw new JourneySeedError('inspect-stage-fence-not-zero');
    if (stage.state !== 'open' || stage.pending) throw new JourneySeedError('inspect-stage-not-open');
    return {
      from, intentId, key: { originalId: intentId, expectedRequestDigest: request.digest }, request, reservationCanonical: reservation.canonical,
      receipt, operation, stage, ctx,
    };
  }


  // ---------------------------------------------------------------- R12-05 part a: scenario seeds
  const CONTROL_POLICY = nativeWritePolicy('library.fixture-control');
  const PROBE_POLICY = nativeWritePolicy('library.fixture-authority-probe');
  const W_PATHS = { readme: 'world/README.md', rivers: 'world/rivers.md' } as const;
  const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const worldIntent = (caseId: string, collection: string, release = 'W1'): UUID => seedUuid(env.nonce, caseId, `ref:${collection}:${release}:intent`);
  const storyIntent = (caseId: string, collection: string): UUID => seedUuid(env.nonce, caseId, `story:${collection}:intent`);
  const successorOf = (pred: AdmittedReference, member: AdmittedMember, release: string, title: string, body: string, add: readonly Readonly<{ path: string; title: string; body: string }>[]) =>
    ({ release, successor: { predecessor: pred, revise: [{ member, title, body }], add } }) as const;
  /** Real service browse (origin outside any tx); entries with path and handle only. */
  async function listing(ctx: MissionCtx, attachmentId: UUID, prefix: string): Promise<readonly ListedEntry[]> {
    const page = await origin(`${ctx.caseId}-browse`, () =>
      ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).browse({ attachmentId, prefix, limit: 32 } as never));
    return (page.entries as readonly unknown[]).map((e) => {
      const d = e as { path?: unknown; handle?: unknown };
      if (typeof d.path !== 'string' || d.handle === undefined) throw new JourneySeedError('listing-entry-shape');
      return { path: d.path, handle: d.handle as SourceHandle };
    });
  }
  const memberAt = (ref: AdmittedReference, path: string): AdmittedMember => {
    const m = ref.members.find((x) => x.path === path);
    if (m === undefined) throw new JourneySeedError('seed-member-not-found');
    return m;
  };
  const attachmentOf = (o: OpenedMission): UUID => o.admitted.reserved.data.attachments[0]!.attachmentId;
  const pagesOf = (paths: readonly string[], limit: number): PagedPaths => {
    const out: string[][] = [];
    for (let i = 0; i < paths.length; i += limit) out.push(paths.slice(i, i + limit));
    return out;
  };
  /** Active grant epoch read from SQL; a missing/non-active grant refuses (nothing to revoke). */
  async function grantEpoch(setId: UUID, attachmentId: UUID): Promise<number> {
    return withSession('grant-epoch', async (s) => {
      const r = one((await s.query(
        `SELECT state, epoch FROM library_attachment_grant WHERE set_id = $1::uuid AND attachment_id = $2::uuid`, [setId, attachmentId])).rows, 'grant-row-not-found');
      if (String(r.state) !== 'active') throw new JourneySeedError('grant-not-active');
      return Number(r.epoch);
    });
  }
  const publishW2 = (w1: AdmittedReference, caseId: string): Promise<AdmittedReference> =>
    reserveReference(caseId, successorOf(w1, memberAt(w1, W_PATHS.readme), 'W2', 'World', W2_README_BODY, [{ path: W_PATHS.rivers, title: 'Rivers', body: 'rivers two' }]))
      .then((r) => admitReference(r))
      .then((w2) => {
        if (w2.delta.revised.length !== 1 || w2.delta.added.length !== 1) throw new JourneySeedError('successor-delta-shape');
        if (w2.reserved.data.parent === null) throw new JourneySeedError('successor-without-parent');
        return w2;
      });

  /** W1 + Story A (pinned W1) + W2 (exact W1 predecessor) + Story B (bound W2); typed handles from real listings. */
  async function seedHistoryScenario(caseId: string): Promise<HistoryScenario> {
    await preflightCollections([['world', worldIntent(caseId, 'world')], ['storyA', storyIntent(caseId, 'storyA')], ['storyB', storyIntent(caseId, 'storyB')]]);
    const w1 = await admitReference(await reserveReference(caseId));
    const a = await openMission(await reserveOpening(w1, { collection: 'storyA' }));
    const w2 = await publishW2(w1, caseId);
    const b = await openMission(await reserveOpening(w2, { collection: 'storyB' }));
    const attachmentId = attachmentOf(a);
    const w2AttachmentId = attachmentOf(b);
    const filterPrefix = 'world/';
    const limit = 1;
    const expectedFilteredPages = pagesOf(w1.members.map((m) => m.path).filter((p) => p.startsWith(filterPrefix)).sort(byPath), limit);
    const aList = await listing(a.ctx, attachmentId, filterPrefix);
    const bList = await listing(b.ctx, w2AttachmentId, filterPrefix);
    const readHandle = aList.find((e) => e.path === W_PATHS.readme)?.handle;
    const foreignHandle = bList.find((e) => e.path === W_PATHS.rivers)?.handle;
    if (readHandle === undefined || foreignHandle === undefined) throw new JourneySeedError('listing-handle-not-found');
    return {
      caseId, w1, w2, a, b, delta: w2.delta, oldView: a.view, w2View: b.view, attachmentId, w2AttachmentId, filterPrefix, limit,
      expectedFilteredPages, readHandle, foreignHandle,
      revokeReadAuthority: async (): Promise<RevokeReceipt> => {
        const setId = a.view.attachments.id;
        const expectedEpoch = await grantEpoch(setId, attachmentId);
        const c = a.ctx;
        const returned = await managed(c.composed, CONTROL_POLICY, async (tx) => {
          await ops.lockGate(tx);
          return c.composed.service.reference.revokeAttachment(
            tx, { ownerId: c.scope.ownerId, campaignId: c.scope.campaignId }, setId, attachmentId, expectedEpoch,
          );
        });
        return { setId, attachmentId, expectedEpoch, returned };
      },
    };
  }

  /** W1, O1 published pinned to W1, W2 admitted (1 revised + 1 new, counts from SQL), O2 from the actual post-view. */
  async function seedMixedSuccessorScenario(caseId: string): Promise<MixedSuccessorScenario> {
    await preflightCollections([['world', worldIntent(caseId, 'world')], ['storyO', storyIntent(caseId, 'storyO')]]);
    const w1 = await admitReference(await reserveReference(caseId));
    const opened = await openMission(await reserveOpening(w1, { collection: 'storyO' }));
    const expectedOldPassage = { title: 'O1 passage', paragraphs: ['old pinned passage'] } as const;
    const o1 = await publish(opened.ctx, { title: expectedOldPassage.title, paragraphs: expectedOldPassage.paragraphs });
    const w2 = await publishW2(w1, caseId);
    const o2 = await continueMission(o1);
    const attachmentId = attachmentOf(opened);
    const expectedOldPinnedPaths = w1.members.map((m) => m.path).sort(byPath);
    const seen = (await listing(o2.ctx, attachmentId, 'world/')).map((e) => e.path).sort(byPath);
    if (!sameJson(seen, expectedOldPinnedPaths)) throw new JourneySeedError('old-pinned-paths-mismatch');
    let head: AdmittedReference | null = null;
    return {
      caseId, w1, w2, o1, o2, revisedSlots: w2.delta.revised.length, newSlots: w2.delta.added.length,
      w2Preparation: w2.preparation, w2Admission: w2.admission,
      newerHead: async () => {
        if (head !== null) throw new JourneySeedError('newer-head-already-published');
        const added = w2.delta.added[0];
        if (added === undefined) throw new JourneySeedError('seed-member-not-found');
        head = await admitReference(await reserveReference(caseId, successorOf(w2, added, 'W3', 'Rivers', 'rivers three', [])));
        return head;
      },
      head: () => head,
      oldPinnedBind: { campaign: { ownerId: o1.ctx.ownerId, campaignId: o1.ctx.scope.campaignId }, sceneId: o1.scene.id },
      oldPinnedView: o1.currentView, oldPinnedAttachmentId: attachmentId, expectedOldPinnedPaths, expectedOldPassage,
    };
  }

  /** A and B against the same genuine W1, two distinct attach permissions; B's issuer positively authorized in its own tx. */
  async function seedSubstitutionScenario(caseId: string): Promise<SubstitutionScenario> {
    await preflightCollections([['world', worldIntent(caseId, 'world')], ['storyA', storyIntent(caseId, 'storyA')], ['storyB', storyIntent(caseId, 'storyB')]]);
    const world = await admitReference(await reserveReference(caseId));
    const a = await reserveOpening(world, { collection: 'storyA' });
    const b = await reserveOpening(world, { collection: 'storyB' });
    const aIssuer = a.data.attachments[0]!.issuer.permissionId;
    const bIssuerId = b.data.attachments[0]!.issuer.permissionId;
    if (aIssuer === bIssuerId || a.data.attachments[0]!.releaseId !== b.data.attachments[0]!.releaseId) throw new JourneySeedError('substitution-permissions-not-distinct');
    const aPrepared = await origin(`${caseId}-prepare-A`, () => a.composed.service.publication.prepareOpening(a.intentId));
    const bPrepared = await origin(`${caseId}-prepare-B`, () => b.composed.service.publication.prepareOpening(b.intentId));
    // Positive authority for B only, in its own managed tx; A's intent/owner is NOT locked here (part c locks A afterwards).
    const bBinding = await managed(b.composed, PROBE_POLICY, (tx) => b.composed.authority.lockOpening(tx, b.intentId));
    const bIssuer = bBinding.attachments[0]?.issuer;
    if (bIssuer === undefined || bIssuer.permissionId !== bIssuerId || bBinding.attachments.length !== 1) throw new JourneySeedError('substitution-b-issuer-mismatch');
    return { caseId, world, a, b, aPrepared, bPrepared, bBinding, bIssuer, aIssuerPermissionId: aIssuer, bIssuerPermissionId: bIssuerId };
  }

  /** Same document identity and content through the real reference lifecycle in two separately owned scopes. */
  async function seedNamespaceSwapScenario(caseId: string): Promise<NamespaceSwapScenario> {
    await preflightCollections([['swapA', worldIntent(caseId, 'swapA')], ['swapB', worldIntent(caseId, 'swapB')]]);
    const documentId = seedUuid(env.nonce, caseId, 'swap:document');
    const entries = [{ path: 'shared/NOTE.md', title: 'Note', body: 'identical note', documentId }] as const;
    const a = await admitReference(await reserveReference(caseId, { collection: 'swapA', entries }));
    const b = await admitReference(await reserveReference(caseId, { collection: 'swapB', entries }));
    const ma = a.members[0]!; const mb = b.members[0]!;
    return {
      caseId, a, b, documentId, scopesDistinct: a.reserved.scope.scopeId !== b.reserved.scope.scopeId,
      identicalDocument: ma.documentId === documentId && mb.documentId === documentId,
      identicalRevision: ma.revisionId === mb.revisionId && ma.generation === mb.generation,
      revisions: { a: ma.revisionId, b: mb.revisionId },
      constraint: 'none: library_member_slot uniqueness is (library_id, scope_id, document_id); no cross-library/scope document-id constraint in src/persistence/schema.ts or reference-releases.ts',
    };
  }

  /**
   * ONE immutable premise document as BOTH a legitimate W1 reference member and the Story opening's STORY_PROMPT.md
   * member, in exactly the two scopes the lifecycle already allocates (W1 collection scope + Story scope).
   * Equality (distinct scopes / same document / same revision) is READ from SQL after normal admission.
   */
  async function seedOpeningNamespaceSwapScenario(caseId: string): Promise<OpeningNamespaceSwapScenario> {
    await preflightOpening(caseId);
    const documentId = openingPremiseDocumentId(env.nonce, caseId, 'story');
    const world = await admitReference(await reserveReference(caseId, {
      entries: [{ path: 'world/PREMISE.md', title: 'Premise', body: STORY_PROMPT_BODY, documentId }],
    }));
    const story = await admitOpening(await reserveOpening(world, { collection: 'story' }));
    const observe = (libraryId: UUID): Promise<SqlRow> => withSession(`${caseId}-premise-observe`, async (s) => one((await s.query(
      `SELECT v.scope_id, v.document_id, v.revision_id, v.generation, sc.namespace_digest, sc.namespace_descriptor
         FROM library_member_version v JOIN library_member_slot sl ON sl.library_id = v.library_id AND sl.id = v.slot_id
         JOIN library_scope sc ON sc.id = v.scope_id
        WHERE v.library_id = $1 AND sl.document_id = $2`, [libraryId, documentId])).rows, 'premise-member-not-unique'));
    const w = await observe(world.libraryId);
    const st = await observe(story.reserved.storyLibraryId);
    const rec = (r: SqlRow): ObservedScopeRecord => ({ scopeId: String(r.scope_id), namespaceDigest: String(r.namespace_digest), namespaceDescriptor: String(r.namespace_descriptor) });
    return {
      caseId, world, story, documentId,
      scopesDistinct: String(w.scope_id) !== String(st.scope_id),
      identicalDocument: String(w.document_id) === documentId && String(st.document_id) === documentId,
      identicalRevision: String(w.revision_id) === String(st.revision_id) && String(w.generation) === String(st.generation),
      revisions: { world: String(w.revision_id), story: String(st.revision_id) },
      generations: { world: String(w.generation), story: String(st.generation) },
      scopes: { world: rec(w), story: rec(st) },
    };
  }

  /** W1 -> opening -> mission -> [candidate+consultation when nonEmpty] -> body -> seal -> result -> prepareAdoption (NO publish). */
  async function seedAdoptionScenario(caseId: string, options: AdoptionScenarioOptions = {}): Promise<AdoptionScenario> {
    const nonEmpty = options.nonEmpty === true;
    const sfx = options.collectionSuffix ?? '';
    const worldCollection = `world${sfx}`;
    const storyCollection = `story${sfx}`;
    await preflightOpening(caseId, worldCollection, storyCollection);
    const world = await admitReference(await reserveReference(caseId, { collection: worldCollection }));
    const mission = await openMission(await reserveOpening(world, { collection: storyCollection }));
    const ctx = mission.ctx;
    const attachmentId = attachmentOf(mission);
    let scene: SceneInput = { title: 'Adoption passage', paragraphs: ['one adoption paragraph'] };
    let selected: readonly ArtifactRef[] = [];
    if (nonEmpty) {
      const entry = (await listing(ctx, attachmentId, 'world/')).find((e) => e.path === W_PATHS.readme);
      if (entry === undefined) throw new JourneySeedError('adoption-readme-not-listed');
      const consulted = await consult(ctx, { handle: entry.handle, offset: 0, length: 5 });
      const made = await invoke(ctx, {
        kind: 'create-candidate', path: 'notes/adoption-candidate.md', role: 'lore', title: 'Adoption candidate',
        provenance: [consulted.evidence], body: 'adoption candidate body',
      } as Mutation);
      if (made.outcome.kind !== 'applied') throw new JourneySeedError('adoption-candidate-not-applied');
      selected = [made.outcome.artifact];
      scene = {
        title: 'Adoption passage', paragraphs: ['one adoption paragraph'], selected,
        evidence: [consulted.evidence], consultations: [consulted.record],
      };
    }
    const prepared = await prepareScene(ctx, scene);
    const setId = ctx.view.attachments.id;
    const control = {
      revokeGrant: async (ownPid?: PidSink): Promise<void> => {
        const expectedEpoch = await grantEpoch(setId, attachmentId);
        await managed(ctx.composed, CONTROL_POLICY, async (tx) => {
          await captureOwnPid(tx, ownPid);
          await ops.lockGate(tx);
          await ctx.composed.service.reference.revokeAttachment(
            tx, { ownerId: ctx.scope.ownerId, campaignId: ctx.scope.campaignId }, setId, attachmentId, expectedEpoch);
        });
      },
      cancelOperation: (ownPid?: PidSink): Promise<void> => terminate(ctx, ownPid),
      disableOwner: async (ownPid?: PidSink): Promise<void> => {
        const epoch = await withSession('adoption-owner-epoch', async (s) =>
          Number(one((await s.query(`SELECT epoch FROM fixture_owner WHERE id = $1`, [ctx.ownerId])).rows, 'owner-row-not-found').epoch));
        await managed(ctx.composed, CONTROL_POLICY, async (tx) => {
          await captureOwnPid(tx, ownPid);
          await ops.lockGate(tx);
          await disableFixtureOwner(tx, ctx.ownerId, epoch);
        });
      },
    };
    const publishThunk = (): Promise<AdoptionResultOf> => managed(ctx.composed, PUBLISH_POLICY, (tx) =>
      ops.publishCaller(tx, ctx.composed.service, { scope: ctx.scope, result: prepared.result, prepared: prepared.prepared, authority: ctx.composed.authority }));
    return { caseId, nonEmpty, mission, ctx, prepared, selected, control, publish: publishThunk };
  }

  /**
   * R12-08 exact-accounting seam: re-run the SAME client key / intent with CHANGED canonical content through the real
   * fixture reserve (one managed seed tx). Production fixture admission must refuse (replay conflict) before any charge.
   */
  async function reserveReferenceChangedKey(ref: AdmittedReference): Promise<void> {
    const d = ref.reserved.data;
    const first = d.entries[0];
    if (first === undefined) throw new JourneySeedError('seed-member-not-found');
    const changed: ReferenceData = { ...d, entries: [{ ...first, body: `${first.body}-changed` }, ...d.entries.slice(1)] as ReferenceData['entries'] };
    await managed(ref.reserved.composed, SEED_POLICY, async (tx) => {
      await ops.createOwner(tx, ref.reserved.ownerId);
      return ops.reserveReference(tx, changed);
    });
  }

  return {
    reserveReferenceChangedKey,
    seedAdoptionScenario, seedHistoryScenario, seedMixedSuccessorScenario, seedSubstitutionScenario, seedNamespaceSwapScenario, seedOpeningNamespaceSwapScenario, preflightCollections,
    nonce: env.nonce, reserveReference, planReference, admitReference, preflightOpening, reserveOpening, admitOpening, openMission, ensureBudget, budgetIdOf, allocator,
    invoke, consult, authorizedRead, recordConsultationFrom, prepareScene, seedResultReady, storeChangedResult, publishPrepared, publish, continueMission,
    issue, runIssued, replayInvocation, changedOriginal, changedRequestOf, list, terminate, withSession, storeSceneBody, sealOnly,
  };
}
