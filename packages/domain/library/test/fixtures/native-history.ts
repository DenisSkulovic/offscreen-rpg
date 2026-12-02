/**
 * LIB-E1-12 T02 part 1: maintained native historical/opening/reference case definitions and
 * executors (LIB-A2, LIB-A3). SOURCE ONLY until a separately authorized native acceptance run.
 *
 * Nothing runs and nothing connects at import. Every executor receives an injected
 * NativeCaseHost built by the runner from an authorizeTarget() brand; this file performs no
 * connection discovery. A case is PASS only when every declared discriminator was actually
 * observed and equals its expectation; a missing observation is HOLD, never PASS.
 * Barrier ordinals are scenario-local and zero-based across ALL wrapped managed transactions in
 * one runFixtureInvocation (TASKS T02), not the policy-local count of CONSTRUCTION 5.2.
 */
import { createHash } from 'node:crypto';
import { DatabaseTransactionError } from '@offscreen/db';
import { nativeWritePolicy } from './native-policy.js';
import type { KnowledgeView, MissionScope, UUID } from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';
import { nativeErrorCode as errorCode } from './native-errors.js';
import type { ComposeFixtureInput, ComposeFixtureResult } from './composition.js';
import type { MixedSuccessorScenario, NamespaceSwapScenario, OpeningNamespaceSwapScenario, SubstitutionScenario } from './native-seeds.js';
import type { BodyTerminalComparison, OriginLedger } from './native-observations.js';
import type { HistoryScenario, RevokeReceipt, AdmittedMember, AdmittedReference, OpenedMission } from './native-seeds.js';
import { runFixtureInvocation } from './composition.js';
import type { FiniteBarrierController, FixtureBarrierEdge } from './fault-controller.js';
import { createFiniteBarrierController } from './fault-controller.js';
import { admitFixtureOpening, admitFixtureReference } from './lifecycle.js';
import type { AuthorizedTarget } from './native-target.js';
import { assertAuthorized } from './native-target.js';

/** Exact scenario-local ordinals (TASKS T02). */
export const NATIVE_ORDINALS = {
  firstPublic: {
    reserve: 0,
    verifiedReplayCheck: 1,
    initialCount: 2,
    itemCount: 3,
    permit: 4,
    readNamespace: 5,
    itemSettlement: 6,
  },
  read: { capture: 0, finalRead: 1 },
} as const;

/**
 * Policy names verified against src/internal/transaction.ts (POLICY_NAMES). Opening preparation
 * (publication.ts reserveOpeningPreparation / executeOpeningPreparation) runs ordinals 0..4 and 6 under
 * 'library.opening' and ordinal 5 (loadPreparationOpeningNamespaceDescriptor) under 'library.read'.
 * Reference preparation (reference-releases.ts) is identical with 'library.reference' / ordinal 5 'library.read'.
 * After item 0 settles (ordinal 6) the next-item route is item count 7, permit 8, settlement 9 (same policies;
 * the namespace read is cached in `versioning` and is not repeated). Ordinals are invocation-global.
 */
export const NATIVE_HISTORY_POLICIES = {
  opening: 'library.opening',
  reference: 'library.reference',
  read: 'library.read',
  mutation: 'library.mutation',
  prepare: 'library.prepare',
} as const;
export const NATIVE_NEXT_ITEM_ORDINALS = { itemCount: 7, permit: 8, itemSettlement: 9 } as const;

export type NativeCaseProof = 'LIB-A2' | 'LIB-A3';
export type NativeCaseStatus = 'PASS' | 'FAIL' | 'HOLD';
export type NativeObservation = number | string | boolean;

export type NativeBarrierRoute = Readonly<{
  policyName: string;
  ordinal: number;
  edge: FixtureBarrierEdge;
  action: 'pause' | 'suppress-ack';
  /** Required body-terminal observation at this before-edge (read-class routes). */
  requiresBodyTerminal?: boolean;
}>;

export type NativeDiscriminator = Readonly<{
  id: string;
  /** What actual row/origin count or outcome must be observed. */
  description: string;
  expected: NativeObservation;
}>;

export type NativeCaseBudget = Readonly<{ budgetKey: string; caseDeadlineMs: number; barrierDeadlineMs: number }>;

export type NativeCaseDefinition = Readonly<{
  id: string;
  proof: NativeCaseProof;
  title: string;
  routes: readonly NativeBarrierRoute[];
  discriminators: readonly NativeDiscriminator[];
  budget: NativeCaseBudget;
  execute: (host: NativeCaseHost) => Promise<NativeObservations>;
}>;

export type NativeObservations = Readonly<Record<string, NativeObservation>>;

export type NativeCaseReceipt = Readonly<{
  caseId: string;
  proof: NativeCaseProof;
  status: NativeCaseStatus;
  /** Sanitized code only, never payloads. */
  reason: string;
  observed: NativeObservations;
}>;

export type NativeSql = Readonly<{
  query: (text: string, values?: readonly unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  close: () => Promise<void>;
}>;
export type NativeOriginCounts = Readonly<{ get: number; head: number; put: number; other: number }>;

/** Opening or reference seed produced by the owned journey with fixed synthetic data. */
export type NativeIntentSeed = Readonly<{
  ownerId: string;
  intentId: UUID;
  key: Readonly<{ originalId: UUID; expectedRequestDigest: string }>;
}>;
export type NativeHistorySeed = Readonly<{
  /** Typed scenario from the part-a seed (W1/W2, A/B). Absent => A2 cases HOLD (missing observation). */
  scenario?: HistoryScenario;
  scope: MissionScope;
  /** Pinned older view and the newer head both exist at seed time. */
  oldView: unknown;
  attachmentId: UUID;
  /** Pages of exact descriptor paths expected under filter + limit. */
  expectedFilteredPages: readonly (readonly string[])[];
  filterPrefix: string;
  limit: number;
  readHandle: unknown;
  foreignHandle: unknown;
  /** The ACTUAL service.reference.revokeAttachment caller transaction (own managed tx), with the SQL-captured grant epoch. */
  revokeReadAuthority: () => Promise<RevokeReceipt>;
}>;
export type NativeMixedSuccessorSeed = Readonly<{
  predecessor: NativeIntentSeed;
  successor: NativeIntentSeed;
  /** A newer successor committed afterwards, advancing the head. */
  newerHead: () => Promise<void>;
  oldPinnedView: unknown;
  oldPinnedAttachmentId: UUID;
  expectedOldPinnedPaths: readonly string[];
  /** History bind of the OLD pinned view: actual owned campaign ref and its adopted scene. */
  oldPinnedBind: Readonly<{ campaign: unknown; sceneId: UUID }>;
  /**
   * Exact passage the old pinned view must still return. service.history exposes only readPassage()
   * (title + paragraphs, no member paths), so this is the asserted shape; expectedOldPinnedPaths is
   * retained for the seed but cannot be compared against a passage.
   */
  expectedOldPassage: Readonly<{ title: string; paragraphs: readonly string[] }>;
  /** One revised and one new slot. */
  revisedSlots: number;
  newSlots: number;
}>;

/** Fixed synthetic seeding, owned by the journey; this file declares only the surface it needs. */
export type NativeSeedPort = Readonly<{
  /** `caseId` (optional) names the seed identities; part b passes its case id. */
  seedHistory: (caseId?: string) => Promise<NativeHistorySeed>;
  seedOpening: (caseId: string) => Promise<NativeIntentSeed>;
  seedReference: (caseId: string) => Promise<NativeIntentSeed>;
  seedMixedSuccessor: (caseId: string) => Promise<NativeMixedSuccessorSeed & Readonly<{ scenario?: MixedSuccessorScenario }>>;
  /** Absent => the A3 substitution / namespace cases HOLD (missing observation). */
  seedSubstitution?: (caseId?: string) => Promise<SubstitutionScenario>;
  seedNamespaceSwap?: (caseId?: string) => Promise<NamespaceSwapScenario>;
  /** Absent => a3-opening-swapped-mapping HOLDs (missing observation). */
  seedOpeningNamespaceSwap?: (caseId?: string) => Promise<OpeningNamespaceSwapScenario>;
}>;

export type NativeCaseHost = Readonly<{
  target: AuthorizedTarget;
  /** Separate SQL session (own connection) for counting and control. */
  openSession: (label: string) => Promise<NativeSql>;
  compose: (input: {
    scenarioId: string;
    barrier: FiniteBarrierController | null;
    /** swapped = deliberately exchanged valid descriptors under the same owned target. */
    variant: 'original' | 'swapped';
    /** Test-only decorator for the service's lockOpening (receives the REAL authority method). */
    lockOpening?: ComposeFixtureInput['lockOpening'];
    /** Test-only decorator over the whole service authority port (R12-07 immutable-binding negatives). */
    serviceAuthority?: ComposeFixtureInput['serviceAuthority'];
    /** Per-composition trusted actor override (race actors); never an operation argument. Defaults to the host actor. */
    actor?: ComposeFixtureInput['actor'];
  }) => ComposeFixtureResult;
  /** Actual loopback handler counts per storage scope. */
  originCounts: () => Promise<Readonly<Record<string, NativeOriginCounts>>>;
  seed: NativeSeedPort;
  /** Real origin ledger when the host owns one (part-c custody wiring); absent => body-terminal gating HOLDs. */
  ledger?: Pick<OriginLedger, 'retained' | 'compareBodyTerminal'>;
}>;

export const ROW_TABLES = [
  'fixture_intent',
  'fixture_operation',
  'library_opening_preparation',
  'library_reference_preparation',
  'library_budget_charge',
  'library_release',
  'library_root',
  'library_member_slot',
  'library_member_version',
] as const;

/**
 * Exact public ACK-loss categories, derived from the production path (NOT universally commit-unknown):
 * reserveOpeningPreparation / reserveAuthoredReference (ordinal 0) return the raw managed-transaction error, so the
 * suppressed ACK stays the DB category `db:commit-unknown`; issueConfirmed*Permit (ordinal 4) and settleVerified*Permit
 * (ordinal 6) catch it in `propagateTransactionError` (publication.ts / reference-releases.ts), which maps
 * DatabaseTransactionError(commit-unknown) to LibraryError('uncertain').
 */
export const NATIVE_ACK_LOSS_CODES = { reserve: 'db:commit-unknown', permit: 'uncertain', itemSettlement: 'uncertain' } as const;

const BUDGET = (key: string): NativeCaseBudget => ({
  budgetKey: key,
  caseDeadlineMs: 25_000,
  barrierDeadlineMs: 15_000,
});

/**
 * A required SQL row-count observation is unobserved or invalid (missing row, non-integer, negative, NaN, failed query).
 * Never PASS: the case/worker reports HOLD with the table name (`row-count-unobserved:<table>`).
 */
export class NativeRowCountHold extends Error {
  readonly code: string;
  constructor(table: string) { super(`row-count-unobserved:${table}`); this.name = 'NativeRowCountHold'; this.code = `row-count-unobserved:${table}`; }
}

/** Every ROW_TABLES entry must be present as an integer >= 0; the first deviating table names the HOLD. */
export function assertCompleteRowCounts(counts: Readonly<Record<string, unknown>>): Readonly<Record<string, number>> {
  for (const table of ROW_TABLES) {
    const v = Object.prototype.hasOwnProperty.call(counts, table) ? counts[table] : undefined;
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new NativeRowCountHold(table);
  }
  return counts as Readonly<Record<string, number>>;
}

export async function countRows(session: NativeSql): Promise<Readonly<Record<string, number>>> {
  const out: Record<string, unknown> = {};
  for (const table of ROW_TABLES) {
    const { rows } = await session.query(`SELECT count(*)::int AS n FROM ${table}`); // a failed query propagates (never PASS)
    const raw = rows.length === 1 ? rows[0]?.n : undefined;
    out[table] = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  }
  return assertCompleteRowCounts(out);
}

export async function originTotal(host: NativeCaseHost): Promise<number> {
  let total = 0;
  for (const c of Object.values(await host.originCounts())) total += c.get + c.head + c.put + c.other;
  return total;
}

function sumDiff(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): number {
  let d = 0;
  for (const k of Object.keys(a)) d += Math.abs((b[k] ?? 0) - (a[k] ?? 0));
  return d;
}

function controllerFor(caseId: string, route: NativeBarrierRoute): FiniteBarrierController {
  return createFiniteBarrierController({
    scenarioId: caseId,
    policyName: route.policyName,
    ordinal: route.ordinal,
    edge: route.edge,
    action: route.action,
  });
}

/**
 * Body-terminal comparison for the composition's selected invocation, derived from its ACTUAL origin
 * observations (selected = last GET send-start; cutoff = max start sequence seen in that scope).
 * undefined when the host has no ledger (caller must HOLD).
 */
export function bodyTerminalOf(host: NativeCaseHost, composed: ComposeFixtureResult): BodyTerminalComparison | undefined {
  const ledger = host.ledger;
  if (ledger === undefined) return undefined;
  const entry = ledger.retained().find((x) => x.composed === composed);
  if (entry === undefined) return { ok: false, reason: 'composition-not-registered' };
  const starts = composed.observations.origin.filter((e) => e.event === 'send-start');
  const gets = starts.filter((e) => e.method === 'GET');
  const selected = gets[gets.length - 1];
  if (selected === undefined) return { ok: false, reason: 'no-selected-get' };
  const cutoff = Math.max(...starts.filter((e) => e.scopeId === selected.scopeId).map((e) => e.sequence));
  return ledger.compareBodyTerminal({
    compositionId: entry.compositionId, scopeId: selected.scopeId, sequence: selected.sequence,
    requireTerminal: true, originSequenceCutoff: cutoff,
  });
}

/**
 * Run op under a pause barrier; whileHeld runs in the control session before release. When the route
 * requiresBodyTerminal, whileHeld runs ONLY if the ledger proves the selected GET reached its real
 * body-terminal event (never by counting starts); otherwise the control is skipped and bodyTerminal reports why.
 */
async function pausedRun<T>(
  caseId: string,
  route: NativeBarrierRoute,
  host: NativeCaseHost,
  op: (composed: ComposeFixtureResult) => Promise<T>,
  whileHeld: () => Promise<void>,
): Promise<{ result: T | undefined; error: unknown; composed: ComposeFixtureResult; bodyTerminal: BodyTerminalComparison | undefined }> {
  const controller = controllerFor(caseId, route);
  const composed = host.compose({ scenarioId: caseId, barrier: controller, variant: 'original' });
  const running = runFixtureInvocation(caseId, () => op(composed)).then(
    (result) => ({ result: result as T | undefined, error: undefined as unknown }),
    (error: unknown) => ({ result: undefined as T | undefined, error }),
  );
  await controller.arrived;
  let heldFailure: unknown;
  let bodyTerminal: BodyTerminalComparison | undefined;
  try {
    if (route.requiresBodyTerminal === true) {
      bodyTerminal = bodyTerminalOf(host, composed);
      if (bodyTerminal !== undefined && bodyTerminal.ok) await whileHeld();
    } else {
      await whileHeld();
    }
  } catch (error) {
    heldFailure = error;
  } finally {
    controller.release();
  }
  const settled = await running;
  controller.assertTriggered();
  if (heldFailure !== undefined) throw heldFailure;
  return { ...settled, composed, bodyTerminal };
}

/** Run op with a suppressed caller ACK after a real commit; returns the observed error code. */
export async function suppressedRun(
  caseId: string,
  route: NativeBarrierRoute,
  host: NativeCaseHost,
  op: (composed: ComposeFixtureResult) => Promise<unknown>,
): Promise<string> {
  const controller = controllerFor(caseId, route);
  const composed = host.compose({ scenarioId: caseId, barrier: controller, variant: 'original' });
  let code = 'no-error';
  try {
    await runFixtureInvocation(caseId, () => op(composed));
  } catch (error) {
    code =
      errorCode(error);
  }
  controller.assertTriggered();
  return code;
}


async function refusalOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'no-refusal';
  } catch (error) {
    return errorCode(error);
  }
}

/** Actual catch path: library = a LibraryError (a typed refusal), not an arbitrary TypeError/bug. */
async function refusalDetail(run: () => Promise<unknown>): Promise<Readonly<{ code: string; library: boolean }>> {
  try {
    await run();
    return { code: 'no-refusal', library: false };
  } catch (error) {
    return { code: errorCode(error), library: error instanceof LibraryError };
  }
}
const libraryRefused = (d: Readonly<{ code: string; library: boolean }>): boolean => d.library;
const keyOf = (o: Readonly<{ ownerId: string; intentId: UUID; key: NativeIntentSeed['key'] }>): NativeIntentSeed =>
  ({ ownerId: o.ownerId, intentId: o.intentId, key: o.key });

export function noTxOrigin(composed: ComposeFixtureResult): number {
  return composed.observations.originUnderTransaction.length + composed.observations.observerErrors.length;
}

/** Policy name is mandatory: there is no default (the old library.mutation default was wrong for opening/reference). */
export const r = (
  policyName: string,
  ordinal: number,
  edge: FixtureBarrierEdge,
  action: 'pause' | 'suppress-ack' = 'pause',
  requiresBodyTerminal = false,
): NativeBarrierRoute => ({ policyName, ordinal, edge, action, requiresBodyTerminal });
export const PREP = (kind: 'opening' | 'reference'): string => NATIVE_HISTORY_POLICIES[kind];

export const O = NATIVE_ORDINALS.firstPublic;
const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({
  id,
  description,
  expected,
});

export async function withSessions<T>(host: NativeCaseHost, run: (control: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try {
    return await run(control);
  } finally {
    await control.close();
  }
}

// ---------------------------------------------------------------- LIB-A2

/** Per-table row delta between two snapshots (scoped to the case action, not absolute). */
export function rowDeltas(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(a)) out[k] = (b[k] ?? 0) - (a[k] ?? 0);
  return out;
}
/** Per storage scope origin delta between two ledger snapshots (exact, not a global count). */
export function originDeltas(
  a: Readonly<Record<string, NativeOriginCounts>>, b: Readonly<Record<string, NativeOriginCounts>>,
): Readonly<{ total: number; byScope: Readonly<Record<string, number>> }> {
  const byScope: Record<string, number> = {};
  let total = 0;
  for (const [scope, now] of Object.entries(b)) {
    const was = a[scope] ?? { get: 0, head: 0, put: 0, other: 0 };
    const d = now.get - was.get + (now.head - was.head) + (now.put - was.put) + (now.other - was.other);
    byScope[scope] = d;
    total += d;
  }
  return { total, byScope };
}
const sumAbs = (d: Readonly<Record<string, number>>): number => Object.values(d).reduce((n, x) => n + Math.abs(x), 0);
const pathsOf = (entries: readonly unknown[]): string[] => entries.map((e) => String((e as { path?: string }).path));

type PagedRun = Readonly<{ pages: string[][]; terminated: boolean; descriptors: readonly unknown[] }>;
async function runPages(
  caseId: string,
  fetchPage: (continuation: unknown) => Promise<{ entries: readonly unknown[]; continuation: unknown }>,
): Promise<PagedRun> {
  const pages: string[][] = [];
  const descriptors: unknown[] = [];
  let cursor: unknown;
  for (let guard = 0; guard < 64; guard += 1) {
    const page = await runFixtureInvocation(caseId, () => fetchPage(cursor));
    pages.push(pathsOf(page.entries));
    descriptors.push(...page.entries);
    if (page.continuation === null) return { pages, terminated: true, descriptors };
    cursor = page.continuation;
  }
  return { pages, terminated: false, descriptors };
}
const chunk = (paths: readonly string[], limit: number): string[][] => {
  const out: string[][] = [];
  for (let i = 0; i < paths.length; i += limit) out.push(paths.slice(i, i + limit));
  return out;
};
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const byPathOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Exact grant rows/epochs (owner and publisher permission rows) as one canonical string. */
export async function grantSnapshot(control: NativeSql): Promise<string> {
  const owners = await control.query('SELECT id, enabled, epoch FROM fixture_owner ORDER BY id');
  const perms = await control.query('SELECT id, owner_id, enabled, epoch FROM fixture_publisher_permission ORDER BY id');
  return JSON.stringify({ owners: owners.rows, permissions: perms.rows });
}

const FIND_LITERAL = 'README';

const README = 'world/README.md';
type RootLike = Readonly<{ libraryId: unknown; rootId: unknown; digest: unknown; format: unknown }>;
const pickRoot = (r: RootLike | undefined): unknown => (r === undefined ? undefined : { libraryId: r.libraryId, rootId: r.rootId, digest: r.digest, format: r.format });
/** Canonical projection of a Shelf (story or reference) so expected and actual are compared as exact JSON. */
const pickShelf = (x: Record<string, unknown>): string => JSON.stringify({
  attachmentId: x.attachmentId, alias: x.alias, purpose: x.purpose, releaseId: x.releaseId, label: x.label, root: pickRoot(x.root as RootLike | undefined),
});
function expectedShelves(o: OpenedMission, w: AdmittedReference): string {
  const d = o.admitted.reserved.data;
  const att = d.attachments[0]!;
  return pickShelvesJson([
    { attachmentId: d.storyAttachmentId, alias: 'story', purpose: 'story', root: o.view.storyRoot },
    { attachmentId: att.attachmentId, alias: att.alias, purpose: att.purpose, releaseId: w.releaseId, label: w.label, root: w.root },
  ]);
}
type SqlMember = Readonly<{ slotId: string; versionId: string; documentId: string; revisionId: string; generation: string }>;
async function sqlMember(control: NativeSql, versionId: string): Promise<SqlMember | null> {
  const { rows } = await control.query(
    `SELECT s.id AS slot_id, v.id AS version_id, s.document_id AS document_id, v.revision_id AS revision_id, v.generation AS generation
       FROM library_member_version v JOIN library_member_slot s ON s.library_id = v.library_id AND s.id = v.slot_id WHERE v.id = $1::uuid`, [versionId]);
  const r = rows[0];
  if (rows.length !== 1 || r === undefined) return null;
  return { slotId: String(r.slot_id), versionId: String(r.version_id), documentId: String(r.document_id), revisionId: String(r.revision_id), generation: String(r.generation) };
}
const sameMember = (row: SqlMember | null, m: AdmittedMember): boolean =>
  row !== null && row.slotId === m.slotId && row.versionId === m.versionId && row.documentId === m.documentId
  && row.revisionId === m.revisionId && BigInt(row.generation) === BigInt(m.generation);
type DescLike = Readonly<{ path?: unknown; handle?: { attachmentId?: unknown; memberVersionId?: unknown }; revision?: { documentId?: unknown; revisionId?: unknown; generation?: unknown } }>;
const descriptorIs = (d: unknown, m: AdmittedMember, attachmentId: string): boolean => {
  const x = d as DescLike | undefined;
  return x !== undefined && x.path === m.path && x.handle?.attachmentId === attachmentId && x.handle?.memberVersionId === m.versionId
    && x.revision?.documentId === m.documentId && x.revision?.revisionId === m.revisionId && String(x.revision?.generation) === m.generation;
};
/** Explicit content read; a typed refusal is reported as error:<code> so the body oracle FAILs instead of throwing. */
async function contentRead(caseId: string, read: () => Promise<unknown>): Promise<Readonly<{ text: string; desc: unknown }>> {
  try {
    const r = (await runFixtureInvocation(caseId, read)) as { slice?: { text?: unknown }; descriptor?: unknown };
    return { text: String(r.slice?.text), desc: r.descriptor };
  } catch (error) {
    return { text: `error:${errorCode(error)}`, desc: undefined };
  }
}

async function executeHistorical(host: NativeCaseHost): Promise<NativeObservations> {
  const caseId = 'a2-historical-asof-filter-cursor';
  return withSessions(host, async (control) => {
    const seed = await host.seed.seedHistory(caseId);
    const sc = seed.scenario;
    if (sc === undefined) return {};
    const composedA = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    const composedB = host.compose({ scenarioId: `${caseId}-b`, barrier: null, variant: 'original' });
    const missionA = composedA.service.mission({ scope: seed.scope, view: seed.oldView as never });
    const missionB = composedB.service.mission({ scope: sc.b.scope, view: sc.w2View as never });
    // ---- DISCOVERY (listShelves/browse/find): scoped zero-origin delta, measured on its own.
    const rowsBefore = await countRows(control);
    const originBefore = await host.originCounts();
    const shelvesA = await runFixtureInvocation(caseId, () => missionA.listShelves() as Promise<readonly unknown[]>);
    const shelvesB = await runFixtureInvocation(`${caseId}-b`, () => missionB.listShelves() as Promise<readonly unknown[]>);
    const base = { attachmentId: seed.attachmentId, prefix: seed.filterPrefix, limit: seed.limit };
    // browse = empty query (no query field); find = explicit NONBLANK literal.
    const browse = await runPages(caseId, (c) =>
      missionA.browse({ ...base, ...(c === undefined ? {} : { continuation: c as never }) } as never) as never);
    const find = await runPages(caseId, (c) =>
      missionA.find({ ...base, query: FIND_LITERAL, ...(c === undefined ? {} : { continuation: c as never }) } as never) as never);
    const bBrowse = await runPages(`${caseId}-b`, (c) =>
      missionB.browse({ attachmentId: sc.w2AttachmentId, prefix: seed.filterPrefix, limit: 32, ...(c === undefined ? {} : { continuation: c as never }) } as never) as never);
    const rowD = rowDeltas(rowsBefore, await countRows(control));
    const discovery = originDeltas(originBefore, await host.originCounts());
    // ---- retained identities (SQL readback) and the actual README descriptors
    const w1Paths = sc.w1.members.map((m) => m.path).filter((p) => p.startsWith(seed.filterPrefix)).sort(byPathOrder);
    const w2Paths = [...w1Paths, ...sc.w2.delta.added.map((m) => m.path)].filter((p) => p.startsWith(seed.filterPrefix)).sort(byPathOrder);
    const expectedFind = chunk(w1Paths.filter((p) => p.includes(FIND_LITERAL)), seed.limit);
    const flat = (p: PagedRun): string[] => p.pages.flat();
    const m1 = sc.w1.members.find((m) => m.path === README);
    const m2 = sc.w2.members.find((m) => m.path === README);
    if (m1 === undefined || m2 === undefined) return {};
    const dA = browse.descriptors.find((d) => (d as DescLike).path === README);
    const dB = bBrowse.descriptors.find((d) => (d as DescLike).path === README);
    const rowA = await sqlMember(control, m1.versionId);
    const rowB = await sqlMember(control, m2.versionId);
    // ---- explicit CONTENT reads (may send origin GETs): separate scoped origin delta.
    const contentBefore = await host.originCounts();
    const aRead = await contentRead(caseId, () => missionA.read({ handle: (dA as DescLike | undefined)?.handle as never, offset: 0, length: 64 }) as never);
    const bRead = await contentRead(`${caseId}-b`, () => missionB.read({ handle: (dB as DescLike | undefined)?.handle as never, offset: 0, length: 64 }) as never);
    const content = originDeltas(contentBefore, await host.originCounts());
    return {
      pagesMatchExpected: sameJson(browse.pages, seed.expectedFilteredPages),
      findPagesMatchExpected: sameJson(find.pages, expectedFind),
      browseTerminated: browse.terminated,
      findTerminated: find.terminated,
      pageSizesWithinLimit: [...browse.pages, ...find.pages].every((p) => p.length <= seed.limit),
      aListsOnlyW1Paths: sameJson(flat(browse), w1Paths),
      bListsW2Paths: sameJson(flat(bBrowse), w2Paths),
      aShelvesExact: pickShelvesJson(shelvesA) === expectedShelves(sc.a, sc.w1),
      bShelvesExact: pickShelvesJson(shelvesB) === expectedShelves(sc.b, sc.w2),
      aShelvesActual: pickShelvesJson(shelvesA),
      bShelvesActual: pickShelvesJson(shelvesB),
      aShelfAttachmentIsSeed: sc.a.admitted.reserved.data.attachments[0]!.attachmentId === seed.attachmentId,
      aReadmeHandleIsSeedHandle: sameJson((dA as DescLike | undefined)?.handle, seed.readHandle),
      aReadmeDescriptorExact: descriptorIs(dA, m1, seed.attachmentId) && sameMember(rowA, m1),
      bReadmeDescriptorExact: descriptorIs(dB, m2, sc.w2AttachmentId) && sameMember(rowB, m2),
      readmeRevisedNotCopied: m1.slotId === m2.slotId && m1.documentId === m2.documentId && m1.versionId !== m2.versionId
        && m1.revisionId !== m2.revisionId && BigInt(m2.generation) === BigInt(m1.generation) + 1n,
      aReadBody: aRead.text,
      bReadBody: bRead.text,
      aReadDescriptorExact: descriptorIs(aRead.desc, m1, seed.attachmentId),
      bReadDescriptorExact: descriptorIs(bRead.desc, m2, sc.w2AttachmentId),
      pageCount: browse.pages.length,
      pagesActual: JSON.stringify(browse.pages),
      findPagesActual: JSON.stringify(find.pages),
      rowDelta: sumAbs(rowD),
      rowDeltaActual: JSON.stringify(rowD),
      originOnDiscovery: discovery.total,
      originDeltaByScope: JSON.stringify(discovery.byScope),
      originOnContentRead: content.total,
      contentOriginDeltaByScope: JSON.stringify(content.byScope),
      originUnderTransaction: noTxOrigin(composedA) + noTxOrigin(composedB),
    };
  });
}
const pickShelvesJson = (shelves: readonly unknown[]): string => JSON.stringify(shelves.map((x) => JSON.parse(pickShelf(x as Record<string, unknown>))));

async function executeScopeDenial(host: NativeCaseHost): Promise<NativeObservations> {
  const caseId = 'a2-scope-denial-zero-origin';
  return withSessions(host, async (control) => {
    const seed = await host.seed.seedHistory(caseId);
    const sc = seed.scenario;
    if (sc === undefined) return {};
    const composedB = host.compose({ scenarioId: `${caseId}-b`, barrier: null, variant: 'original' });
    const composedA = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    // Positive FIRST: B's own handle through B's own W2-bound view is authorized.
    const bRead = await refusalOf(() => runFixtureInvocation(`${caseId}-b`, () =>
      composedB.service.mission({ scope: sc.b.scope, view: sc.w2View as never }).read({ handle: seed.foreignHandle as never, offset: 0, length: 16 })));
    const missionA = composedA.service.mission({ scope: seed.scope, view: seed.oldView as never });
    const rowsBefore = await countRows(control);
    const originBefore = await host.originCounts();
    const refused = await refusalDetail(() =>
      runFixtureInvocation(caseId, () => missionA.read({ handle: seed.foreignHandle as never, offset: 0, length: 16 })));
    const code = refused.code;
    const rowD = rowDeltas(rowsBefore, await countRows(control));
    const originD = originDeltas(originBefore, await host.originCounts());
    return {
      bPositiveReadAuthorized: bRead === 'no-refusal',
      refusalCode: code,
      refusalIsLibraryError: libraryRefused(refused),
      originDelta: originD.total,
      originDeltaByScope: JSON.stringify(originD.byScope),
      rowDelta: sumAbs(rowD),
      originUnderTransaction: noTxOrigin(composedA),
    };
  });
}

type GrantRow = Readonly<{ state: string; epoch: number }>;
async function grantRow(control: NativeSql, setId: string, attachmentId: string): Promise<GrantRow | null> {
  const { rows } = await control.query(
    'SELECT state, epoch FROM library_attachment_grant WHERE set_id = $1::uuid AND attachment_id = $2::uuid', [setId, attachmentId]);
  const r = rows[0];
  return rows.length === 1 && r !== undefined ? { state: String(r.state), epoch: Number(r.epoch) } : null;
}
async function ownerRow(control: NativeSql, ownerId: string): Promise<string> {
  const { rows } = await control.query('SELECT enabled, epoch FROM fixture_owner WHERE id = $1', [ownerId]);
  const r = rows[0];
  return rows.length === 1 && r !== undefined ? JSON.stringify({ enabled: r.enabled, epoch: Number(r.epoch) }) : 'missing';
}
const contentOf = (r: unknown): string => {
  const x = r as { descriptor?: unknown; slice?: unknown; sliceSha256?: unknown };
  return JSON.stringify({ descriptor: x.descriptor, slice: x.slice, sliceSha256: x.sliceSha256 });
};

function readRevokeCase(
  caseId: string,
  edge: FixtureBarrierEdge,
): (host: NativeCaseHost) => Promise<NativeObservations> {
  return (host) =>
    withSessions(host, async (control) => {
      const seed = await host.seed.seedHistory(caseId);
      const setId = (seed.oldView as KnowledgeView).attachments.id;
      const ownerId = seed.scope.ownerId;
      const input = { handle: seed.readHandle as never, offset: 0, length: 16 };
      const readWith = (c: ComposeFixtureResult): Promise<unknown> =>
        c.service.mission({ scope: seed.scope, view: seed.oldView as never }).read(input);
      // Original authorization is positive FIRST (own tagged invocation, no barrier); its exact content is the reference.
      const positive = host.compose({ scenarioId: `${caseId}-positive`, barrier: null, variant: 'original' });
      let positiveCode = 'no-refusal';
      let positiveContent: string | undefined;
      try {
        positiveContent = contentOf(await runFixtureInvocation(`${caseId}-positive`, () => readWith(positive)));
      } catch (error) { positiveCode = errorCode(error); }
      const grantsBefore = await grantSnapshot(control);
      const grantBefore = await grantRow(control, setId, seed.attachmentId);
      const ownerBefore = await ownerRow(control, ownerId);
      const originBefore = await host.originCounts();
      const route = r(NATIVE_HISTORY_POLICIES.read, NATIVE_ORDINALS.read.finalRead, edge, 'pause', true);
      let controlRan = false;
      let originAtHold = -1;
      let receipt: RevokeReceipt | undefined;
      const run = await pausedRun(caseId, route, host, readWith, async () => {
        originAtHold = originDeltas(originBefore, await host.originCounts()).total;
        // The ACTUAL service.reference.revokeAttachment caller tx (not the owner disable), committing at the barrier edge.
        receipt = await seed.revokeReadAuthority();
        controlRan = true;
      });
      const grantsAfter = await grantSnapshot(control);
      const grantAfter = await grantRow(control, setId, seed.attachmentId);
      const ownerAfter = await ownerRow(control, ownerId);
      const later = host.compose({ scenarioId: `${caseId}-later`, barrier: null, variant: 'original' });
      const laterRefusal = await refusalDetail(() => runFixtureInvocation(`${caseId}-later`, () => readWith(later)));
      const returned = receipt?.returned;
      const out: Record<string, NativeObservation> = {
        originalAuthorizationPositive: positiveCode === 'no-refusal',
        originAtHoldIsActualRead: originAtHold >= 1,
        controlCommittedAtBarrier: controlRan,
        grantActiveBefore: grantBefore?.state === 'active',
        grantRevokedAfter: grantAfter?.state === 'revoked',
        grantEpochPlusOne: grantBefore !== null && grantAfter !== null && grantAfter.epoch === grantBefore.epoch + 1,
        captureEpochFromSql: receipt !== undefined && grantBefore !== null && receipt.expectedEpoch === grantBefore.epoch,
        revokeCallerReceiptExact: receipt !== undefined && grantBefore !== null && receipt.setId === setId
          && receipt.attachmentId === seed.attachmentId && returned?.attachmentId === seed.attachmentId
          && returned?.state === 'revoked' && returned?.epoch === grantBefore.epoch + 1,
        ownerAuthorizationUnchanged: ownerBefore !== 'missing' && ownerBefore === ownerAfter,
        grantSnapshotUnchanged: grantsBefore === grantsAfter,
        grantBeforeActual: JSON.stringify(grantBefore),
        grantAfterActual: JSON.stringify(grantAfter),
        ownerBeforeActual: ownerBefore,
        ownerAfterActual: ownerAfter,
        returnedContent: run.result !== undefined,
        contentMatchesPositive: run.result !== undefined && positiveContent !== undefined && contentOf(run.result) === positiveContent,
        refusalCode: run.error === undefined ? 'none' : errorCode(run.error),
        laterReadRefused: laterRefusal.code !== 'no-refusal',
        laterRefusalCode: laterRefusal.code,
        originUnderTransaction: noTxOrigin(run.composed),
      };
      // Absent (HOLD) when no ledger exists; false/mismatch (FAIL) when the ledger denies the body terminal.
      if (run.bodyTerminal !== undefined) {
        out.bodyTerminalObserved = run.bodyTerminal.ok;
        out.bodyTerminalReason = run.bodyTerminal.reason;
      }
      return out;
    });
}

// ---------------------------------------------------------------- LIB-A3

export function prepareOf(kind: 'opening' | 'reference') {
  return (c: ComposeFixtureResult, s: NativeIntentSeed): Promise<unknown> =>
    kind === 'opening' ? c.service.publication.prepareOpening(s.intentId) : c.service.reference.prepareReference(s.intentId);
}

type Admitted = Readonly<{ replay?: boolean; stage: Readonly<{ id: unknown; fence: unknown }> }>;

async function admitKind(kind: 'opening' | 'reference', composed: ComposeFixtureResult, seed: NativeIntentSeed, prepared: unknown): Promise<Admitted> {
  return composed.database.transaction(nativeWritePolicy('library.fixture-admit'), (tx): Promise<unknown> =>
    kind === 'opening'
      ? admitFixtureOpening(tx, composed.service, { ownerId: seed.ownerId as never, intentId: seed.intentId, prepared: prepared as never })
      : admitFixtureReference(tx, composed.service, { ownerId: seed.ownerId as never, intentId: seed.intentId, prepared: prepared as never }),
  ) as unknown as Promise<Admitted>;
}

function reserveBeforeOrigin(kind: 'opening' | 'reference', caseId: string) {
  const prepTable = kind === 'opening' ? 'library_opening_preparation' : 'library_reference_preparation';
  return (host: NativeCaseHost) =>
    withSessions(host, async (control) => {
      const seed = await (kind === 'opening' ? host.seed.seedOpening(caseId) : host.seed.seedReference(caseId));
      const base = await countRows(control);
      const originBefore = await originTotal(host);
      let atHold: Record<string, number> = {};
      let originAtHold = -1;
      let reserveRun: Awaited<ReturnType<typeof pausedRun>> | undefined;
      reserveRun = await pausedRun(caseId, r(PREP(kind), O.permit, 'before'), host, (c) => prepareOf(kind)(c, seed), async () => {
        atHold = { ...(await countRows(control)) };
        originAtHold = (await originTotal(host)) - originBefore;
      });
      return {
        preparationRowsAtPermit: (atHold[prepTable] ?? -1) - (base[prepTable] ?? 0),
        chargeRowsAtPermit: (atHold.library_budget_charge ?? -1) - (base.library_budget_charge ?? 0),
        originAtPermit: originAtHold,
        originUnderTransaction: reserveRun === undefined ? -1 : noTxOrigin(reserveRun.composed),
      };
    });
}

/**
 * R12-05: the partial restart of A3 is a STOPPED-HOLDER custody sequence (first worker -> observed exit -> fresh recovery
 * worker), never a same-process restart. `execute` of these two cases is deliberately unable to prove anything: it
 * observes nothing, so a direct (single-process) run is HOLD missing-discriminator, never PASS.
 */
const partialRestart = (_kind: 'opening' | 'reference', _caseId: string) => (_host: NativeCaseHost): Promise<NativeObservations> =>
  Promise.resolve({});

/** A custody check that could not be satisfied (caller maps it to the journey's NativeCustodyHold; no effect happened). */
export class NativeRestartHold extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'NativeRestartHold'; this.code = code; }
}

export type NativeRestartDraft = Readonly<{ key: string; namespace: string; sqlStateDigest: string; originDelta: number }>;
export type NativeRestartCheckpoint = Readonly<{ selection: Readonly<{ kind: string; id: string }>; key: string; namespace: string; sqlStateDigest: string; originDelta: number }>;
export type NativeRestartRecovery = Readonly<{ receipt: NativeCaseReceipt; ledger: Readonly<{ originDelta: number; permitDelta: number }> }>;
export type NativeRestartPorts = Readonly<{
  first: (host: NativeCaseHost) => Promise<NativeRestartDraft>;
  recover: (host: NativeCaseHost, checkpoint: NativeRestartCheckpoint) => Promise<NativeRestartRecovery>;
}>;

export const KEY_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{64})$/;
const HEX64 = /^[0-9a-f]{64}$/;

type PermitAttempt = Readonly<{ attemptNumber?: unknown; attemptId?: unknown; executorId?: unknown; permitId?: unknown; state?: unknown; confirmedRef?: Readonly<{ documentId?: unknown; revisionId?: unknown; generation?: unknown }> }>;
export type PermitSlotView = Readonly<{ originalItemId?: unknown; attemptCount?: unknown; attempts: readonly PermitAttempt[] }>;
export type RetainedCapture = Readonly<{
  originalId: string; expectedRequestDigest: string; key: string; namespace: string; sqlStateDigest: string; status: string;
  slots: readonly PermitSlotView[]; verifiedReceiptDigest: string | null; chargeRows: ReadonlyMap<string, string>;
}>;

export function parsePermitSlots(text: unknown): readonly PermitSlotView[] {
  if (typeof text !== 'string') throw new NativeRestartHold('permit-state-absent');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new NativeRestartHold('permit-state-malformed'); }
  if (!Array.isArray(raw) || raw.length === 0) throw new NativeRestartHold('permit-state-malformed');
  for (const slot of raw) {
    if (typeof slot !== 'object' || slot === null || !Array.isArray((slot as { attempts?: unknown }).attempts)) throw new NativeRestartHold('permit-state-malformed');
  }
  return raw as PermitSlotView[];
}

/** Latest attempt iff it is verified with a well-formed confirmed revision whose documentId is the slot's own item. */
export function verifiedAttemptOf(slot: PermitSlotView): PermitAttempt | undefined {
  const a = slot.attempts[slot.attempts.length - 1];
  const c = a?.confirmedRef;
  if (a === undefined || a.state !== 'verified' || c === undefined) return undefined;
  if (typeof c.documentId !== 'string' || c.documentId !== slot.originalItemId) return undefined;
  if (typeof c.revisionId !== 'string' || !HEX64.test(c.revisionId)) return undefined;
  if (typeof c.generation !== 'number' || !Number.isSafeInteger(c.generation) || c.generation < 0) return undefined;
  return a;
}

/** Partial-restart checkpoint shape: first item verified with exact attempt history, every remaining slot untouched. */
export function assertFirstItemVerified(slots: readonly PermitSlotView[]): void {
  if (slots.length < 2) throw new NativeRestartHold('permit-state-not-partial');
  const first = slots[0]!;
  if (verifiedAttemptOf(first) === undefined) throw new NativeRestartHold('first-item-not-verified');
  if (typeof first.attemptCount !== 'number' || first.attemptCount !== first.attempts.length) throw new NativeRestartHold('first-item-attempt-history-invalid');
  for (const a of first.attempts) {
    if (typeof a.attemptId !== 'string' || typeof a.permitId !== 'string' || typeof a.state !== 'string') throw new NativeRestartHold('first-item-attempt-history-invalid');
  }
  for (const slot of slots.slice(1)) {
    if (slot.attempts.length !== 0) throw new NativeRestartHold('remaining-slots-not-pristine');
  }
}

/**
 * Reads the retained intent + preparation (+ charges, counts) from SQL and derives the exact original key, the namespace
 * and the SQL state digest FROM THOSE ROWS. `originalId` only selects the row; every returned field is a row value.
 */
export async function readRetainedCapture(control: NativeSql, kind: 'opening' | 'reference', originalId: string): Promise<RetainedCapture> {
  const table = kind === 'opening' ? 'library_opening_preparation' : 'library_reference_preparation';
  // src/persistence/schema.ts: the OPENING preparation retains its receipt digest in verified_preparation_digest, the REFERENCE one in verified_receipt_digest.
  const retainedColumn = kind === 'opening' ? 'verified_preparation_digest' : 'verified_receipt_digest';
  const prep = (await control.query(
    `SELECT p.id::text AS id, p.request_digest AS request_digest, p.scope_id::text AS scope_id, p.namespace_digest AS namespace_digest, p.budget_id::text AS budget_id, p.status AS status, p.permit_state::text AS permit_state_text, p.${retainedColumn} AS retained_receipt_digest, to_jsonb(p)::text AS row_json FROM ${table} p WHERE p.id = $1::uuid`,
    [originalId])).rows;
  if (prep.length !== 1) throw new NativeRestartHold('retained-preparation-absent');
  const intent = (await control.query(
    `SELECT i.id::text AS id, i.kind AS kind, i.request_digest AS request_digest, to_jsonb(i)::text AS row_json FROM fixture_intent i WHERE i.id = $1::uuid`,
    [originalId])).rows;
  if (intent.length !== 1) throw new NativeRestartHold('retained-intent-absent');
  const p = prep[0]!;
  const i = intent[0]!;
  const id = String(p.id);
  const digest = String(p.request_digest);
  if (id !== originalId || String(i.id) !== id) throw new NativeRestartHold('capture-id-mismatch');
  if (String(i.kind) !== kind || String(i.request_digest) !== digest) throw new NativeRestartHold('capture-intent-mismatch');
  if (!HEX64.test(digest) || !HEX64.test(String(p.namespace_digest))) throw new NativeRestartHold('capture-digest-malformed');
  const charges = (await control.query(
    `SELECT to_jsonb(c)::text AS row_json FROM library_budget_charge c WHERE c.budget_id = $1::uuid ORDER BY c.id`, [String(p.budget_id)])).rows;
  const counts = await countRows(control);
  const slots = parsePermitSlots(p.permit_state_text);
  const permitText = String(p.permit_state_text);
  const chargeRows = new Map<string, string>();
  for (const c of charges) {
    let cid: unknown;
    try { cid = (JSON.parse(String(c.row_json)) as { id?: unknown }).id; } catch { cid = undefined; }
    if (typeof cid !== 'string') throw new NativeRestartHold('charge-row-malformed');
    chargeRows.set(cid, String(c.row_json));
  }
  const sqlStateDigest = createHash('sha256').update(JSON.stringify({
    prep: String(p.row_json), intent: String(i.row_json), charges: charges.map((c) => String(c.row_json)), counts,
    permit: createHash('sha256').update(permitText).digest('hex'),
    firstItemPermit: createHash('sha256').update(JSON.stringify(slots[0])).digest('hex'),
  })).digest('hex');
  return {
    originalId: id, expectedRequestDigest: digest, key: `${id}:${digest}`, namespace: `${String(p.scope_id)}:${String(p.namespace_digest)}`,
    sqlStateDigest, status: String(p.status), slots,
    verifiedReceiptDigest: p.retained_receipt_digest === null || p.retained_receipt_digest === undefined ? null : String(p.retained_receipt_digest), chargeRows,
  };
}

const restartPorts = (kind: 'opening' | 'reference', caseId: string): NativeRestartPorts => ({
  first: (host) => withSessions(host, async (control) => {
    const seed = await (kind === 'opening' ? host.seed.seedOpening(caseId) : host.seed.seedReference(caseId));
    const originBefore = await originTotal(host);
    const ack = await suppressedRun(caseId, r(PREP(kind), O.itemSettlement, 'after-commit', 'suppress-ack'), host, (c) => prepareOf(kind)(c, seed));
    if (ack !== NATIVE_ACK_LOSS_CODES.itemSettlement) throw new NativeRestartHold('first-ack-not-suppressed');
    const originDelta = (await originTotal(host)) - originBefore;
    if (!Number.isSafeInteger(originDelta) || originDelta < 1) throw new NativeRestartHold('first-origin-not-observed');
    const cap = await readRetainedCapture(control, kind, seed.key.originalId);
    if (cap.originalId !== seed.key.originalId || cap.expectedRequestDigest !== seed.key.expectedRequestDigest) throw new NativeRestartHold('seed-key-capture-mismatch');
    assertFirstItemVerified(cap.slots);
    return { key: cap.key, namespace: cap.namespace, sqlStateDigest: cap.sqlStateDigest, originDelta };
  }),
  recover: (host, checkpoint) => withSessions(host, async (control) => {
    // 1. verification BEFORE any effect (reads only): the SQL rows, not the checkpoint, define the key and namespace.
    if (checkpoint.selection.id !== caseId) throw new NativeRestartHold('checkpoint-selection-mismatch');
    const m = KEY_RE.exec(checkpoint.key);
    if (m === null) throw new NativeRestartHold('checkpoint-key-malformed');
    const cap = await readRetainedCapture(control, kind, m[1]!);
    if (cap.key !== checkpoint.key) throw new NativeRestartHold('checkpoint-key-mismatch');
    if (cap.namespace !== checkpoint.namespace) throw new NativeRestartHold('checkpoint-namespace-mismatch');
    if (cap.sqlStateDigest !== checkpoint.sqlStateDigest) throw new NativeRestartHold('checkpoint-state-mismatch');
    try { assertFirstItemVerified(cap.slots); } catch (e) { throw new NativeRestartHold(`checkpoint-${(e as NativeRestartHold).code}`); }
    const def = NATIVE_HISTORY_CASES.find((c) => c.id === caseId)!;
    const before = await countRows(control);
    const originBefore = await originTotal(host);
    // 2. exact recovery of the SQL-reconstructed key (no seed, no reset, no new intent/budget/owner).
    const sqlKey = { originalId: cap.originalId, expectedRequestDigest: cap.expectedRequestDigest };
    const restart = host.compose({ scenarioId: `${caseId}-restart`, barrier: null, variant: 'original' });
    let failure: unknown;
    let recovered: unknown;
    try {
      recovered = await runFixtureInvocation<unknown>(`${caseId}-restart`, () =>
        kind === 'opening' ? restart.service.recovery.recoverOpening(sqlKey as never) : restart.service.recovery.recoverReference(sqlKey as never),
      );
    } catch (error) { failure = error; }
    const after = await countRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const table = kind === 'opening' ? 'library_opening_preparation' : 'library_reference_preparation';
    const finalCap = failure === undefined ? await readRetainedCapture(control, kind, cap.originalId) : undefined;
    const fin = finalCap?.slots;
    const first0 = cap.slots[0]!;
    const v0 = verifiedAttemptOf(first0)!;
    const finFirst = fin?.[0];
    const finV0 = finFirst === undefined ? undefined : verifiedAttemptOf(finFirst);
    const changed: number[] = [];
    let permitDelta = 0;
    if (fin !== undefined) {
      for (let k = 0; k < Math.max(fin.length, cap.slots.length); k += 1) {
        if (JSON.stringify(fin[k]) !== JSON.stringify(cap.slots[k])) changed.push(k);
        permitDelta += Math.max(0, (fin[k]?.attempts.length ?? 0) - (cap.slots[k]?.attempts.length ?? 0));
      }
    }
    const rec = recovered as { id?: unknown; digest?: unknown } | undefined;
    const sameCharges = finalCap !== undefined && finalCap.chargeRows.size === cap.chargeRows.size
      && [...cap.chargeRows].every(([id, row]) => finalCap.chargeRows.get(id) === row);
    const observed: NativeObservations = {
      firstItemSettledBeforeStop: verifiedAttemptOf(first0) !== undefined,
      firstWorkerOriginObserved: checkpoint.originDelta >= 1,
      sqlCaptureMatchesCheckpoint: true,
      recoveredOriginalIds: rec?.id === cap.originalId && finalCap?.originalId === cap.originalId,
      receiptDigestExact: typeof rec?.digest === 'string' && HEX64.test(rec.digest) && finalCap?.verifiedReceiptDigest === rec.digest,
      firstItemRevisionUnchanged: finV0 !== undefined && JSON.stringify(finV0.confirmedRef) === JSON.stringify(v0.confirmedRef),
      firstItemAttemptHistoryUnchanged: finFirst !== undefined && finFirst.attemptCount === first0.attemptCount && JSON.stringify(finFirst.attempts) === JSON.stringify(first0.attempts),
      remainingSlotsAllVerified: fin !== undefined && fin.length === cap.slots.length && fin.slice(1).every((x) => verifiedAttemptOf(x) !== undefined),
      permitTransitionsOnlyRemaining: fin !== undefined && changed.join(',') === cap.slots.slice(1).map((_, k) => k + 1).join(','),
      permitSlotsChanged: changed.join(','),
      preparationRowsStable: after[table] === before[table],
      chargeRowsStable: after.library_budget_charge === before.library_budget_charge,
      chargeRowsExactlyConserved: sameCharges,
      intentRowsStable: after.fixture_intent === before.fixture_intent,
      preparationVerifiedAfterRecovery: finalCap?.status === 'verified',
      originUnderTransaction: noTxOrigin(restart),
      firstWorkerOriginDelta: checkpoint.originDelta,
      recoveryWorkerOriginDelta: originDelta,
    };
    const receipt = evaluateNativeCase(def, observed, failure);
    return { receipt, ledger: { originDelta, permitDelta } };
  }),
});

export type StoppedHolderRecoveryContext = Readonly<{
  host: NativeCaseHost; control: NativeSql; kind: 'opening' | 'reference'; checkpoint: NativeRestartCheckpoint;
  cap: RetainedCapture; finalCap: RetainedCapture | undefined; recovered: unknown; failure: unknown;
  before: Readonly<Record<string, number>>; after: Readonly<Record<string, number>>; originDelta: number; noTxOrigin: number;
}>;
/** Family-specific part of a stopped-holder custody: where worker A stops, what retained shape it must leave, and how worker B's result is judged. */
export type StoppedHolderSpec = Readonly<{
  route: NativeBarrierRoute; ackCode: string;
  /** Throws NativeRestartHold when the retained slots are not the exact expected stopped shape. */
  assertRetained: (slots: readonly PermitSlotView[]) => void;
  /** true => worker A must observe zero origin dispatch (stop strictly before the selected origin). */
  originMustBeZero: boolean;
  evaluate: (ctx: StoppedHolderRecoveryContext) => Promise<NativeRestartRecovery>;
}>;

/**
 * Same supervised structure as the A3 restart ports (worker A -> checkpoint from SQL-read key -> exit; worker B verifies the exact
 * checkpoint against retained SQL BEFORE recovery, recovers through the public facade with the SQL key; no reseed/reset), but the stopped
 * shape and the receipt evaluator are supplied by the caller (capacity worst-shape families).
 */
export const stoppedHolderPorts = (kind: 'opening' | 'reference', caseId: string, spec: StoppedHolderSpec): NativeRestartPorts => ({
  first: (host) => withSessions(host, async (control) => {
    const seed = await (kind === 'opening' ? host.seed.seedOpening(caseId) : host.seed.seedReference(caseId));
    const originBefore = await originTotal(host);
    const ack = await suppressedRun(caseId, spec.route, host, (c) => prepareOf(kind)(c, seed));
    if (ack !== spec.ackCode) throw new NativeRestartHold('first-ack-not-suppressed');
    const originDelta = (await originTotal(host)) - originBefore;
    if (!Number.isSafeInteger(originDelta) || originDelta < 0) throw new NativeRestartHold('first-origin-not-observed');
    if (spec.originMustBeZero && originDelta !== 0) throw new NativeRestartHold('first-origin-dispatched-early');
    const cap = await readRetainedCapture(control, kind, seed.key.originalId);
    if (cap.originalId !== seed.key.originalId || cap.expectedRequestDigest !== seed.key.expectedRequestDigest) throw new NativeRestartHold('seed-key-capture-mismatch');
    spec.assertRetained(cap.slots);
    return { key: cap.key, namespace: cap.namespace, sqlStateDigest: cap.sqlStateDigest, originDelta };
  }),
  recover: (host, checkpoint) => withSessions(host, async (control) => {
    if (checkpoint.selection.id !== caseId) throw new NativeRestartHold('checkpoint-selection-mismatch');
    const m = KEY_RE.exec(checkpoint.key);
    if (m === null) throw new NativeRestartHold('checkpoint-key-malformed');
    const cap = await readRetainedCapture(control, kind, m[1]!);
    if (cap.key !== checkpoint.key) throw new NativeRestartHold('checkpoint-key-mismatch');
    if (cap.namespace !== checkpoint.namespace) throw new NativeRestartHold('checkpoint-namespace-mismatch');
    if (cap.sqlStateDigest !== checkpoint.sqlStateDigest) throw new NativeRestartHold('checkpoint-state-mismatch');
    try { spec.assertRetained(cap.slots); } catch (e) { throw new NativeRestartHold(`checkpoint-${(e as NativeRestartHold).code}`); }
    const before = await countRows(control);
    const originBefore = await originTotal(host);
    const sqlKey = { originalId: cap.originalId, expectedRequestDigest: cap.expectedRequestDigest };
    const restart = host.compose({ scenarioId: `${caseId}-restart`, barrier: null, variant: 'original' });
    let failure: unknown;
    let recovered: unknown;
    try {
      recovered = await runFixtureInvocation<unknown>(`${caseId}-restart`, () =>
        kind === 'opening' ? restart.service.recovery.recoverOpening(sqlKey as never) : restart.service.recovery.recoverReference(sqlKey as never));
    } catch (error) { failure = error; }
    const after = await countRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const finalCap = failure === undefined ? await readRetainedCapture(control, kind, cap.originalId) : undefined;
    return spec.evaluate({ host, control, kind, checkpoint, cap, finalCap, recovered, failure, before, after, originDelta, noTxOrigin: noTxOrigin(restart) });
  }),
});

/** Real custody ports for exactly the two partial-restart cases; undefined for every other case id. */
export function nativeRestartPortsOf(caseId: string): NativeRestartPorts | undefined {
  if (caseId === 'a3-opening-partial-restart') return restartPorts('opening', caseId);
  if (caseId === 'a3-reference-partial-restart') return restartPorts('reference', caseId);
  return undefined;
}

async function executeLostReserveAck(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-lost-reserve-ack';
    const seed = await host.seed.seedOpening(caseId);
    const baseRows = await countRows(control);
    const originBeforeLoss = await originTotal(host);
    const code = await suppressedRun(caseId, r(NATIVE_HISTORY_POLICIES.opening, O.reserve, 'after-commit', 'suppress-ack'), host, (c) => prepareOf('opening')(c, seed));
    const afterLoss = await countRows(control);
    const originAfterLoss = (await originTotal(host)) - originBeforeLoss;
    const retry = host.compose({ scenarioId: `${caseId}-retry`, barrier: null, variant: 'original' });
    await runFixtureInvocation(`${caseId}-retry`, () => prepareOf('opening')(retry, seed));
    const afterRetry = await countRows(control);
    return {
      ackLossCode: code,
      originBeforeRetryAfterReserveLoss: originAfterLoss,
      reserveRowsAfterLoss: (afterLoss.library_opening_preparation ?? -1) - (baseRows.library_opening_preparation ?? 0),
      reserveRowsAfterRetry: (afterRetry.library_opening_preparation ?? -1) - (baseRows.library_opening_preparation ?? 0),
      intentRowsAfterRetry: (afterRetry.fixture_intent ?? -1) - (baseRows.fixture_intent ?? 0),
    };
  });
}

async function executeLostPermitAck(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-lost-permit-ack';
    const seed = await host.seed.seedOpening(caseId);
    const originBefore = await originTotal(host);
    const chargesBefore = (await countRows(control)).library_budget_charge ?? 0;
    const code = await suppressedRun(caseId, r(NATIVE_HISTORY_POLICIES.opening, O.permit, 'after-commit', 'suppress-ack'), host, (c) => prepareOf('opening')(c, seed));
    const originAfterLoss = (await originTotal(host)) - originBefore;
    const chargesAfterLoss = ((await countRows(control)).library_budget_charge ?? -1) - chargesBefore;
    return {
      ackLossCode: code,
      originAfterPermitAckLoss: originAfterLoss,
      chargeRowsAfterLoss: chargesAfterLoss,
    };
  });
}

function swappedMapping(kind: 'opening' | 'reference', caseId: string) {
  return (host: NativeCaseHost) =>
    withSessions(host, async (control) => {
      if (kind === 'reference') return swappedReference(host, control, caseId);
      return swappedOpening(host, control, caseId);
    });
}

async function descriptorRow(control: NativeSql, scopeId: string): Promise<string> {
  const { rows } = await control.query('SELECT namespace_digest, namespace_descriptor FROM library_scope WHERE id = $1', [scopeId]);
  return rows.length === 1 ? JSON.stringify(rows[0]) : 'missing';
}

type SwapTarget = Readonly<{
  kind: 'opening' | 'reference';
  /** The intent replayed under the swapped composition; its scope is `idA`. */
  seed: NativeIntentSeed;
  idA: string;
  idB: string;
  scopesDistinct: boolean;
  identicalDocument: boolean;
  identicalRevision: boolean;
}>;

/** Two authorized scopes, same legitimate immutable revision; the owned SWAPPED namespace must refuse before ANY origin. */
async function swappedReplay(host: NativeCaseHost, control: NativeSql, caseId: string, t: SwapTarget): Promise<NativeObservations> {
  const sameRevision = t.scopesDistinct && t.identicalDocument && t.identicalRevision;
  // A non-identical revision is never the discriminator target: report the false observation and stop (no replay).
  if (!sameRevision) return { scopesDistinctWithSameRevision: false };
  const recA = await descriptorRow(control, t.idA);
  const recB = await descriptorRow(control, t.idB);
  // Positive first: the ORIGINAL composition replays A's retained admitted preparation exactly.
  const original = host.compose({ scenarioId: `${caseId}-original`, barrier: null, variant: 'original' });
  const positive = await refusalDetail(() => runFixtureInvocation(`${caseId}-original`, () => prepareOf(t.kind)(original, t.seed)));
  const rowsBefore = await countRows(control);
  const originBefore = await host.originCounts();
  const swapped = host.compose({ scenarioId: caseId, barrier: null, variant: 'swapped' });
  const d = await refusalDetail(() => runFixtureInvocation(caseId, () => prepareOf(t.kind)(swapped, t.seed)));
  const originD = originDeltas(originBefore, await host.originCounts());
  const out: Record<string, NativeObservation> = {
    scopesDistinctWithSameRevision: sameRevision,
    recordedDescriptorsDiffer: recA !== 'missing' && recB !== 'missing' && recA !== recB,
    originalReplayAuthorized: positive.code === 'no-refusal',
    refusalIsLibraryError: libraryRefused(d),
    refusalCodeActual: d.code,
    foreignOriginProbes: originD.total,
    originDeltaByScope: JSON.stringify(originD.byScope),
    rowDelta: sumAbs(rowDeltas(rowsBefore, await countRows(control))),
    recordedDescriptorsUnchanged: recA === (await descriptorRow(control, t.idA)) && recB === (await descriptorRow(control, t.idB)),
    originUnderTransaction: noTxOrigin(swapped),
  };
  const dA = originD.byScope[t.idA];
  const dB = originD.byScope[t.idB];
  if (dA !== undefined) out.originDeltaOwnedScope = dA;
  if (dB !== undefined) out.originDeltaForeignScope = dB;
  return out;
}

async function swappedReference(host: NativeCaseHost, control: NativeSql, caseId: string): Promise<NativeObservations> {
  if (host.seed.seedNamespaceSwap === undefined) return {};
  const sc = await host.seed.seedNamespaceSwap(caseId);
  return swappedReplay(host, control, caseId, {
    kind: 'reference', seed: keyOf(sc.a.reserved), idA: sc.a.reserved.scope.scopeId, idB: sc.b.reserved.scope.scopeId,
    scopesDistinct: sc.scopesDistinct, identicalDocument: sc.identicalDocument, identicalRevision: sc.identicalRevision,
  });
}

/** Opening: the premise document is a W1 reference member AND the Story's STORY_PROMPT.md; Story intent replayed swapped. */
async function swappedOpening(host: NativeCaseHost, control: NativeSql, caseId: string): Promise<NativeObservations> {
  if (host.seed.seedOpeningNamespaceSwap === undefined) return {};
  const sc = await host.seed.seedOpeningNamespaceSwap(caseId);
  return swappedReplay(host, control, caseId, {
    kind: 'opening', seed: keyOf(sc.story.reserved), idA: sc.scopes.story.scopeId, idB: sc.scopes.world.scopeId,
    scopesDistinct: sc.scopesDistinct, identicalDocument: sc.identicalDocument, identicalRevision: sc.identicalRevision,
  });
}

async function executeAuthorizationSubstitution(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-authorization-substitution';
    if (host.seed.seedSubstitution === undefined) return {};
    const sc = await host.seed.seedSubstitution(caseId);
    const a = keyOf(sc.a);
    // B's issuer was positively authorized for B by the seed (separate managed tx); A and B issuers are distinct permissions.
    const bIssuerAuthorizedForB = sc.bIssuer.permissionId === sc.bIssuerPermissionId && sc.bIssuerPermissionId !== sc.aIssuerPermissionId;
    // Negative 1: real A authority, then ONLY A's attachment issuer is replaced by the captured valid B issuer; A's ORIGINAL receipt.
    let realIssuerSeen = '';
    let swapApplied = false;
    const decorated = host.compose({
      scenarioId: `${caseId}-sub`, barrier: null, variant: 'original',
      lockOpening: (real) => async (tx, intentId) => {
        const binding = await real(tx, intentId);
        realIssuerSeen = binding.attachments.map((x) => x.issuer.permissionId).join(',');
        swapApplied = true;
        return { ...binding, attachments: binding.attachments.map((x) => ({ ...x, issuer: sc.bIssuer })) };
      },
    });
    const rows0 = await countRows(control);
    const origin0 = await host.originCounts();
    const sub = await refusalDetail(() => admitKind('opening', decorated, a, sc.aPrepared));
    const rows1 = await countRows(control);
    const origin1 = await host.originCounts();
    // Negative 2: B's exact prepared ref presented to A's admission (plain composition).
    const plain = host.compose({ scenarioId: `${caseId}-plain`, barrier: null, variant: 'original' });
    const crossed = await refusalDetail(() => admitKind('opening', plain, a, sc.bPrepared));
    const rows2 = await countRows(control);
    const origin2 = await host.originCounts();
    // A's original then succeeds: B's issuer was positively authorized and A is otherwise valid.
    const admitted = await admitKind('opening', plain, a, sc.aPrepared);
    return {
      bIssuerAuthorizedForB,
      issuerSwapApplied: swapApplied && realIssuerSeen === sc.aIssuerPermissionId,
      substitutionRefused: libraryRefused(sub),
      substitutionRefusalCodeActual: sub.code,
      rowDeltaOnRefusal: sumAbs(rowDeltas(rows0, rows1)),
      originDeltaOnRefusal: originDeltas(origin0, origin1).total,
      bPreparedAtARefused: libraryRefused(crossed),
      bPreparedRefusalCodeActual: crossed.code,
      rowDeltaOnBPrepared: sumAbs(rowDeltas(rows1, rows2)),
      originDeltaOnBPrepared: originDeltas(origin1, origin2).total,
      originalAuthorizationAdmits: admitted.replay === false,
      originUnderTransaction: noTxOrigin(decorated) + noTxOrigin(plain),
    };
  });
}

async function executeExactStageReplay(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-exact-stage-replay';
    const seed = await host.seed.seedOpening(caseId);
    const composed = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    const prepared = await runFixtureInvocation(caseId, () => prepareOf('opening')(composed, seed));
    const first = await admitKind('opening', composed, seed, prepared);
    const rowsBefore = await countRows(control);
    const originBefore = await originTotal(host);
    const second = await admitKind('opening', composed, seed, prepared);
    return {
      firstIsFresh: first.replay === false,
      secondIsReplay: second.replay === true,
      sameStageId: first.stage.id === second.stage.id,
      sameFence: first.stage.fence === second.stage.fence,
      rowDeltaOnReplay: sumDiff(rowsBefore, await countRows(control)),
      originDeltaOnReplay: (await originTotal(host)) - originBefore,
    };
  });
}

async function executeMixedSuccessorReplay(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-reference-mixed-successor-replay';
    const seed = await host.seed.seedMixedSuccessor(caseId);
    const sc = seed.scenario;
    if (sc === undefined) return {};
    // Legitimate newer W3 head over the W2 root; then replay the EXACT retained W2 preparation and admission.
    await seed.newerHead();
    const composed = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    const rowsBefore = await countRows(control);
    const originBefore = await host.originCounts();
    const replayPrepared = await runFixtureInvocation(`${caseId}-prep`, () => prepareOf('reference')(composed, seed.successor));
    const replayAdmit = await admitKind('reference', composed, seed.successor, sc.w2Preparation);
    const rowD = rowDeltas(rowsBefore, await countRows(control));
    const originD = originDeltas(originBefore, await host.originCounts());
    // Old pinned view through the O2 eligible-mission path (retained W1 attachment); never browse a completed operation.
    const o2 = host.compose({ scenarioId: `${caseId}-o2`, barrier: null, variant: 'original' });
    const mission = o2.service.mission({ scope: sc.o2.ctx.scope, view: sc.o2.ctx.view });
    const pages = await runPages(`${caseId}-o2`, (c) =>
      mission.browse({ attachmentId: sc.oldPinnedAttachmentId, prefix: 'world/', limit: 32, ...(c === undefined ? {} : { continuation: c as never }) } as never) as never);
    // O1's exact passage/view: failure to read propagates (case FAILs), never discarded.
    const old = await runFixtureInvocation(`${caseId}-old`, () =>
      composed.service
        .history({ campaign: seed.oldPinnedBind.campaign as never, sceneId: seed.oldPinnedBind.sceneId, view: seed.oldPinnedView as never })
        .readPassage(),
    );
    return {
      mixedRevisedSlots: seed.revisedSlots,
      mixedNewSlots: seed.newSlots,
      newerHeadPublished: sc.head() !== null,
      replayAfterNewerHeadAcknowledged: replayAdmit !== undefined,
      replayPreparationSameReceipt: sameJson(replayPrepared, sc.w2Preparation),
      replayAdmissionSameRoot: sameJson(replayAdmit, sc.w2Admission),
      oldPathsViaO2Eligible: sameJson(pages.pages.flat().sort(byPathOrder), [...seed.expectedOldPinnedPaths].sort(byPathOrder)) && pages.terminated,
      oldPinnedPassageMatches: JSON.stringify(old.passage) === JSON.stringify(seed.expectedOldPassage),
      oldPinnedViewEqual: JSON.stringify(old.view) === JSON.stringify(seed.oldPinnedView),
      rowDeltaOnReplay: sumAbs(rowD),
      rowDeltaActual: JSON.stringify(rowD),
      originDeltaOnReplay: originD.total,
      originDeltaByScope: JSON.stringify(originD.byScope),
      originUnderTransaction: noTxOrigin(composed) + noTxOrigin(o2),
    };
  });
}

// ---------------------------------------------------------------- registry

const zero = (id: string, d: string): NativeDiscriminator => D(id, d, 0);

/** Partial-restart discriminators: permit/slot transitions, charge rows and origin sends are SEPARATE observations. */
const RESTART_DISCRIMINATORS: readonly NativeDiscriminator[] = [
  D('firstItemSettledBeforeStop', 'first original item verified in SQL permit_state at the checkpoint (not inferred from origin)', true),
  D('firstWorkerOriginObserved', 'first worker origin send observed (separate from settlement)', true),
  D('sqlCaptureMatchesCheckpoint', 'recovery worker re-read the retained SQL capture equal to the checkpoint before effects', true),
  D('recoveredOriginalIds', 'recovery returned the exact original preparation id', true),
  D('receiptDigestExact', 'returned receipt digest is hex64 and equals the retained verified_receipt_digest', true),
  D('firstItemRevisionUnchanged', 'first item confirmed revision (documentId/revisionId/generation) unchanged by recovery', true),
  D('firstItemAttemptHistoryUnchanged', 'first item attempt count/states/ids unchanged by recovery (no re-issue)', true),
  D('remainingSlotsAllVerified', 'every remaining original slot ends verified with its own confirmed revision', true),
  D('permitTransitionsOnlyRemaining', 'permit_state diff changed exactly the remaining slots', true),
  D('preparationRowsStable', 'no new preparation', true),
  D('chargeRowsStable', 'no new charge rows (count)', true),
  D('chargeRowsExactlyConserved', 'charge rows identical by id/digest/units/bytes before vs after', true),
  D('intentRowsStable', 'no new intent', true), D('preparationVerifiedAfterRecovery', 'preparation verified after recovery', true),
  zero('originUnderTransaction', 'no origin in tx'),
];


export const NATIVE_HISTORY_CASES: readonly NativeCaseDefinition[] = [
  {
    id: 'a2-historical-asof-filter-cursor', proof: 'LIB-A2',
    title: 'Historical as-of root, prefix filter and cursor pages; zero origin on discovery',
    routes: [], budget: BUDGET('a2-history'), execute: executeHistorical,
    discriminators: [
      D('pagesMatchExpected', 'actual browse (empty query) cursor pages equal the W1 root expectation', true),
      D('findPagesMatchExpected', 'actual find (nonblank literal) pages equal expectation', true),
      D('browseTerminated', 'browse ended with a null continuation', true), D('findTerminated', 'find ended with a null continuation', true),
      D('pageSizesWithinLimit', 'every page within limit', true),
      D('aListsOnlyW1Paths', 'A lists exactly the old W1 root paths (no W2 additions, no fallback)', true),
      D('bListsW2Paths', 'B bound to W2 lists the new view paths', true),
      D('aShelvesExact', 'A listShelves is exactly [story, W1 attachment/root id+digest/release/label] from the retained seed', true),
      D('bShelvesExact', 'B listShelves is exactly [story, W2 attachment/root id+digest/release/label] from the retained seed', true),
      D('aShelfAttachmentIsSeed', 'A W1 shelf attachment id equals the seed attachment id', true),
      D('aReadmeHandleIsSeedHandle', 'discovered A README handle equals the seed read handle', true),
      D('aReadmeDescriptorExact', 'A README descriptor revision/handle equal the retained W1 member and its SQL row (slot/version/document/revision)', true),
      D('bReadmeDescriptorExact', 'B README descriptor revision/handle equal the retained W2 member and its SQL row', true),
      D('readmeRevisedNotCopied', 'W2 README is the same slot/document, new version/revision, generation exactly W1 + 1', true),
      D('aReadBody', 'A explicit content read returns the W1 README body', 'world one'),
      D('bReadBody', 'B explicit content read returns the W2 README body', 'world two'),
      D('aReadDescriptorExact', 'A read descriptor equals the retained W1 member', true), D('bReadDescriptorExact', 'B read descriptor equals the retained W2 member', true),
      zero('rowDelta', 'no row change from reads (scoped delta)'), zero('originOnDiscovery', 'no D01 read on discovery (scoped delta)'),
      zero('originUnderTransaction', 'no origin event inside a transaction'),
    ],
  },
  {
    id: 'a2-scope-denial-zero-origin', proof: 'LIB-A2',
    title: 'Foreign handle denied with zero origin and unchanged rows',
    routes: [], budget: BUDGET('a2-denial'), execute: executeScopeDenial,
    discriminators: [
      D('bPositiveReadAuthorized', 'B own handle through its W2 view is authorized first', true),
      D('refusalCode', 'B handle against A view refused with invalid-input', 'invalid-input'), D('refusalIsLibraryError', 'typed LibraryError', true),
      zero('originDelta', 'zero scoped origin on the refused read'),
      zero('rowDelta', 'no rows'), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a2-read-revoke-before-final', proof: 'LIB-A2',
    title: 'Revoke after actual D01 I/O and before the final snapshot refuses the whole read',
    routes: [r(NATIVE_HISTORY_POLICIES.read, NATIVE_ORDINALS.read.finalRead, 'before', 'pause', true)],
    budget: BUDGET('a2-read-before'), execute: readRevokeCase('a2-read-revoke-before-final', 'before'),
    discriminators: [
      D('originalAuthorizationPositive', 'original authorization read succeeds before the control', true),
      D('originAtHoldIsActualRead', 'actual origin observed at hold (scoped delta)', true),
      D('bodyTerminalObserved', 'ledger proves real completed body-terminal before the grant recheck', true),
      D('controlCommittedAtBarrier', 'real grant control committed before the final read transaction', true),
      D('grantActiveBefore', 'library_attachment_grant row active before the control', true),
      D('grantRevokedAfter', 'library_attachment_grant row revoked after the control', true),
      D('grantEpochPlusOne', 'grant epoch exactly before + 1', true),
      D('captureEpochFromSql', 'control captured the SQL grant epoch', true),
      D('revokeCallerReceiptExact', 'actual revokeAttachment returned {attachment, revoked, epoch + 1}', true),
      D('ownerAuthorizationUnchanged', 'fixture_owner enabled/epoch unchanged', true),
      D('grantSnapshotUnchanged', 'owner and publisher permission rows unchanged', true),
      D('returnedContent', 'no content returned', false), D('contentMatchesPositive', 'no content equal to the positive read', false),
      D('refusalCode', 'refused not-eligible', 'not-eligible'),
      D('laterReadRefused', 'control effective afterwards', true), D('laterRefusalCode', 'later read refused not-eligible', 'not-eligible'), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a2-read-revoke-after-final', proof: 'LIB-A2',
    title: 'Revoke after the final snapshot does not recall already authorized content',
    routes: [r(NATIVE_HISTORY_POLICIES.read, NATIVE_ORDINALS.read.finalRead, 'after-commit', 'pause', true)],
    budget: BUDGET('a2-read-after'), execute: readRevokeCase('a2-read-revoke-after-final', 'after-commit'),
    discriminators: [
      D('originalAuthorizationPositive', 'original authorization read succeeds before the control', true),
      D('originAtHoldIsActualRead', 'actual origin observed at hold (scoped delta)', true),
      D('bodyTerminalObserved', 'ledger proves real completed body-terminal', true),
      D('controlCommittedAtBarrier', 'real grant control committed after the final read transaction', true),
      D('grantActiveBefore', 'library_attachment_grant row active before the control', true),
      D('grantRevokedAfter', 'library_attachment_grant row revoked after the control', true),
      D('grantEpochPlusOne', 'grant epoch exactly before + 1', true),
      D('captureEpochFromSql', 'control captured the SQL grant epoch', true),
      D('revokeCallerReceiptExact', 'actual revokeAttachment returned {attachment, revoked, epoch + 1}', true),
      D('ownerAuthorizationUnchanged', 'fixture_owner enabled/epoch unchanged', true),
      D('grantSnapshotUnchanged', 'owner and publisher permission rows unchanged', true),
      D('returnedContent', 'authorized content returned', true), D('contentMatchesPositive', 'returned content exactly equals the pre-race positive read', true),
      D('refusalCode', 'no refusal', 'none'),
      D('laterReadRefused', 'control effective afterwards', true), D('laterRefusalCode', 'later read refused not-eligible', 'not-eligible'), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-opening-reserve-before-origin', proof: 'LIB-A3',
    title: 'Opening scope/intent/preparation/charge committed before the first origin permit',
    routes: [r(NATIVE_HISTORY_POLICIES.opening, O.permit, 'before')], budget: BUDGET('a3-opening-reserve'),
    execute: reserveBeforeOrigin('opening', 'a3-opening-reserve-before-origin'),
    discriminators: [
      D('preparationRowsAtPermit', 'one opening preparation row committed', 1),
      D('chargeRowsAtPermit', 'one precharge row committed', 1),
      zero('originAtPermit', 'zero origin before permit'), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-opening-partial-restart', proof: 'LIB-A3',
    title: 'Stop after first confirmed genesis item; restart recovers with original IDs',
    routes: [r(NATIVE_HISTORY_POLICIES.opening, O.itemSettlement, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-restart'),
    execute: partialRestart('opening', 'a3-opening-partial-restart'),
    discriminators: RESTART_DISCRIMINATORS,
  },
  {
    id: 'a3-opening-lost-reserve-ack', proof: 'LIB-A3',
    title: 'Lost reservation ACK: zero origin, retry reuses the one reservation',
    routes: [r(NATIVE_HISTORY_POLICIES.opening, O.reserve, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-reserve-ack'),
    execute: executeLostReserveAck,
    discriminators: [
      D('ackLossCode', 'simulated ACK loss (raw DB category: reserve transaction is not wrapped)', NATIVE_ACK_LOSS_CODES.reserve),
      zero('originBeforeRetryAfterReserveLoss', 'no origin after reserve loss'),
      D('reserveRowsAfterLoss', 'one reservation committed', 1), D('reserveRowsAfterRetry', 'still one', 1),
      D('intentRowsAfterRetry', 'one intent', 1),
    ],
  },
  {
    id: 'a3-opening-lost-permit-ack', proof: 'LIB-A3',
    title: 'Lost permit ACK after real commit: zero origin, no duplicate permit charge',
    routes: [r(NATIVE_HISTORY_POLICIES.opening, O.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-permit-ack'),
    execute: executeLostPermitAck,
    discriminators: [
      D('ackLossCode', 'permit ACK loss maps to the public uncertain via propagateTransactionError', NATIVE_ACK_LOSS_CODES.permit),
      zero('originAfterPermitAckLoss', 'zero origin'), D('chargeRowsAfterLoss', 'exactly one charge', 1),
    ],
  },
  {
    id: 'a3-opening-swapped-mapping', proof: 'LIB-A3',
    title: 'Swapped valid mappings refuse before any foreign origin probe',
    routes: [], budget: BUDGET('a3-opening-swap'), execute: swappedMapping('opening', 'a3-opening-swapped-mapping'),
    discriminators: [
      D('scopesDistinctWithSameRevision', 'W1 reference member and Story premise are the same immutable revision in two distinct scopes (SQL-observed)', true),
      D('recordedDescriptorsDiffer', 'recorded complete descriptors of the two scopes differ', true),
      D('originalReplayAuthorized', 'original composition replays the retained Story preparation first', true),
      D('refusalIsLibraryError', 'refused by a typed LibraryError', true), D('refusalCodeActual', 'namespace mismatch refuses with conflict', 'conflict'),
      zero('foreignOriginProbes', 'zero GET/HEAD/PUT any scope (scoped delta)'), zero('originDeltaOwnedScope', 'zero in the owned scope'),
      zero('originDeltaForeignScope', 'zero in the foreign scope'),
      zero('rowDelta', 'no changed scope or charge'), D('recordedDescriptorsUnchanged', 'recorded descriptors unchanged', true),
      zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-opening-authorization-substitution', proof: 'LIB-A3',
    title: 'Substituted valid authorization refuses SQL-only; original verifies',
    routes: [], budget: BUDGET('a3-opening-auth'), execute: executeAuthorizationSubstitution,
    discriminators: [
      D('bIssuerAuthorizedForB', 'B issuer positively authorized for B, distinct from A permission', true),
      D('issuerSwapApplied', 'decorator ran after REAL A authority and replaced only the issuer', true),
      D('substitutionRefused', 'substituted issuer refused by production (typed LibraryError)', true),
      D('substitutionRefusalCodeActual', 'substituted issuer refused with conflict', 'conflict'), zero('rowDeltaOnRefusal', 'no rows (scoped)'),
      zero('originDeltaOnRefusal', 'SQL-only (scoped)'),
      D('bPreparedAtARefused', "B's exact prepared ref refused at A's admission", true),
      D('bPreparedRefusalCodeActual', "B's prepared ref at A refused with conflict", 'conflict'), zero('rowDeltaOnBPrepared', 'no rows (scoped)'),
      zero('originDeltaOnBPrepared', 'SQL-only (scoped)'),
      D('originalAuthorizationAdmits', 'A original then admits fresh', true), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-opening-exact-stage-replay', proof: 'LIB-A3',
    title: 'Exact admission replay keeps the same stage and fence with no effects',
    routes: [], budget: BUDGET('a3-opening-replay'), execute: executeExactStageReplay,
    discriminators: [
      D('firstIsFresh', 'first fresh', true), D('secondIsReplay', 'second replay', true),
      D('sameStageId', 'same stage', true), D('sameFence', 'same fence', true),
      zero('rowDeltaOnReplay', 'no rows'), zero('originDeltaOnReplay', 'no origin'),
    ],
  },
  {
    id: 'a3-reference-partial-restart', proof: 'LIB-A3',
    title: 'Reference genesis/successor partial restart recovers with original IDs',
    routes: [r(NATIVE_HISTORY_POLICIES.reference, O.itemSettlement, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-reference-restart'),
    execute: partialRestart('reference', 'a3-reference-partial-restart'),
    discriminators: RESTART_DISCRIMINATORS,
  },
  {
    id: 'a3-reference-swapped-mapping', proof: 'LIB-A3',
    title: 'Reference swapped valid mapping refuses before any foreign origin probe',
    routes: [], budget: BUDGET('a3-reference-swap'), execute: swappedMapping('reference', 'a3-reference-swapped-mapping'),
    discriminators: [
      D('scopesDistinctWithSameRevision', 'two authorized scopes retain the same immutable revision', true),
      D('recordedDescriptorsDiffer', 'recorded complete descriptors of the two scopes differ', true),
      D('originalReplayAuthorized', 'original composition replays the retained preparation first', true),
      D('refusalIsLibraryError', 'swapped complete descriptor refused (typed LibraryError)', true),
      D('refusalCodeActual', 'namespace mismatch refuses with conflict', 'conflict'),
      zero('foreignOriginProbes', 'zero origin, all scopes (scoped delta)'), zero('originDeltaOwnedScope', 'zero in the owned scope'),
      zero('originDeltaForeignScope', 'zero in the foreign scope'),
      zero('rowDelta', 'no rows'), D('recordedDescriptorsUnchanged', 'recorded descriptors unchanged', true),
      zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-reference-mixed-successor-replay', proof: 'LIB-A3',
    title: 'Mixed (one revised, one new slot) successor: verified/admitted ACK replay after newer head, no origin',
    routes: [], budget: BUDGET('a3-reference-mixed'), execute: executeMixedSuccessorReplay,
    discriminators: [
      D('mixedRevisedSlots', 'one revised slot', 1), D('mixedNewSlots', 'one new slot', 1),
      D('newerHeadPublished', 'legitimate W3 head published before replay', true),
      D('replayAfterNewerHeadAcknowledged', 'replay acknowledged', true),
      D('replayPreparationSameReceipt', 'retained W2 preparation replays to the same receipt', true),
      D('replayAdmissionSameRoot', 'retained W2 admission replays to the same root', true),
      D('oldPathsViaO2Eligible', 'O2 eligible mission lists the exact old W1 paths', true),
      D('oldPinnedPassageMatches', 'OLD pinned view still returns the exact expected passage after the newer head', true),
      D('oldPinnedViewEqual', 'returned view equals the old pinned view (not the newer head)', true),
      zero('rowDeltaOnReplay', 'zero new charge/permit/insert'), zero('originDeltaOnReplay', 'zero origin'),
      zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
];

/** Pure: every declared discriminator must be observed AND equal; absence is HOLD, never PASS. */
export function evaluateNativeCase(
  def: NativeCaseDefinition,
  observed: NativeObservations | undefined,
  failure?: unknown,
): NativeCaseReceipt {
  const base = { caseId: def.id, proof: def.proof };
  if (failure instanceof NativeRowCountHold) return { ...base, status: 'HOLD', reason: failure.code, observed: observed ?? {} };
  if (failure !== undefined) {
    return { ...base, status: 'FAIL', reason: `executor-error:${errorCode(failure)}`, observed: observed ?? {} };
  }
  if (observed === undefined) return { ...base, status: 'HOLD', reason: 'no-observations', observed: {} };
  for (const d of def.discriminators) {
    if (!Object.prototype.hasOwnProperty.call(observed, d.id)) {
      return { ...base, status: 'HOLD', reason: `missing-discriminator:${d.id}`, observed };
    }
  }
  for (const d of def.discriminators) {
    if (observed[d.id] !== d.expected) return { ...base, status: 'FAIL', reason: `mismatch:${d.id}`, observed };
  }
  return { ...base, status: 'PASS', reason: 'all-discriminators-observed', observed };
}

/** Runs one case with the injected host; nothing here connects except through host. */
export async function runNativeHistoryCase(
  def: NativeCaseDefinition,
  host: NativeCaseHost,
): Promise<NativeCaseReceipt> {
  assertAuthorized(host.target);
  try {
    return evaluateNativeCase(def, await def.execute(host));
  } catch (error) {
    return evaluateNativeCase(def, undefined, error);
  }
}
