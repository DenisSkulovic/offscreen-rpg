/**
 * LIB-E1-12 T02 part 2: maintained native LIB-A4 mutation/seal/recovery case definitions.
 * SOURCE ONLY until a separately authorized native acceptance run. Nothing runs or connects at
 * import; every executor receives an injected host (authorized target brand) and a seed port.
 * Ordinals are zero-based across ALL wrapped managed transactions in one runFixtureInvocation,
 * derived from src/server/service.ts mutate + src/server/workbench.ts (reserve tx, loadPending
 * read tx, loadNamespace read tx, permit tx, [parent read tx for revise-member], settle tx).
 * Candidate evidence reads (checkConsultations/resolveConsultationSource) run inside the pending
 * read tx and consultation D01 reads run off-lock, so the wrapped-tx ordinals are unchanged but
 * the evidence case keeps its own exact route and discriminators.
 */
import { createHash } from 'node:crypto';
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';
import type { ComposeFixtureResult } from './composition.js';
import { runFixtureInvocation } from './composition.js';
import { createFiniteBarrierController } from './fault-controller.js';
import type { FiniteBarrierController, FixtureBarrierEdge } from './fault-controller.js';
import { NATIVE_HISTORY_POLICIES, bodyTerminalOf, countRows, originTotal, parsePermitSlots } from './native-history.js';
import type { PermitSlotView } from './native-history.js';
import type {
  NativeBarrierRoute, NativeCaseBudget, NativeCaseHost, NativeCaseStatus, NativeDiscriminator,
  NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import { assertAuthorized } from './native-target.js';
import type { NativeCheckpoint } from './native-target.js';
import { JourneySeedError } from './native-seeds.js';
import type { InvokeResult, IssuedInvocation, ListedEntry, MissionCtx, SeedLifecycle, SeedSql } from './native-seeds.js';
import type { ArtifactRef, ConsultationRecord, EvidenceRef, Mutation, SourceHandle } from '@offscreen/library/contracts';

export const NATIVE_MUTATION_ORDINALS = {
  scratch: { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, settle: 4 },
  /** Candidate create/revise (empty or nonempty consultation evidence): same wrapped-tx order. */
  candidate: { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, settle: 4 },
  reviseMember: { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, parentRead: 4, settle: 5 },
  discard: { reserve: 0 },
  read: { capture: 0, finalRead: 1 },
  compare: { capture: 0, finalRead: 1 },
  seal: { bodyCheck: 0, verify: 1, commit: 2 },
} as const;
const O = NATIVE_MUTATION_ORDINALS;
const P = NATIVE_HISTORY_POLICIES;
const SEAL_POLICY = 'library.seal';

export type NativeMutationProof = 'LIB-A4';
export type NativeMutationReceipt = Readonly<{
  caseId: string; proof: NativeMutationProof; status: NativeCaseStatus; reason: string; observed: NativeObservations;
}>;

export type RequestKey =
  'createScratch' | 'reviseScratch' | 'createCandidate' | 'reviseCandidate' | 'reviseMember' | 'createCandidateWithEvidence' | 'discard';
export type NativeStageKind = Exclude<RequestKey, 'createCandidate' | 'discard'> | 'readRace' | 'compare' | 'seal';
export type CompetingKind = 'discard' | 'revise' | 'seal';
/** Row/state facts of one stage + invocation read from SQL (never global counts). */
export type NativeStageData = Readonly<{
  stageId: string; fence: number; state: string; pendingInvocationId: string | null;
  mutation: Readonly<{ status: string; attemptCount: number; expectedFence: number; settledFence: number | null }> | 'absent' | 'ambiguous';
  active: readonly Readonly<{ artifactId: string; versionId: string; kind: string; revisionId: string; documentId: string; generation: number }>[];
  charges: readonly string[];
}>;

/** One case-specific stage: only the case's own request was issued, at the exact fence current when seeded. */
export type NativeMutationStage = Readonly<{
  kind: NativeStageKind;
  caseId: string;
  scope: unknown;
  view: unknown;
  ctx: MissionCtx;
  stageId: string;
  invocationId: string;
  /** Exactly one entry: the case's own issued request. */
  requests: Readonly<Partial<Record<RequestKey, unknown>>>;
  issued: IssuedInvocation;
  /** Seeded ACTUAL active artifact (revise kinds / reviseMember's O1 candidate) and its SQL-read revision. */
  seededArtifact: ArtifactRef | null;
  expectedRevision: unknown;
  /** Consultation-derived evidence used (candidate kinds), exactly as returned by recordFixtureConsultation. */
  evidence: EvidenceRef | null;
  /** Part b/c own these; null in part a (seeds refuse the cases that need them). */
  compareInput: unknown;
  /** Part b: crossed-document compare input (member vs unrelated scratch); null otherwise. */
  crossedCompareInput: unknown;
  sealBody: unknown;
  /** Part b: second active artifact unrelated to the selected one (read/compare/seal stages). */
  unrelated: ArtifactRef | null;
  /** Part b: pre-issued competing LEGITIMATE request (issued at the same fence before the original went pending). */
  competing: Readonly<{ kind: CompetingKind; request: unknown; body: unknown }> | null;
  dataAtSeed: NativeStageData;
  /** Compositions that run the control actions (their origin/transaction observations are evidence, never the original's delta). */
  controlCompositions: () => readonly ComposeFixtureResult[];
  /** Independent control-session actions, each its own committed transaction. */
  control: Readonly<{
    discardPrivate: () => Promise<void>;
    competingRevise: () => Promise<void>;
    seal: () => Promise<void>;
    terminate: () => Promise<void>;
    revokeOperandA: () => Promise<void>;
    revokeOperandB: () => Promise<void>;
  }>;
}>;
/** Seeding owned by the journey. Recording-adapter proof offline only. */
export type NativeMutationSeedPort = Readonly<{
  seedMutationStage: (caseId: string) => Promise<NativeMutationStage>;
  /** Issue at the current fence, then advance via a LEGITIMATE other mutation: the first request is genuinely stale. */
  seedStaleRequest: (caseId: string) => Promise<Readonly<{ stale: IssuedInvocation; advancedBy: InvokeResult; ctx: MissionCtx }>>;
}>;
export type NativeMutationHost = NativeCaseHost & Readonly<{ mutationSeed: NativeMutationSeedPort }>;

export type NativeMutationCaseDefinition = Readonly<{
  id: string; proof: NativeMutationProof; title: string;
  routes: readonly NativeBarrierRoute[];
  discriminators: readonly NativeDiscriminator[];
  budget: NativeCaseBudget;
  execute: (host: NativeMutationHost) => Promise<NativeObservations>;
}>;

const BUDGET = (key: string): NativeCaseBudget => ({ budgetKey: key, caseDeadlineMs: 25_000, barrierDeadlineMs: 15_000 });
const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({ id, description, expected });
const zero = (id: string, d: string) => D(id, d, 0);
const route = (
  policyName: string, ordinal: number, edge: FixtureBarrierEdge,
  action: 'pause' | 'suppress-ack' = 'pause', requiresBodyTerminal = false,
): NativeBarrierRoute => ({ policyName, ordinal, edge, action, requiresBodyTerminal });

function errorCode(e: unknown): string {
  if (e instanceof LibraryError) return e.code;
  if (e instanceof DatabaseTransactionError) return `db:${String(e.category)}`;
  return e instanceof Error ? e.name : 'unknown';
}
async function refusalOf(run: () => Promise<unknown>): Promise<string> {
  try { await run(); return 'no-refusal'; } catch (e) { return errorCode(e); }
}
function sumDiff(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): number {
  let d = 0;
  for (const k of Object.keys(a)) d += Math.abs((b[k] ?? 0) - (a[k] ?? 0));
  return d;
}
const noTx = (c: ComposeFixtureResult): number => c.observations.originUnderTransaction.length + c.observations.observerErrors.length;
/** Origin send-starts observed by ONE composition (the original's own; control compositions are separate objects). */
const ownStarts = (c: ComposeFixtureResult): number => c.observations.origin.filter((e) => e.event === 'send-start').length;
/** no-origin-under-transaction evidence of every CONTROL composition (control I/O is never exempt). */
const controlTx = (s: NativeMutationStage): number => {
  if (typeof s.controlCompositions !== 'function') throw new JourneySeedError('control-compositions-absent');
  return s.controlCompositions().reduce((n, c) => {
    if (c.observations === undefined) throw new JourneySeedError('control-composition-unobservable');
    return n + noTx(c);
  }, 0);
};
const bodyObs = (b: ReturnType<typeof bodyTerminalOf>): NativeObservations =>
  b === undefined ? {} : { bodyTerminalObserved: b.ok, bodyTerminalReason: b.reason };
const ctl = (id: string, r: NativeBarrierRoute): FiniteBarrierController =>
  createFiniteBarrierController({ scenarioId: id, policyName: r.policyName, ordinal: r.ordinal, edge: r.edge, action: r.action });

async function sessions<T>(host: NativeMutationHost, run: (c: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try { return await run(control); } finally { await control.close(); }
}

async function mutationRows(control: NativeSql): Promise<Readonly<Record<string, number>>> {
  const out: Record<string, number> = { ...(await countRows(control)) };
  for (const t of ['library_mutation', 'library_artifact_version', 'library_active_artifact', 'library_seal']) {
    out[t] = Number((await control.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0]?.n);
  }
  return out;
}
/**
 * Status of the EXACT stage + invocation library_mutation row (primary key). Zero rows is 'absent', more than
 * one is 'ambiguous'. Never a global LIMIT: other stages/invocations (seed effects) cannot be picked up.
 */
export async function mutationStatus(control: NativeSql, stage: Pick<NativeMutationStage, 'stageId' | 'invocationId'>): Promise<string> {
  const r = await control.query(
    `SELECT status FROM library_mutation WHERE stage_id = $1::uuid AND invocation_id = $2::uuid`, [stage.stageId, stage.invocationId]);
  if (r.rows.length === 0) return 'absent';
  if (r.rows.length > 1) return 'ambiguous';
  return String(r.rows[0]?.status ?? 'absent');
}

/** Stage/invocation scoped SQL facts: fence, pending pointer, mutation row, active artifacts, charge ids. */
export async function readStageData(control: NativeSql | SeedSql, stageId: string, invocationId: string): Promise<NativeStageData> {
  const st = (await control.query(`SELECT fence, state, pending_invocation_id FROM library_stage WHERE id = $1::uuid`, [stageId])).rows;
  if (st.length !== 1 || st[0] === undefined) throw new JourneySeedError('stage-row-count');
  const mu = (await control.query(
    `SELECT status, attempt_count, expected_fence, settled_fence FROM library_mutation WHERE stage_id = $1::uuid AND invocation_id = $2::uuid`,
    [stageId, invocationId])).rows;
  const act = (await control.query(
    `SELECT a.artifact_id, a.version_id, v.kind, v.revision_id, v.document_id, v.generation
       FROM library_active_artifact a JOIN library_artifact_version v
         ON v.stage_id = a.stage_id AND v.artifact_id = a.artifact_id AND v.version_id = a.version_id
      WHERE a.stage_id = $1::uuid ORDER BY a.artifact_id`, [stageId])).rows;
  const ch = (await control.query(`SELECT id FROM library_budget_charge ORDER BY id`, [])).rows;
  const m = mu[0];
  return {
    stageId, fence: Number(st[0].fence), state: String(st[0].state),
    pendingInvocationId: st[0].pending_invocation_id === null || st[0].pending_invocation_id === undefined ? null : String(st[0].pending_invocation_id),
    mutation: mu.length === 0 || m === undefined ? 'absent' : mu.length > 1 ? 'ambiguous'
      : { status: String(m.status), attemptCount: Number(m.attempt_count), expectedFence: Number(m.expected_fence), settledFence: m.settled_fence === null ? null : Number(m.settled_fence) },
    active: act.map((r) => ({ artifactId: String(r.artifact_id), versionId: String(r.version_id), kind: String(r.kind), revisionId: String(r.revision_id), documentId: String(r.document_id), generation: Number(r.generation) })),
    charges: ch.map((r) => String(r.id)),
  };
}
/** Scoped delta of two snapshots (never absolute counts): fence change, new charge ids, active-set change. */
export function stageDelta(before: NativeStageData, after: NativeStageData) {
  const had = new Set(before.charges);
  const key = (a: NativeStageData['active'][number]) => `${a.artifactId}:${a.versionId}`;
  const was = new Set(before.active.map(key));
  return {
    fenceDelta: after.fence - before.fence,
    newCharges: after.charges.filter((c) => !had.has(c)).length,
    newActiveVersions: after.active.filter((a) => !was.has(key(a))).length,
    pendingChanged: before.pendingInvocationId !== after.pendingInvocationId,
  };
}

async function paused<T>(
  id: string, rt: NativeBarrierRoute, host: NativeMutationHost,
  op: (c: ComposeFixtureResult) => Promise<T>, whileHeld: (c: ComposeFixtureResult) => Promise<void>,
): Promise<{ result: T | undefined; error: unknown; composed: ComposeFixtureResult; bodyTerminal: ReturnType<typeof bodyTerminalOf> }> {
  const controller = ctl(id, rt);
  const composed = host.compose({ scenarioId: id, barrier: controller, variant: 'original' });
  const running = runFixtureInvocation(id, () => op(composed)).then(
    (result) => ({ result: result as T | undefined, error: undefined as unknown }),
    (error: unknown) => ({ result: undefined as T | undefined, error }),
  );
  await controller.arrived;
  let heldFailure: unknown;
  let bodyTerminal: ReturnType<typeof bodyTerminalOf>;
  try {
    // The competing control runs ONLY after the ledger proves the selected GET reached its real body-terminal; otherwise it is skipped.
    if (rt.requiresBodyTerminal === true) {
      bodyTerminal = bodyTerminalOf(host, composed);
      if (bodyTerminal !== undefined && bodyTerminal.ok) await whileHeld(composed);
    } else await whileHeld(composed);
  } catch (e) { heldFailure = e; } finally { controller.release(); }
  const settled = await running;
  controller.assertTriggered();
  if (heldFailure !== undefined) throw heldFailure;
  return { ...settled, composed, bodyTerminal };
}
async function suppressed(id: string, rt: NativeBarrierRoute, host: NativeMutationHost, op: (c: ComposeFixtureResult) => Promise<unknown>): Promise<string> {
  const controller = ctl(id, rt);
  const composed = host.compose({ scenarioId: id, barrier: controller, variant: 'original' });
  let code = 'no-error';
  try { await runFixtureInvocation(id, () => op(composed)); } catch (e) { code = errorCode(e); }
  controller.assertTriggered();
  return code;
}

const mutate = (c: ComposeFixtureResult, s: NativeMutationStage, k: RequestKey): Promise<unknown> => {
  if (!Object.prototype.hasOwnProperty.call(s.requests, k)) throw new JourneySeedError(`stage-request-absent:${k}`);
  return (c.service.mission({ scope: s.scope as never, view: s.view as never }).mutate as (r: never) => Promise<unknown>)(s.requests[k] as never);
};
const need = (v: unknown, field: string): unknown => {
  if (v === null || v === undefined) throw new JourneySeedError(`seed-unimplemented:${field}`);
  return v;
};

type Control = keyof NativeMutationStage['control'];

const readRoute = () => route(P.read, O.read.finalRead, 'before', 'pause', true);
const sealRoute = () => route(SEAL_POLICY, O.seal.commit, 'before');
const mutateRequest = (c: ComposeFixtureResult, s: NativeMutationStage, request: unknown): Promise<unknown> =>
  (c.service.mission({ scope: s.scope as never, view: s.view as never }).mutate as (r: never) => Promise<unknown>)(request as never);
const sealCall = (c: ComposeFixtureResult, s: NativeMutationStage, body: unknown): Promise<unknown> =>
  (c.service.publication.seal as (i: never) => Promise<unknown>)({ scope: s.scope, body } as never);
const activeKey = (d: NativeStageData): readonly string[] => d.active.map((a) => `${a.artifactId}:${a.versionId}`);
const stillActive = (before: NativeStageData, after: NativeStageData): boolean => {
  const now = new Set(activeKey(after));
  return activeKey(before).every((k) => now.has(k));
};
const statusOf = (d: NativeStageData): string => (typeof d.mutation === 'string' ? d.mutation : d.mutation.status);

/**
 * PENDING-OPERATION EXCLUSION. The original createScratch is paused after its origin settled and BEFORE the settle tx
 * (library.mutation ordinal 4). The competing LEGITIMATE request/seal (issued/stored before the original went pending)
 * must refuse because the pending pointer is held; then the original settles exactly once. No successful mutation
 * while pending is attempted.
 */
function pendingExclusion(id: string) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const competing = need(stage.competing, 'competing') as NonNullable<NativeMutationStage['competing']>;
    const before = await readStageData(control, stage.stageId, stage.invocationId);
    const base = await mutationRows(control);
    let atHold: NativeStageData | undefined;
    let originAtHold = -1;
    let competingCode = 'unobserved';
    let competingOrigin = -1;
    let competingTx = -1;
    const { error, composed } = await paused(id, route(P.mutation, SC.settle, 'before'), host,
      (c) => mutate(c, stage, 'createScratch'), async (hc) => {
        atHold = await readStageData(control, stage.stageId, stage.invocationId);
        originAtHold = ownStarts(hc);
        const cc = host.compose({ scenarioId: `${id}-competing`, barrier: null, variant: 'original' });
        competingCode = await refusalOf(() => runFixtureInvocation(`${id}-competing`, () =>
          competing.kind === 'seal' ? sealCall(cc, stage, competing.body) : mutateRequest(cc, stage, competing.request)));
        competingOrigin = ownStarts(cc);
        competingTx = noTx(cc);
      });
    const after = await readStageData(control, stage.stageId, stage.invocationId);
    const rows = await mutationRows(control);
    const delta = stageDelta(before, after);
    return {
      originAtHoldIsActualD01: originAtHold >= 1,
      pendingPointerHeldAtHold: atHold !== undefined && atHold.pendingInvocationId === stage.invocationId && statusOf(atHold) === 'pending',
      competingRefusalCode: competingCode,
      competingOriginDelta: competingOrigin,
      otherActiveUnchangedAtHold: atHold !== undefined && JSON.stringify(activeKey(atHold)) === JSON.stringify(activeKey(before)),
      originalSettledCode: error === undefined ? 'none' : errorCode(error),
      originalStatusAfter: statusOf(after),
      originalNewActiveVersions: delta.newActiveVersions,
      otherActiveUnchangedAfter: stillActive(before, after),
      pendingPointerClearedAfter: after.pendingInvocationId === null,
      mutationRowDelta: (rows.library_mutation ?? 0) - (base.library_mutation ?? 0),
      originUnderTransaction: noTx(composed) + (competingTx < 0 ? 1 : competingTx) + controlTx(stage),
    };
  });
}
const exclusionDisc = (code: string): NativeDiscriminator[] => [
  D('originAtHoldIsActualD01', 'original D01 create settled before the hold', true),
  D('pendingPointerHeldAtHold', 'pending pointer + pending mutation row held at the hold', true),
  D('competingRefusalCode', 'competing legitimate action refused by the pending pointer', code),
  zero('competingOriginDelta', 'refused competing action caused no origin'),
  D('otherActiveUnchangedAtHold', 'other active artifact unchanged while pending', true),
  D('originalSettledCode', 'original settles', 'none'),
  D('originalStatusAfter', 'original settles exactly once', 'applied'),
  D('originalNewActiveVersions', 'exactly one new active version', 1),
  D('otherActiveUnchangedAfter', 'other active artifact unchanged after settle', true),
  D('pendingPointerClearedAfter', 'pending pointer released by settle', true),
  D('mutationRowDelta', 'exactly one mutation row (competing wrote none)', 1),
  zero('originUnderTransaction', 'no I/O under tx (original and competing)'),
];

/** TERMINAL while pending: real fixture terminate between permit/origin and settle; settlement refuses; custody retained. */
function terminalPending(id: string, settleOrdinal: number) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const before = await readStageData(control, stage.stageId, stage.invocationId);
    let originAtHold = -1;
    const { result, error, composed } = await paused(id, route(P.mutation, settleOrdinal, 'before'), host,
      (c) => mutate(c, stage, stage.kind as RequestKey), async (hc) => {
        originAtHold = ownStarts(hc);
        await stage.control.terminate();
      });
    const after = await readStageData(control, stage.stageId, stage.invocationId);
    const delta = stageDelta(before, after);
    return {
      originAtHoldIsActualD01: originAtHold >= 1,
      settlementRefusalCode: error === undefined ? 'none' : errorCode(error),
      settlementReturned: result !== undefined,
      newActiveVersions: delta.newActiveVersions,
      activeSetUnchanged: JSON.stringify(activeKey(before)) === JSON.stringify(activeKey(after)),
      fenceDelta: delta.fenceDelta,
      newCharges: delta.newCharges,
      retainedStatus: statusOf(after),
      retainedPendingPointer: after.pendingInvocationId === stage.invocationId,
      originDeltaAfterRelease: ownStarts(composed) - originAtHold,
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
  });
}
const terminalDisc = (): NativeDiscriminator[] => [
  D('originAtHoldIsActualD01', 'D01 I/O settled before the hold', true),
  D('settlementRefusalCode', 'settle tx refuses (lockEligible: active operation cleared / phase terminated)', 'not-eligible'),
  D('settlementReturned', 'no receipt returned', false),
  zero('newActiveVersions', 'no active artifact revival'),
  D('activeSetUnchanged', 'active set unchanged', true),
  zero('fenceDelta', 'fence not advanced'),
  zero('newCharges', 'no new charge'),
  D('retainedStatus', 'mutation row retained as pending (terminate touches fixture_operation only)', 'pending'),
  D('retainedPendingPointer', 'pending pointer retained', true),
  zero('originDeltaAfterRelease', 'no second origin after release'),
  zero('originUnderTransaction', 'no I/O under tx'),
];

/** A2 readArtifact in flight: control after the actual D01 read, before the final snapshot (library.read ordinal 1). */
function readRace(id: string, action: Control, target: 'selected' | 'unrelated', expect: Readonly<{ code: string; state: string; selectedActive: boolean }>) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const chosen = need(target === 'selected' ? stage.seededArtifact : stage.unrelated, `read-target:${target}`) as ArtifactRef;
    const before = await readStageData(control, stage.stageId, stage.invocationId);
    let originAtHold = -1;
    const { result, error, composed, bodyTerminal } = await paused(id, readRoute(), host,
      (c) => (c.service.mission({ scope: stage.scope as never, view: stage.view as never }).readArtifact as (i: never) => Promise<unknown>)(
        { artifact: chosen, offset: 0, length: 5 } as never),
      async (hc) => { originAtHold = ownStarts(hc); await stage.control[action](); });
    const after = await readStageData(control, stage.stageId, stage.invocationId);
    const has = (a: ArtifactRef) => after.active.some((x) => x.artifactId === a.artifactId && x.versionId === a.versionId);
    void before;
    return {
      ...bodyObs(bodyTerminal),
      originAtHoldIsActualD01: originAtHold >= 1,
      returnedContent: result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      stageStateAfter: after.state,
      selectedVersionActiveAfter: has(need(stage.seededArtifact, 'seededArtifact') as ArtifactRef),
      unrelatedStillActive: has(need(stage.unrelated, 'unrelated') as ArtifactRef),
      originDeltaAfterRelease: ownStarts(composed) - originAtHold,
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
  });
}
const readDisc = (e: Readonly<{ code: string; state: string; selectedActive: boolean; returned: boolean; unrelatedActive: boolean }>): NativeDiscriminator[] => [
  D('bodyTerminalObserved', 'ledger proves the original read reached its real body-terminal BEFORE the control ran', true),
  D('originAtHoldIsActualD01', 'actual D01 read settled before the final snapshot', true),
  D('returnedContent', 'slice returned only when the selected identity is unchanged', e.returned),
  D('refusalCode', 'final snapshot refusal (production category)', e.code),
  D('stageStateAfter', 'stage state after the control', e.state),
  D('selectedVersionActiveAfter', 'selected version still active?', e.selectedActive),
  D('unrelatedStillActive', 'unrelated active pointer untouched', e.unrelatedActive),
  zero('originDeltaAfterRelease', 'no origin after release'),
  zero('originUnderTransaction', 'no I/O under tx'),
];

/** Compare with one PRIVATE operand (left or right) and one committed writable member sharing document/scope. */
function compareRace(id: string, action: Control) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const operand = need(stage.seededArtifact, 'seededArtifact') as ArtifactRef;
    let originAtHold = -1;
    const { result, error, composed, bodyTerminal } = await paused(id, readRoute(), host,
      (c) => (c.service.mission({ scope: stage.scope as never, view: stage.view as never }).compare as (i: never) => Promise<unknown>)(
        need(stage.compareInput, 'compareInput') as never),
      async (hc) => { originAtHold = ownStarts(hc); await stage.control[action](); });
    const after = await readStageData(control, stage.stageId, stage.invocationId);
    return {
      ...bodyObs(bodyTerminal),
      originAtHoldIsActualD01: originAtHold >= 1,
      returnedContent: result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      privateOperandActiveAfter: after.active.some((x) => x.artifactId === operand.artifactId && x.versionId === operand.versionId),
      originDeltaAfterRelease: ownStarts(composed) - originAtHold,
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
  });
}
const compareDisc = (): NativeDiscriminator[] => [
  D('bodyTerminalObserved', 'ledger proves the original compare read reached its real body-terminal BEFORE the control ran', true),
  D('originAtHoldIsActualD01', 'actual D01 compare I/O settled before the final snapshot', true),
  D('returnedContent', 'no equality/body/consultation returned on final authorization failure', false),
  D('refusalCode', 'selected private operand no longer the active pointer', 'not-found'),
  D('privateOperandActiveAfter', 'selected candidate version no longer active', false),
  zero('originDeltaAfterRelease', 'no origin after release'),
  zero('originUnderTransaction', 'no I/O under tx'),
];
/** SEPARATE negative: crossed document/scope refused in the capture tx, BEFORE any origin. */
async function executeCompareCrossed(host: NativeMutationHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a4-compare-crossed-document-refused';
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    const originBefore = await originTotal(host);
    const c = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    let returned = false;
    const code = await refusalOf(async () => runFixtureInvocation(id, async () => {
      const r = await (c.service.mission({ scope: stage.scope as never, view: stage.view as never }).compare as (i: never) => Promise<unknown>)(
        need(stage.crossedCompareInput, 'crossedCompareInput') as never);
      returned = r !== undefined;
      return r;
    }));
    return {
      refusalCode: code,
      returnedContent: returned,
      originDelta: (await originTotal(host)) - originBefore,
      rowDelta: sumDiff(base, await mutationRows(control)),
      originUnderTransaction: noTx(c),
    };
  });
}

/** Seal race: original public seal paused before the commit tx (library.seal ordinal 2); real competing transition. */
function sealRace(id: string, action: Control) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    let originAtHold = -1;
    const { result, error, composed } = await paused(id, sealRoute(), host,
      (c) => sealCall(c, stage, need(stage.sealBody, 'sealBody')),
      async (hc) => { originAtHold = ownStarts(hc); await stage.control[action](); });
    const after = await mutationRows(control);
    const data = await readStageData(control, stage.stageId, stage.invocationId);
    return {
      originAtHoldIsActualD01: originAtHold >= 1,
      sealReturned: result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      sealRowDelta: (after.library_seal ?? 0) - (base.library_seal ?? 0),
      stageStateAfter: data.state,
      originDeltaAfterRelease: ownStarts(composed) - originAtHold,
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
  });
}
const sealDisc = (code: string): NativeDiscriminator[] => [
  D('originAtHoldIsActualD01', 'seal artifact verification D01 I/O settled (verify tx done) before commit', true),
  D('sealReturned', 'no seal returned', false),
  D('refusalCode', 'commit tx refusal (production category)', code),
  zero('sealRowDelta', 'no seal row'),
  D('stageStateAfter', 'stage stays open (not sealed)', 'open'),
  zero('originDeltaAfterRelease', 'no origin after release'),
  zero('originUnderTransaction', 'no I/O under tx'),
];
/** After a REAL seal, a previously issued legitimate mutation refuses; no origin, no mutation row. */
async function executeSealedThenMutation(host: NativeMutationHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a4-sealed-then-mutation-refused';
    const stage = await host.mutationSeed.seedMutationStage(id);
    await stage.control.seal();
    const sealedRows = await mutationRows(control);
    const originBefore = await originTotal(host);
    const c = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    const code = await refusalOf(() => runFixtureInvocation(id, () => mutate(c, stage, 'createScratch')));
    const data = await readStageData(control, stage.stageId, stage.invocationId);
    return {
      sealRowCount: sealedRows.library_seal ?? -1,
      refusalCode: code,
      originDelta: (await originTotal(host)) - originBefore,
      mutationStatus: statusOf(data),
      stageState: data.state,
      originUnderTransaction: noTx(c),
    };
  });
}

function ackLoss(id: string, kind: RequestKey, ordinal: number, expectOrigin: number) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const originBefore = await originTotal(host);
    const code = await suppressed(id, route(P.mutation, ordinal, 'after-commit', 'suppress-ack'), host, (c) => mutate(c, stage, kind));
    const afterLoss = await mutationRows(control);
    const originAfterLoss = (await originTotal(host)) - originBefore;
    const retry = host.compose({ scenarioId: `${id}-retry`, barrier: null, variant: 'original' });
    const retried = await refusalOf(() => runFixtureInvocation(`${id}-retry`, () => mutate(retry, stage, kind)));
    const afterRetry = await mutationRows(control);
    return {
      ackLossCode: code,
      ackLossIsTypedDb: code.startsWith('db:'),
      originAfterLoss: originAfterLoss,
      originExpectedAfterLoss: originAfterLoss === expectOrigin,
      mutationRowsAfterLoss: afterLoss.library_mutation ?? -1,
      mutationRowsAfterRetry: afterRetry.library_mutation ?? -1,
      chargeRowsStableOnRetry: afterRetry.library_budget_charge === afterLoss.library_budget_charge,
      noDuplicateEffect: (afterRetry.library_artifact_version ?? 0) - (afterLoss.library_artifact_version ?? 0) <= 1,
      retryOutcomeRecorded: retried.length > 0,
      originUnderTransaction: noTx(retry),
    };
  });
}
/**
 * Verified from src/server/workbench.ts: reserveMutation, issueConfirmedMutationPermit and runMutationSettleTransaction all
 * catch the managed-transaction failure in `propagateTransactionError`, which maps DatabaseTransactionError(commit-unknown)
 * to LibraryError('uncertain'). The PUBLIC category is therefore 'uncertain' for all three; the typed DB category is a
 * SEPARATE discriminator (ackLossIsTypedDb, expected false because the typed error never escapes mutate()).
 */
const ackDisc = (): NativeDiscriminator[] => [
  D('ackLossCode', 'public category of the caller ACK loss after REAL commit (propagateTransactionError)', 'uncertain'),
  D('ackLossIsTypedDb', 'typed DB category (db:commit-unknown) does not escape the public mutate path', false),
  D('originExpectedAfterLoss', 'origin count matches the committed phase', true),
  D('mutationRowsAfterLoss', 'one mutation row committed', 1),
  D('mutationRowsAfterRetry', 'retry reuses the row', 1),
  D('chargeRowsStableOnRetry', 'no new charge', true),
  D('noDuplicateEffect', 'at most one artifact version', true),
  zero('originUnderTransaction', 'no I/O under tx'),
];

function revisionCase(id: string, kind: RequestKey, settleOrdinal: number, evidence: boolean) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    const originBefore = await originTotal(host);
    const composed = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    const code = await refusalOf(() => runFixtureInvocation(id, () => mutate(composed, stage, kind)));
    const after = await mutationRows(control);
    return {
      revisedFromRetainedMetadata: code === 'no-refusal',
      versionRowDelta: (after.library_artifact_version ?? 0) - (base.library_artifact_version ?? 0),
      originAtLeastOneWrite: (await originTotal(host)) - originBefore >= 1,
      settleOrdinalDeclared: settleOrdinal,
      evidenceCase: evidence,
      originUnderTransaction: noTx(composed),
    };
  });
}
const revDisc = (ordinal: number, evidence: boolean): NativeDiscriminator[] => [
  D('revisedFromRetainedMetadata', 'revision accepted using retained metadata', true),
  D('versionRowDelta', 'exactly one new version row', 1),
  D('originAtLeastOneWrite', 'actual D01 write observed', true),
  D('settleOrdinalDeclared', 'declared settle ordinal', ordinal),
  D('evidenceCase', 'evidence variant flag', evidence),
  zero('originUnderTransaction', 'no I/O under tx'),
];

async function executeStageReplay(host: NativeMutationHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a4-exact-stage-replay';
    const stage = await host.mutationSeed.seedMutationStage(id);
    const c1 = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    await runFixtureInvocation(id, () => mutate(c1, stage, 'createScratch'));
    const rows = await mutationRows(control);
    const origin = await originTotal(host);
    const c2 = host.compose({ scenarioId: `${id}-replay`, barrier: null, variant: 'original' });
    await runFixtureInvocation(`${id}-replay`, () => mutate(c2, stage, 'createScratch'));
    return {
      rowDeltaOnReplay: sumDiff(rows, await mutationRows(control)),
      originDeltaOnReplay: (await originTotal(host)) - origin,
      replayRefusalNone: true,
      originUnderTransaction: noTx(c2),
    };
  });
}

async function executeNoIoUnderTx(host: NativeMutationHost): Promise<NativeObservations> {
  return sessions(host, async () => {
    const id = 'a4-service-counters-no-io-under-tx';
    const stage = await host.mutationSeed.seedMutationStage(id);
    const before = await originTotal(host);
    const c = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    await runFixtureInvocation(id, () => mutate(c, stage, 'createScratch'));
    return {
      originObserved: c.observations.origin.length,
      originMatchesHandler: c.observations.origin.length >= 1 && (await originTotal(host)) - before >= 1,
      originUnderTransaction: c.observations.originUnderTransaction.length,
      observerErrors: c.observations.observerErrors.length,
    };
  });
}

const SC = O.scratch;
// ------------------------------------------------------------------ R12-06 part c: real recovery custody ports
/**
 * Recovery custody of the A4 mutation cases. No raw state control exists: holder state is only ever READ from the
 * production-written `library_mutation.permit_state`. Recovery ordinals are derived from src/server/workbench.ts
 * issueRecoveredMutationPermit (preview read 0, view read 1, loadPending read 2, namespace read 3, permit tx 4).
 */
export const NATIVE_RECOVERY_ORDINALS = { preview: 0, view: 1, readPending: 2, readNamespace: 3, permit: 4 } as const;
export const MUTATION_CUSTODY_PAUSE_POINT = 'permit-confirmed-before-origin' as const;

export class NativeMutationCustodyHold extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'NativeMutationCustodyHold'; this.code = code; }
}
const hold = (code: string): NativeMutationCustodyHold => new NativeMutationCustodyHold(code);

export type MutationCheckpointDraft = Readonly<{
  key: string; namespace: string; sqlStateDigest: string; originDelta: number;
  holderState?: 'stopped' | 'returned'; attemptNumber?: 1 | 2;
}>;
export type MutationCustodyGate = Readonly<{ pause: (point: typeof MUTATION_CUSTODY_PAUSE_POINT, draft?: MutationCheckpointDraft) => Promise<void> }>;
export type MutationRecovery = Readonly<{ receipt: NativeMutationReceipt; ledger: Readonly<{ originDelta: number; permitDelta: number }> }>;
export type MutationCustodyPorts = Readonly<{
  first: (host: NativeMutationHost, gate?: MutationCustodyGate) => Promise<MutationCheckpointDraft>;
  second?: (host: NativeMutationHost, checkpoint: NativeCheckpoint) => Promise<MutationCheckpointDraft>;
  holder?: (host: NativeMutationHost, gate: MutationCustodyGate) => Promise<NativeMutationReceipt>;
  recover: (host: NativeMutationHost, checkpoint: NativeCheckpoint) => Promise<MutationRecovery>;
}>;

type Att = Readonly<Record<string, unknown>>;
export type MutationCapture = Readonly<{
  stageId: string; invocationId: string; requestDigest: string; key: string; namespace: string; sqlStateDigest: string;
  status: string; attemptCount: number; attempts: readonly Att[];
  scope: Readonly<{ ownerId: string; campaignId: string; operationId: string; missionId: string }>;
}>;
const HEX64_RE = /^[0-9a-f]{64}$/;
const KEY_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{64})$/;
const latest = (c: MutationCapture): Att | undefined => c.attempts[c.attempts.length - 1];

/** Retained SQL of the EXACT invocation: key, namespace and state digest are row values, never labels. */
export async function readMutationCapture(control: NativeSql, invocationId: string): Promise<MutationCapture> {
  const rows = (await control.query(
    `SELECT m.stage_id::text AS stage_id, m.invocation_id::text AS invocation_id, m.status AS status, m.request_digest AS request_digest,
            m.namespace_digest AS namespace_digest, m.attempt_count AS attempt_count, m.permit_state::text AS permit_state_text,
            to_jsonb(m)::text AS m_json, to_jsonb(s)::text AS s_json, s.owner_id AS owner_id, s.campaign_id::text AS campaign_id,
            s.operation_id::text AS operation_id, s.mission_id::text AS mission_id
       FROM library_mutation m JOIN library_stage s ON s.id = m.stage_id WHERE m.invocation_id = $1::uuid`, [invocationId])).rows;
  if (rows.length === 0) throw hold('retained-mutation-absent');
  if (rows.length > 1 || rows[0] === undefined) throw hold('retained-mutation-ambiguous');
  const r = rows[0];
  const digest = String(r.request_digest);
  const nsDigest = String(r.namespace_digest);
  if (!HEX64_RE.test(digest) || !HEX64_RE.test(nsDigest)) throw hold('capture-digest-malformed');
  let slots: readonly PermitSlotView[];
  try { slots = parsePermitSlots(r.permit_state_text); } catch { throw hold('permit-state-malformed'); }
  if (slots.length !== 1 || slots[0] === undefined) throw hold('permit-state-not-single-slot');
  const counts = await mutationRows(control);
  return {
    stageId: String(r.stage_id), invocationId: String(r.invocation_id), requestDigest: digest,
    key: `${String(r.invocation_id)}:${digest}`, namespace: `${String(r.stage_id)}:${nsDigest}`,
    sqlStateDigest: createHash('sha256').update(JSON.stringify({ mutation: String(r.m_json), stage: String(r.s_json), counts })).digest('hex'),
    status: String(r.status), attemptCount: Number(r.attempt_count), attempts: slots[0].attempts as readonly Att[],
    scope: { ownerId: String(r.owner_id), campaignId: String(r.campaign_id), operationId: String(r.operation_id), missionId: String(r.mission_id) },
  };
}
const draftOf = (c: MutationCapture, originDelta: number, holderState?: 'stopped' | 'returned', attemptNumber?: 1 | 2): MutationCheckpointDraft => ({
  key: c.key, namespace: c.namespace, sqlStateDigest: c.sqlStateDigest, originDelta,
  ...(holderState !== undefined ? { holderState } : {}), ...(attemptNumber !== undefined ? { attemptNumber } : {}),
});
/** Verification BEFORE any effect (reads only): the SQL rows, not the checkpoint, define key/namespace/state. */
async function verifyCheckpoint(control: NativeSql, caseId: string, checkpoint: NativeCheckpoint): Promise<MutationCapture> {
  if (checkpoint.selection.id !== caseId) throw hold('checkpoint-selection-mismatch');
  const m = KEY_RE.exec(checkpoint.key);
  if (m === null) throw hold('checkpoint-key-malformed');
  const cap = await readMutationCapture(control, m[1] as string);
  if (cap.key !== checkpoint.key) throw hold('checkpoint-key-mismatch');
  if (cap.namespace !== checkpoint.namespace) throw hold('checkpoint-namespace-mismatch');
  if (cap.sqlStateDigest !== checkpoint.sqlStateDigest) throw hold('checkpoint-state-mismatch');
  return cap;
}
const recoverOf = (c: ComposeFixtureResult, cap: MutationCapture): Promise<unknown> =>
  (c.service.recovery.recoverMutation as (s: never, k: never) => Promise<unknown>)(
    cap.scope as never, { originalId: cap.invocationId, expectedRequestDigest: cap.requestDigest } as never);
const sameIdentity = (a: Att | undefined, b: Att | undefined): boolean =>
  a !== undefined && b !== undefined && a.attemptId === b.attemptId && a.permitId === b.permitId && a.executorId === b.executorId && a.attemptNumber === b.attemptNumber;
const withoutState = (a: Att | undefined): string => JSON.stringify(a === undefined ? null : { ...a, state: null });

/** First worker of stopped/returned/cap: the real mutate to the confirmed permit; the holder state is READ afterwards. */
async function firstHolder(id: string, host: NativeMutationHost, gate: MutationCustodyGate | undefined, mode: 'stopped' | 'returned'): Promise<MutationCheckpointDraft> {
  return sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const before = await originTotal(host);
    if (mode === 'stopped') {
      let code: string;
      try { code = await suppressed(id, route(P.mutation, SC.permit, 'after-commit', 'suppress-ack'), host, (c) => mutate(c, stage, 'createScratch')); } catch { throw hold('first-barrier-not-triggered'); }
      if (code !== 'uncertain') throw hold(`first-ack-not-suppressed:${code}`);
    } else {
      if (gate === undefined) throw hold('custody-gate-missing');
      const run = await paused(id, route(P.mutation, SC.permit, 'after-commit', 'pause'), host, (c) => mutate(c, stage, 'createScratch'),
        async () => { await gate.pause(MUTATION_CUSTODY_PAUSE_POINT); });
      const code = run.error === undefined ? 'none' : errorCode(run.error);
      if (code !== 'uncertain') throw hold(`origin-failure-not-observed:${code}`);
    }
    const cap = await readMutationCapture(control, stage.invocationId);
    const a = latest(cap);
    if (cap.invocationId !== stage.invocationId || cap.status !== 'pending' || cap.attempts.length !== 1 || a?.attemptNumber !== 1) throw hold('first-attempt-not-recorded');
    if (mode === 'stopped' && a.state !== 'issued') throw hold('issued-holder-not-recorded');
    if (mode === 'returned' && (a.state !== 'returned' || typeof a.outcomeCode !== 'string')) throw hold('returned-state-not-recorded');
    return draftOf(cap, (await originTotal(host)) - before, mode, 1);
  });
}

/** Exact recovery of the SQL-reconstructed key by a fresh executor; the original attempt history must survive. */
function recoverSucceeds(id: string, prior: 'stopped' | 'returned') {
  return (host: NativeMutationHost, checkpoint: NativeCheckpoint): Promise<MutationRecovery> => sessions(host, async (control) => {
    const cap = await verifyCheckpoint(control, id, checkpoint);
    const a0 = latest(cap);
    if (cap.status !== 'pending' || cap.attempts.length !== 1 || a0?.state !== (prior === 'stopped' ? 'issued' : 'returned')) throw hold('prior-holder-state-mismatch');
    const dataBefore = await readStageData(control, cap.stageId, cap.invocationId);
    const rowsBefore = await mutationRows(control);
    const originBefore = await originTotal(host);
    const c = host.compose({ scenarioId: `${id}-recover`, barrier: null, variant: 'original' });
    const code = await refusalOf(() => runFixtureInvocation(`${id}-recover`, () => recoverOf(c, cap)));
    const after = await readMutationCapture(control, cap.invocationId);
    const dataAfter = await readStageData(control, cap.stageId, cap.invocationId);
    const rowsAfter = await mutationRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const first = after.attempts[0];
    const second = after.attempts[1];
    const observed: NativeObservations = {
      checkpointMatchesSql: true, recoveryCode: code === 'no-refusal' ? 'none' : code, recoveryIsTypedDb: code.startsWith('db:'),
      recoveryOriginDelta: originDelta,
      originalAttemptIdentityUnchanged: sameIdentity(a0, first),
      originalAttemptStateAfter: String(first?.state),
      originalAttemptOtherFieldsUnchanged: withoutState(a0) === withoutState(first),
      attemptsAfter: after.attempts.length, attemptCountAfter: after.attemptCount,
      newAttemptNumber: Number(second?.attemptNumber ?? -1), newAttemptState: String(second?.state),
      newAttemptExecutorDiffers: second !== undefined && second.executorId !== a0?.executorId,
      statusAfter: after.status,
      mutationRowDelta: (rowsAfter.library_mutation ?? 0) - (rowsBefore.library_mutation ?? 0),
      newActiveVersions: stageDelta(dataBefore, dataAfter).newActiveVersions,
      originUnderTransaction: noTx(c),
    };
    return { receipt: evaluateNativeMutationCase(caseDef(id), observed), ledger: { originDelta, permitDelta: Math.max(0, after.attempts.length - cap.attempts.length) } };
  });
}
const caseDef = (id: string): NativeMutationCaseDefinition => NATIVE_MUTATION_CASES.find((x) => x.id === id) as NativeMutationCaseDefinition;
const recoverSucceedsDisc = (prior: 'stopped' | 'returned'): NativeDiscriminator[] => [
  D('checkpointMatchesSql', 'retained SQL key/namespace/state digest equal the checkpoint BEFORE any effect', true),
  D('recoveryCode', 'exact recovery of the retained key succeeds', 'none'),
  D('recoveryIsTypedDb', 'no typed DB failure', false),
  D('recoveryOriginDelta', 'recovery worker sent exactly one origin write', 1),
  D('originalAttemptIdentityUnchanged', 'original attempt id/permit/executor/number unchanged', true),
  D('originalAttemptStateAfter', 'original attempt keeps its production state', prior === 'stopped' ? 'retired-unknown' : 'returned'),
  D('originalAttemptOtherFieldsUnchanged', 'original attempt history unchanged apart from the retirement', true),
  D('attemptsAfter', 'exactly one new attempt', 2), D('attemptCountAfter', 'attempt_count equals actual attempts', 2),
  D('newAttemptNumber', 'second attempt', 2), D('newAttemptState', 'second attempt verified', 'verified'),
  D('newAttemptExecutorDiffers', 'fresh executor', true), D('statusAfter', 'mutation settles', 'applied'),
  zero('mutationRowDelta', 'no new mutation row (never reseeded)'), D('newActiveVersions', 'exactly one new active version', 1),
  zero('originUnderTransaction', 'no I/O under tx'),
];

/** Recovery that must be REFUSED before any origin (attempt cap, live holder): history and row unchanged. */
function recoverRefused(id: string, expectBefore: number, requireIssuedAttempt: number) {
  return (host: NativeMutationHost, checkpoint: NativeCheckpoint): Promise<MutationRecovery> => sessions(host, async (control) => {
    const cap = await verifyCheckpoint(control, id, checkpoint);
    const a = latest(cap);
    if (cap.status !== 'pending' || cap.attempts.length !== expectBefore || a?.state !== 'issued' || a.attemptNumber !== requireIssuedAttempt) throw hold('prior-holder-state-mismatch');
    const rowsBefore = await mutationRows(control);
    const originBefore = await originTotal(host);
    const c = host.compose({ scenarioId: `${id}-recover`, barrier: null, variant: 'original' });
    const code = await refusalOf(() => runFixtureInvocation(`${id}-recover`, () => recoverOf(c, cap)));
    const after = await readMutationCapture(control, cap.invocationId);
    const rowsAfter = await mutationRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const observed: NativeObservations = {
      checkpointMatchesSql: true, attemptsBefore: cap.attempts.length,
      recoveryRefusalCode: code, recoveryRefusalIsTypedDb: code.startsWith('db:'),
      recoveryOriginDelta: originDelta,
      attemptHistoryUnchanged: JSON.stringify(after.attempts) === JSON.stringify(cap.attempts),
      attemptCountAfter: after.attemptCount, statusAfter: after.status,
      mutationRowDelta: (rowsAfter.library_mutation ?? 0) - (rowsBefore.library_mutation ?? 0),
      originUnderTransaction: noTx(c),
    };
    return { receipt: evaluateNativeMutationCase(caseDef(id), observed), ledger: { originDelta, permitDelta: Math.max(0, after.attempts.length - cap.attempts.length) } };
  });
}
const recoverRefusedDisc = (attempts: number): NativeDiscriminator[] => [
  D('checkpointMatchesSql', 'retained SQL equals the checkpoint BEFORE any effect', true),
  D('attemptsBefore', 'actual attempts retained before the refused recovery', attempts),
  D('recoveryRefusalCode', 'production refusal (issuePermit/recovery eligibility: not-eligible)', 'not-eligible'),
  D('recoveryRefusalIsTypedDb', 'public LibraryError, not a typed DB failure', false),
  zero('recoveryOriginDelta', 'per-worker ledger: no origin'),
  D('attemptHistoryUnchanged', 'no new attempt, original history unchanged', true),
  D('attemptCountAfter', 'permit_state attempt count unchanged', attempts),
  D('statusAfter', 'mutation stays pending', 'pending'), zero('mutationRowDelta', 'no row change'), zero('originUnderTransaction', 'no I/O under tx'),
];

/** a4-recovery-attempt-cap second worker: recovers attempt 1 to a SECOND confirmed permit, ACK suppressed, then stops. */
async function secondHolder(id: string, host: NativeMutationHost, checkpoint: NativeCheckpoint): Promise<MutationCheckpointDraft> {
  return sessions(host, async (control) => {
    const cap = await verifyCheckpoint(control, id, checkpoint);
    const a0 = latest(cap);
    if (checkpoint.holderState !== 'stopped' || checkpoint.attemptNumber !== 1) throw hold('attempt-1-holder-not-recorded');
    if (cap.status !== 'pending' || cap.attempts.length !== 1 || a0?.state !== 'issued' || a0.attemptNumber !== 1) throw hold('prior-holder-state-mismatch');
    const before = await originTotal(host);
    const controller = ctl(`${id}-second`, route(P.mutation, NATIVE_RECOVERY_ORDINALS.permit, 'after-commit', 'suppress-ack'));
    const c = host.compose({ scenarioId: `${id}-second`, barrier: controller, variant: 'original' });
    let code = 'no-error';
    try { await runFixtureInvocation(`${id}-second`, () => recoverOf(c, cap)); } catch (e) { code = errorCode(e); }
    try { controller.assertTriggered(); } catch { throw hold('second-barrier-not-triggered'); }
    if (code !== 'uncertain') throw hold(`second-ack-not-suppressed:${code}`);
    const after = await readMutationCapture(control, cap.invocationId);
    const a1 = latest(after);
    if (after.status !== 'pending' || after.attempts.length !== 2 || a1?.attemptNumber !== 2 || a1.state !== 'issued') throw hold('second-attempt-not-recorded');
    if (after.attempts[0]?.state !== 'retired-unknown' || !sameIdentity(a0, after.attempts[0])) throw hold('first-attempt-history-changed');
    const originDelta = (await originTotal(host)) - before;
    if (originDelta !== 0) throw hold('second-origin-unexpected');
    return draftOf(after, originDelta, 'stopped', 2);
  });
}

/** a4-recovery-holder-alive holder: pauses after the confirmed permit with NO stopped receipt, then finishes normally. */
async function aliveHolder(id: string, host: NativeMutationHost, gate: MutationCustodyGate): Promise<NativeMutationReceipt> {
  return sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const before = await originTotal(host);
    let atPause: MutationCapture | undefined;
    let originAtPause = -1;
    const run = await paused(id, route(P.mutation, SC.permit, 'after-commit', 'pause'), host, (c) => mutate(c, stage, 'createScratch'), async () => {
      atPause = await readMutationCapture(control, stage.invocationId);
      originAtPause = (await originTotal(host)) - before;
      await gate.pause(MUTATION_CUSTODY_PAUSE_POINT, draftOf(atPause, originAtPause));
    });
    const after = await readMutationCapture(control, stage.invocationId);
    const heldAttempt = atPause === undefined ? undefined : latest(atPause);
    const observed: NativeObservations = {
      holderIssuedAtPause: atPause !== undefined && atPause.status === 'pending' && atPause.attempts.length === 1 && heldAttempt?.state === 'issued',
      holderOriginAtPause: originAtPause,
      holderCode: run.error === undefined ? 'none' : errorCode(run.error),
      holderStatusAfter: after.status, holderAttemptsAfter: after.attempts.length, holderAttemptStateAfter: String(latest(after)?.state),
      holderOriginDeltaAfterRelease: (await originTotal(host)) - before - originAtPause,
      originUnderTransaction: noTx(run.composed),
    };
    return evaluateNativeMutationCase({ ...caseDef(id), discriminators: HOLDER_ALIVE_HOLDER_DISCRIMINATORS }, observed);
  });
}
export const HOLDER_ALIVE_HOLDER_DISCRIMINATORS: readonly NativeDiscriminator[] = [
  D('holderIssuedAtPause', 'confirmed permit issued and pending at the pause', true),
  zero('holderOriginAtPause', 'no origin before the release'),
  D('holderCode', 'original is released normally', 'none'),
  D('holderStatusAfter', 'original settles', 'applied'),
  D('holderAttemptsAfter', 'no second attempt created by the probe', 1),
  D('holderAttemptStateAfter', 'original attempt verified', 'verified'),
  D('holderOriginDeltaAfterRelease', 'original sends exactly its one origin', 1),
  zero('originUnderTransaction', 'no I/O under tx'),
];

/** Real ports for the four A4 custody cases; undefined for every other id (no pretence). */
export function mutationCustodyPortsOf(caseId: string): MutationCustodyPorts | undefined {
  switch (caseId) {
    case 'a4-recovery-stopped-holder':
      return { first: (host) => firstHolder(caseId, host, undefined, 'stopped'), recover: recoverSucceeds(caseId, 'stopped') };
    case 'a4-recovery-returned-holder':
      return { first: (host, gate) => firstHolder(caseId, host, gate, 'returned'), recover: recoverSucceeds(caseId, 'returned') };
    case 'a4-recovery-attempt-cap':
      return {
        first: (host) => firstHolder(caseId, host, undefined, 'stopped'),
        second: (host, checkpoint) => secondHolder(caseId, host, checkpoint),
        recover: recoverRefused(caseId, 2, 2),
      };
    case 'a4-recovery-holder-alive':
      return {
        first: () => Promise.reject(hold('live-holder-uses-holder-port')),
        holder: (host, gate) => aliveHolder(caseId, host, gate),
        recover: recoverRefused(caseId, 1, 1),
      };
    default: return undefined;
  }
}
/** Direct (single-process) execution of a custody case proves nothing: no observations => HOLD, never PASS. */
const custodyDirect = (_host: NativeMutationHost): Promise<NativeObservations> => Promise.resolve({});

/** Settle ACK lost after the REAL commit: the row is already applied, so recoverMutation refuses; exact replay returns the receipt. */
async function executeUnknownAck(host: NativeMutationHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a4-recovery-unknown-ack';
    const stage = await host.mutationSeed.seedMutationStage(id);
    const originBefore = await originTotal(host);
    const lost = await suppressed(id, route(P.mutation, SC.settle, 'after-commit', 'suppress-ack'), host, (c) => mutate(c, stage, 'createScratch'));
    const afterLoss = await readMutationCapture(control, stage.invocationId);
    const originAfterLoss = (await originTotal(host)) - originBefore;
    const rc = host.compose({ scenarioId: `${id}-recover`, barrier: null, variant: 'original' });
    const recoveryCode = await refusalOf(() => runFixtureInvocation(`${id}-recover`, () => recoverOf(rc, afterLoss)));
    const afterRecover = await readMutationCapture(control, stage.invocationId);
    const originAfterRecover = (await originTotal(host)) - originBefore;
    const replay = host.compose({ scenarioId: `${id}-replay`, barrier: null, variant: 'original' });
    let replayReturned = false;
    const replayCode = await refusalOf(async () => { replayReturned = (await runFixtureInvocation(`${id}-replay`, () => mutate(replay, stage, 'createScratch'))) !== undefined; });
    const finalCap = await readMutationCapture(control, stage.invocationId);
    return {
      ackLossCode: lost, ackLossIsTypedDb: lost.startsWith('db:'),
      statusAfterLoss: afterLoss.status, originAfterLoss,
      recoveryRefusalCode: recoveryCode, recoveryRefusalIsTypedDb: recoveryCode.startsWith('db:'),
      recoveryOriginDelta: originAfterRecover - originAfterLoss,
      attemptHistoryUnchangedByRecovery: JSON.stringify(afterRecover.attempts) === JSON.stringify(afterLoss.attempts),
      replayCode, replayReturnedReceipt: replayReturned,
      replayOriginDelta: (await originTotal(host)) - originBefore - originAfterRecover,
      attemptsFinal: finalCap.attempts.length, statusFinal: finalCap.status,
      originUnderTransaction: noTx(replay) + noTx(rc),
    };
  });
}
const unknownAckDisc = (): NativeDiscriminator[] => [
  D('ackLossCode', 'settle ACK loss: public category (propagateTransactionError)', 'uncertain'),
  D('ackLossIsTypedDb', 'typed DB category does not escape', false),
  D('statusAfterLoss', 'the settle really committed', 'applied'),
  D('originAfterLoss', 'one origin before the loss', 1),
  D('recoveryRefusalCode', 'recoverMutation refuses a settled row (status not pending)', 'not-eligible'),
  D('recoveryRefusalIsTypedDb', 'public LibraryError', false),
  zero('recoveryOriginDelta', 'refused recovery sends nothing'),
  D('attemptHistoryUnchangedByRecovery', 'attempt history unchanged', true),
  D('replayCode', 'exact replay accepted', 'no-refusal'),
  D('replayReturnedReceipt', 'replay returns the original receipt', true),
  zero('replayOriginDelta', 'replay sends nothing'),
  D('attemptsFinal', 'no new attempt', 1), D('statusFinal', 'still exactly applied', 'applied'),
  zero('originUnderTransaction', 'no I/O under tx'),
];

export const NATIVE_MUTATION_CASES: readonly NativeMutationCaseDefinition[] = [
  { id: 'a4-create-scratch-after-io-discard', proof: 'LIB-A4', title: 'Pending exclusion: competing discard of the other active artifact refuses while create is pending',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-discard'),
    execute: pendingExclusion('a4-create-scratch-after-io-discard'), discriminators: exclusionDisc('busy') },
  { id: 'a4-create-scratch-after-io-revise', proof: 'LIB-A4', title: 'Pending exclusion: competing revise of the other active artifact refuses while create is pending',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-revise'),
    execute: pendingExclusion('a4-create-scratch-after-io-revise'), discriminators: exclusionDisc('busy') },
  { id: 'a4-create-scratch-after-io-seal', proof: 'LIB-A4', title: 'Pending exclusion: seal refuses (stage pending pointer) while create is pending',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-seal'),
    execute: pendingExclusion('a4-create-scratch-after-io-seal'), discriminators: exclusionDisc('busy') },
  { id: 'a4-create-scratch-after-io-terminal', proof: 'LIB-A4', title: 'Terminal while create pending: settlement refuses, custody retained',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-terminal'),
    execute: terminalPending('a4-create-scratch-after-io-terminal', SC.settle), discriminators: terminalDisc() },
  { id: 'a4-revise-member-after-io-terminal', proof: 'LIB-A4', title: 'Terminal while revise-member pending (settle ordinal shifted by parent read)',
    routes: [route(P.mutation, O.reviseMember.settle, 'before')], budget: BUDGET('a4-member-terminal'),
    execute: terminalPending('a4-revise-member-after-io-terminal', O.reviseMember.settle), discriminators: terminalDisc() },
  { id: 'a4-read-race-discard', proof: 'LIB-A4', title: 'A2 readArtifact in flight: discard of the selected private candidate fails the final snapshot',
    routes: [readRoute()], budget: BUDGET('a4-read-discard'),
    execute: readRace('a4-read-race-discard', 'discardPrivate', 'selected', { code: 'not-found', state: 'open', selectedActive: false }),
    discriminators: readDisc({ code: 'not-found', state: 'open', selectedActive: false, returned: false, unrelatedActive: true }) },
  { id: 'a4-read-race-supersede', proof: 'LIB-A4', title: 'A2 readArtifact in flight: competing revise supersedes the selected version',
    routes: [readRoute()], budget: BUDGET('a4-read-supersede'),
    execute: readRace('a4-read-race-supersede', 'competingRevise', 'selected', { code: 'not-found', state: 'open', selectedActive: false }),
    discriminators: readDisc({ code: 'not-found', state: 'open', selectedActive: false, returned: false, unrelatedActive: true }) },
  { id: 'a4-read-race-seal', proof: 'LIB-A4', title: 'A2 readArtifact in flight: real seal (stage no longer open) fails the final snapshot',
    routes: [readRoute()], budget: BUDGET('a4-read-seal'),
    execute: readRace('a4-read-race-seal', 'seal', 'selected', { code: 'not-eligible', state: 'sealed', selectedActive: true }),
    discriminators: readDisc({ code: 'not-eligible', state: 'sealed', selectedActive: true, returned: false, unrelatedActive: true }) },
  { id: 'a4-read-unrelated-after-discard', proof: 'LIB-A4', title: 'A2 readArtifact of an UNRELATED active pointer succeeds while another artifact is discarded',
    routes: [readRoute()], budget: BUDGET('a4-read-unrelated'),
    execute: readRace('a4-read-unrelated-after-discard', 'discardPrivate', 'unrelated', { code: 'none', state: 'open', selectedActive: false }),
    discriminators: readDisc({ code: 'none', state: 'open', selectedActive: false, returned: true, unrelatedActive: true }) },
  { id: 'a4-compare-private-left-discard', proof: 'LIB-A4', title: 'Compare: private LEFT operand discarded after actual compare I/O, before the final snapshot',
    routes: [readRoute()], budget: BUDGET('a4-compare-left-discard'),
    execute: compareRace('a4-compare-private-left-discard', 'discardPrivate'), discriminators: compareDisc() },
  { id: 'a4-compare-private-right-supersede', proof: 'LIB-A4', title: 'Compare: private RIGHT operand superseded after actual compare I/O, before the final snapshot',
    routes: [readRoute()], budget: BUDGET('a4-compare-right-supersede'),
    execute: compareRace('a4-compare-private-right-supersede', 'competingRevise'), discriminators: compareDisc() },
  { id: 'a4-compare-crossed-document-refused', proof: 'LIB-A4', title: 'Compare of crossed documents refused in the capture tx before any origin',
    routes: [], budget: BUDGET('a4-compare-crossed'), execute: executeCompareCrossed,
    discriminators: [D('refusalCode', 'capture-tx same scope+document check', 'invalid-input'), D('returnedContent', 'nothing returned', false),
      zero('originDelta', 'zero origin delta'), zero('rowDelta', 'read-only'), zero('originUnderTransaction', 'no I/O under tx')] },
  { id: 'a4-seal-after-io-discard', proof: 'LIB-A4', title: 'Seal commit refused after private discard of the selected candidate post body verification',
    routes: [sealRoute()], budget: BUDGET('a4-seal-discard'),
    execute: sealRace('a4-seal-after-io-discard', 'discardPrivate'), discriminators: sealDisc('not-found') },
  { id: 'a4-seal-after-io-revise', proof: 'LIB-A4', title: 'Seal commit refused after the selected candidate is superseded post body verification',
    routes: [sealRoute()], budget: BUDGET('a4-seal-revise'),
    execute: sealRace('a4-seal-after-io-revise', 'competingRevise'), discriminators: sealDisc('not-found') },
  { id: 'a4-seal-after-io-terminal', proof: 'LIB-A4', title: 'Seal commit refused after terminal post body verification',
    routes: [sealRoute()], budget: BUDGET('a4-seal-terminal'),
    execute: sealRace('a4-seal-after-io-terminal', 'terminate'), discriminators: sealDisc('not-eligible') },
  { id: 'a4-sealed-then-mutation-refused', proof: 'LIB-A4', title: 'After a real seal a previously issued mutation refuses with no origin',
    routes: [], budget: BUDGET('a4-sealed-mutation'), execute: executeSealedThenMutation,
    discriminators: [D('sealRowCount', 'one real seal row', 1), D('refusalCode', 'reserve tx: stage not open', 'not-eligible'), zero('originDelta', 'zero origin'),
      D('mutationStatus', 'no mutation row created', 'absent'), D('stageState', 'stage sealed', 'sealed'), zero('originUnderTransaction', 'no I/O under tx')] },
  { id: 'a4-exact-stage-replay', proof: 'LIB-A4', title: 'Exact replay of a settled invocation: no rows, no origin',
    routes: [], budget: BUDGET('a4-stage-replay'), execute: executeStageReplay,
    discriminators: [zero('rowDeltaOnReplay', 'no rows'), zero('originDeltaOnReplay', 'no origin'), D('replayRefusalNone', 'replay accepted', true), zero('originUnderTransaction', 'no I/O under tx')] },
  { id: 'a4-lost-reserve-ack', proof: 'LIB-A4', title: 'Caller ACK loss after real reserve commit: zero origin, retry reuses row',
    routes: [route(P.mutation, SC.reserve, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-reserve-ack'),
    execute: ackLoss('a4-lost-reserve-ack', 'createScratch', SC.reserve, 0), discriminators: ackDisc() },
  { id: 'a4-lost-permit-ack', proof: 'LIB-A4', title: 'Permit lost ACK after real commit: zero origin, no duplicate permit',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-permit-ack'),
    execute: ackLoss('a4-lost-permit-ack', 'createScratch', SC.permit, 0), discriminators: ackDisc() },
  { id: 'a4-unknown-settle-ack', proof: 'LIB-A4', title: 'Settle ACK suppressed after real commit; exact replay, no second effect',
    routes: [route(P.mutation, SC.settle, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-settle-ack'),
    execute: ackLoss('a4-unknown-settle-ack', 'createScratch', SC.settle, 1), discriminators: ackDisc() },
  { id: 'a4-recovery-holder-alive', proof: 'LIB-A4', title: 'Live attempt holder blocks recovery by a separate executor; zero extra origin, no new permit',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'pause')], budget: BUDGET('a4-holder-alive'),
    execute: custodyDirect, discriminators: recoverRefusedDisc(1) },
  { id: 'a4-recovery-stopped-holder', proof: 'LIB-A4', title: 'Observed-exit stopped holder: exact recovery of the retained key by a fresh executor',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-holder-stopped'),
    execute: custodyDirect, discriminators: recoverSucceedsDisc('stopped') },
  { id: 'a4-recovery-returned-holder', proof: 'LIB-A4', title: 'Production-recorded returned holder (origin failure): exact recovery by a fresh executor',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'pause')], budget: BUDGET('a4-holder-returned'),
    execute: custodyDirect, discriminators: recoverSucceedsDisc('returned') },
  { id: 'a4-recovery-attempt-cap', proof: 'LIB-A4', title: 'Two real confirmed attempts, then the third recovery refuses before any origin',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-attempt-cap'),
    execute: custodyDirect, discriminators: recoverRefusedDisc(2) },
  { id: 'a4-recovery-unknown-ack', proof: 'LIB-A4', title: 'Settle ACK lost after the real commit: recovery refuses a settled row; exact replay returns the receipt',
    routes: [route(P.mutation, SC.settle, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-unknown-ack'),
    execute: executeUnknownAck, discriminators: unknownAckDisc() },
  { id: 'a4-revise-scratch-retained-metadata', proof: 'LIB-A4', title: 'Revise scratch from retained revision metadata',
    routes: [], budget: BUDGET('a4-revise-scratch'), execute: revisionCase('a4-revise-scratch-retained-metadata', 'reviseScratch', SC.settle, false), discriminators: revDisc(SC.settle, false) },
  { id: 'a4-revise-candidate-retained-metadata', proof: 'LIB-A4', title: 'Revise candidate from retained revision metadata',
    routes: [], budget: BUDGET('a4-revise-candidate'), execute: revisionCase('a4-revise-candidate-retained-metadata', 'reviseCandidate', O.candidate.settle, false), discriminators: revDisc(O.candidate.settle, false) },
  { id: 'a4-revise-member-retained-metadata', proof: 'LIB-A4', title: 'Revise member from retained slot/version metadata (parent read shifts settle)',
    routes: [], budget: BUDGET('a4-revise-member'), execute: revisionCase('a4-revise-member-retained-metadata', 'reviseMember', O.reviseMember.settle, false), discriminators: revDisc(O.reviseMember.settle, false) },
  { id: 'a4-create-candidate-passage-evidence', proof: 'LIB-A4', title: 'Candidate with nonempty passage evidence: separate exact route',
    routes: [], budget: BUDGET('a4-candidate-evidence'), execute: revisionCase('a4-create-candidate-passage-evidence', 'createCandidateWithEvidence', O.candidate.settle, true), discriminators: revDisc(O.candidate.settle, true) },
  { id: 'a4-service-counters-no-io-under-tx', proof: 'LIB-A4', title: 'Selected scoped service counters; no I/O under a transaction',
    routes: [], budget: BUDGET('a4-no-io-tx'), execute: executeNoIoUnderTx,
    discriminators: [D('originMatchesHandler', 'service origin events match actual handler counts', true), zero('originUnderTransaction', 'no I/O under tx'), zero('observerErrors', 'no observer errors')] },
];

/** Same PASS/HOLD/FAIL semantics as native-history evaluateNativeCase (missing => HOLD, mismatch => FAIL). */
export function evaluateNativeMutationCase(
  def: NativeMutationCaseDefinition, observed: NativeObservations | undefined, failure?: unknown,
): NativeMutationReceipt {
  const base = { caseId: def.id, proof: def.proof } as const;
  if (failure !== undefined) return { ...base, status: 'FAIL', reason: `executor-error:${errorCode(failure)}`, observed: observed ?? {} };
  if (observed === undefined) return { ...base, status: 'HOLD', reason: 'no-observations', observed: {} };
  for (const d of def.discriminators) {
    if (!Object.prototype.hasOwnProperty.call(observed, d.id)) return { ...base, status: 'HOLD', reason: `missing-discriminator:${d.id}`, observed };
  }
  for (const d of def.discriminators) {
    if (observed[d.id] !== d.expected) return { ...base, status: 'FAIL', reason: `mismatch:${d.id}`, observed };
  }
  return { ...base, status: 'PASS', reason: 'all-discriminators-observed', observed };
}

export async function runNativeMutationCase(def: NativeMutationCaseDefinition, host: NativeMutationHost): Promise<NativeMutationReceipt> {
  assertAuthorized(host.target);
  try { return evaluateNativeMutationCase(def, await def.execute(host)); } catch (e) { return evaluateNativeMutationCase(def, undefined, e); }
}

// ------------------------------------------------------------------ R12-06 part a: seed port (recording-adapter proof offline)

const EXCLUSION = /^a4-create-scratch-after-io-(discard|revise|seal)$/;
/** Case -> the ONE stage kind seeded. */
export function stageKindOf(caseId: string): NativeStageKind | null {
  if (/^a4-compare-/.test(caseId)) return 'compare';
  if (/^a4-read-/.test(caseId)) return 'readRace';
  if (/^a4-seal-after-io-|^a4-sealed-then-/.test(caseId)) return 'seal';
  if (caseId === 'a4-revise-scratch-retained-metadata') return 'reviseScratch';
  if (caseId === 'a4-revise-candidate-retained-metadata') return 'reviseCandidate';
  if (caseId === 'a4-revise-member-retained-metadata' || caseId === 'a4-revise-member-after-io-terminal') return 'reviseMember';
  if (caseId === 'a4-create-candidate-passage-evidence') return 'createCandidateWithEvidence';
  return 'createScratch';
}
const unimplementedControl = (name: string) => async (): Promise<void> => { throw new JourneySeedError(`seed-unimplemented-control:${name}`); };
const BODY = 'seeded body';
const CANDIDATE_PATH = 'notes/seeded-candidate.md';

/**
 * A legitimate public discard returns {disposition:'discarded', invocationId} (src/server/workbench.ts), i.e. a SETTLED non-applied
 * receipt. Require that exact receipt for the exact invocation and REMOVAL of the selected active pointer (others unchanged).
 */
export function assertDiscardSettled(
  result: Pick<InvokeResult, 'request' | 'binding' | 'row' | 'outcome'>,
  artifact: ArtifactRef,
  before: readonly Readonly<{ artifactId: string; versionId: string }>[],
  after: readonly Readonly<{ artifactId: string; versionId: string }>[],
): void {
  const inv = String(result.request.invocationId);
  const m = result.request.mutation as { kind?: string; artifact?: ArtifactRef };
  if (m.kind !== 'discard' || m.artifact?.artifactId !== artifact.artifactId || m.artifact?.versionId !== artifact.versionId) throw new JourneySeedError('discard-request-mismatch');
  if (String(result.binding.invocationId) !== inv || String(result.row.invocationId) !== inv) throw new JourneySeedError('discard-invocation-mismatch');
  if (result.outcome.kind !== 'settled') throw new JourneySeedError(`discard-not-settled:${result.outcome.kind === 'failed' ? result.outcome.code : result.outcome.kind}`);
  const receipt = result.outcome.receipt as { disposition?: unknown; invocationId?: unknown };
  if (receipt.disposition !== 'discarded') throw new JourneySeedError('discard-receipt-disposition');
  if (String(receipt.invocationId) !== inv) throw new JourneySeedError('discard-receipt-invocation');
  if (!before.some((x) => x.artifactId === artifact.artifactId && x.versionId === artifact.versionId)) throw new JourneySeedError('discard-pointer-absent-before');
  if (after.some((x) => x.artifactId === artifact.artifactId)) throw new JourneySeedError('discard-pointer-still-active');
  const others = before.filter((x) => x.artifactId !== artifact.artifactId);
  if (JSON.stringify(others) !== JSON.stringify(after)) throw new JourneySeedError('discard-other-pointers-changed');
}

export function createMutationSeedPort(lifecycle: SeedLifecycle): NativeMutationSeedPort {
  const data = (stageId: string, invocationId: string): Promise<NativeStageData> =>
    lifecycle.withSession(`mutation-stage-${stageId.slice(0, 8)}`, (s) => readStageData(s, stageId, invocationId));
  const revisionOf = async (stageId: string, artifact: ArtifactRef) => {
    const d = await data(stageId, artifact.versionId);
    const a = d.active.find((x) => x.artifactId === artifact.artifactId && x.versionId === artifact.versionId);
    if (a === undefined) throw new JourneySeedError('seed-active-artifact-not-in-sql');
    return { documentId: a.documentId, revisionId: a.revisionId, generation: a.generation };
  };
  const applied = (r: InvokeResult, what: string): ArtifactRef => {
    if (r.outcome.kind !== 'applied') throw new JourneySeedError(`seed-mutation-not-applied:${what}:${r.outcome.kind === 'failed' ? r.outcome.code : r.outcome.kind}`);
    return r.outcome.artifact;
  };
  const open = async (caseId: string): Promise<MissionCtx> => {
    await lifecycle.preflightOpening(caseId);
    const o = await lifecycle.openMission(await lifecycle.reserveOpening(await lifecycle.admitReference(await lifecycle.reserveReference(caseId))));
    return o.ctx;
  };
  /** Real consultation of the world README (authorized read, then recordFixtureConsultation). */
  const consultReadme = async (ctx: MissionCtx) => {
    const att = ctx.grants[0]?.[0];
    if (att === undefined) throw new JourneySeedError('seed-no-grant');
    const entry = (await lifecycle.list(ctx, att, 'world/')).find((e) => e.path === 'world/README.md');
    if (entry === undefined) throw new JourneySeedError('seed-readme-not-listed');
    return lifecycle.consult(ctx, { handle: entry.handle, offset: 0, length: 5 });
  };
  const candidate = (evidence: EvidenceRef, title = 'Seeded', body = BODY): Mutation =>
    ({ kind: 'create-candidate', path: CANDIDATE_PATH, role: 'lore', title, provenance: [evidence], body }) as Mutation;

  const revisionIn = async (stageId: string, artifact: ArtifactRef): Promise<unknown> => revisionOf(stageId, artifact);
  /** Real control actions. seal: pre-stored body when given, else real seal-only (storeFixtureBody + public seal). */
  function buildControl(
    ctx: MissionCtx, stageId: string, seed: ArtifactRef | null, evidence: EvidenceRef | null,
    sealBody: unknown, record: ConsultationRecord | null,
  ): NativeMutationStage['control'] {
    const needArtifact = (what: string): ArtifactRef => {
      if (seed === null) throw new JourneySeedError(`control-precondition-absent:${what}:no-active-artifact`);
      return seed;
    };
    return {
      discardPrivate: async () => {
        const a = needArtifact('discardPrivate');
        const activeOf = () => lifecycle.withSession(`discard-active-${stageId.slice(0, 8)}`, async (sx) =>
          (await sx.query(`SELECT artifact_id, version_id FROM library_active_artifact WHERE stage_id = $1::uuid ORDER BY artifact_id`, [stageId])).rows
            .map((r) => ({ artifactId: String(r.artifact_id), versionId: String(r.version_id) })));
        const before = await activeOf();
        const result = await lifecycle.invoke(ctx, { kind: 'discard', artifact: a });
        assertDiscardSettled(result, a, before, await activeOf());
      },
      competingRevise: async () => {
        const a = needArtifact('competingRevise');
        const expectedRevision = await revisionIn(stageId, a);
        const m = (evidence === null
          ? { kind: 'revise-scratch', artifact: a, expectedRevision, body: 'competing body' }
          : { kind: 'revise-candidate', artifact: a, expectedRevision, title: 'Competing', provenance: [evidence], body: 'competing body' }) as Mutation;
        applied(await lifecycle.invoke(ctx, m), 'competing-revise');
      },
      seal: async () => {
        if (sealBody !== null) {
          await ctx.composed.service.publication.seal({ scope: ctx.scope, body: sealBody as never });
          return;
        }
        const a = needArtifact('seal');
        await lifecycle.sealOnly(ctx, {
          title: 'Sealed', paragraphs: ['sealed passage'], selected: [a],
          evidence: evidence === null ? [] : [evidence], consultations: record === null ? [] : [record],
        });
      },
      terminate: () => lifecycle.terminate(ctx),
      revokeOperandA: unimplementedControl('revokeOperandA'),
      revokeOperandB: unimplementedControl('revokeOperandB'),
    };
  }
  const sceneOf = (a: ArtifactRef, ev: EvidenceRef, rec: ConsultationRecord) =>
    ({ title: 'Sealed', paragraphs: ['sealed passage'], selected: [a], evidence: [ev], consultations: [rec] });

  /** Pending-exclusion seed: active candidate A, then BOTH the original createScratch and the competing action prepared at the same fence. */
  async function seedExclusion(caseId: string): Promise<NativeMutationStage> {
    const ctx = await open(caseId);
    const c1 = await consultReadme(ctx);
    const A = applied(await lifecycle.invoke(ctx, candidate(c1.evidence)), 'create-candidate');
    const expectedRevision = await revisionOf(A.stageId, A);
    const which = (EXCLUSION.exec(caseId) as RegExpExecArray)[1] as 'discard' | 'revise' | 'seal';
    let sealBody: unknown = null;
    if (which === 'seal') sealBody = (await lifecycle.storeSceneBody(ctx, sceneOf(A, c1.evidence, c1.record))).body;
    const issued = await lifecycle.issue(ctx, { kind: 'create-scratch', title: 'Seeded', body: BODY });
    let competing: NativeMutationStage['competing'];
    if (which === 'seal') competing = { kind: 'seal', request: null, body: sealBody };
    else {
      const m = (which === 'discard'
        ? { kind: 'discard', artifact: A }
        : { kind: 'revise-candidate', artifact: A, expectedRevision, title: 'Competing', provenance: [c1.evidence], body: 'competing body' }) as Mutation;
      competing = { kind: which, request: (await lifecycle.issue(ctx, m)).request, body: null };
    }
    const stageId = issued.binding.stageId;
    const invocationId = String(issued.request.invocationId);
    const seedData = await data(stageId, invocationId);
    if (seedData.pendingInvocationId !== null) throw new JourneySeedError('seed-stage-pending-pointer');
    if (seedData.mutation !== 'absent') throw new JourneySeedError('seed-mutation-row-preexists');
    if (seedData.fence !== issued.request.expectedFence || seedData.state !== 'open') throw new JourneySeedError('seed-fence-mismatch');
    return {
      kind: 'createScratch', caseId, scope: ctx.scope, view: ctx.view, ctx, stageId, invocationId, requests: { createScratch: issued.request },
      issued, seededArtifact: A, expectedRevision, evidence: c1.evidence, compareInput: null, crossedCompareInput: null, sealBody, unrelated: null,
      competing, dataAtSeed: seedData, controlCompositions: () => [ctx.composed as unknown as ComposeFixtureResult], control: buildControl(ctx, stageId, A, c1.evidence, sealBody, c1.record),
    };
  }

  /** Read-race / compare / seal seeds: no pending mutation; the case's own object built from actual applied artifacts. */
  async function seedExtended(caseId: string, kind: 'readRace' | 'compare' | 'seal'): Promise<NativeMutationStage> {
    let ctx = await open(caseId);
    let member: ListedEntry | null = null;
    if (kind === 'compare') {
      const c0 = await consultReadme(ctx);
      const art0 = applied(await lifecycle.invoke(ctx, candidate(c0.evidence)), 'create-candidate');
      const published = await lifecycle.publish(ctx, { title: 'O1', paragraphs: ['o1 passage'], selected: [art0], evidence: [c0.evidence], consultations: [c0.record] });
      ctx = (await lifecycle.continueMission(published)).ctx;
      const shelf = (await ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).listShelves()).find((s) => s.purpose === 'story');
      if (shelf === undefined) throw new JourneySeedError('seed-story-shelf-absent');
      member = (await lifecycle.list(ctx, shelf.attachmentId as never, '')).find((e) => e.path === CANDIDATE_PATH) ?? null;
      if (member === null) throw new JourneySeedError('seed-descriptive-member-not-adopted');
    }
    const c1 = await consultReadme(ctx);
    let first: InvokeResult;
    if (kind === 'compare') {
      first = await lifecycle.invoke(ctx, { kind: 'revise-member', source: (member as ListedEntry).handle as SourceHandle, title: 'Private member revision', provenance: [c1.evidence], body: 'private member body' } as Mutation);
    } else first = await lifecycle.invoke(ctx, candidate(c1.evidence));
    const A = applied(first, kind === 'compare' ? 'revise-member' : 'create-candidate');
    let unrelated: ArtifactRef | null = null;
    if (kind !== 'seal' || true) unrelated = applied(await lifecycle.invoke(ctx, { kind: 'create-scratch', title: 'Unrelated', body: BODY }), 'create-scratch');
    const stageId = A.stageId;
    let compareInput: unknown = null;
    let crossedCompareInput: unknown = null;
    if (kind === 'compare') {
      const m = { kind: 'member', handle: (member as ListedEntry).handle };
      const a = { kind: 'artifact', artifact: A };
      compareInput = /-left-/.test(caseId) ? { left: a, right: m } : { left: m, right: a };
      crossedCompareInput = { left: m, right: { kind: 'artifact', artifact: unrelated } };
    }
    let sealBody: unknown = null;
    let issued: IssuedInvocation = undefined as never;
    const requests: Partial<Record<RequestKey, unknown>> = {};
    if (kind === 'seal') {
      sealBody = (await lifecycle.storeSceneBody(ctx, sceneOf(A, c1.evidence, c1.record))).body;
      issued = await lifecycle.issue(ctx, { kind: 'create-scratch', title: 'Issued before seal', body: BODY });
      requests.createScratch = issued.request;
    }
    const invocationId = kind === 'seal' ? String(issued.request.invocationId) : String(first.request.invocationId);
    const seedData = await data(stageId, invocationId);
    if (seedData.pendingInvocationId !== null || seedData.state !== 'open') throw new JourneySeedError('seed-stage-pending-pointer');
    if (kind === 'seal' && seedData.mutation !== 'absent') throw new JourneySeedError('seed-mutation-row-preexists');
    return {
      kind, caseId, scope: ctx.scope, view: ctx.view, ctx, stageId, invocationId, requests, issued, seededArtifact: A,
      expectedRevision: await revisionOf(stageId, A), evidence: c1.evidence, compareInput, crossedCompareInput, sealBody, unrelated,
      competing: null, dataAtSeed: seedData, controlCompositions: () => [ctx.composed as unknown as ComposeFixtureResult], control: buildControl(ctx, stageId, A, c1.evidence, sealBody, c1.record),
    };
  }

  async function seedMutationStage(caseId: string): Promise<NativeMutationStage> {
    const kind = stageKindOf(caseId);
    if (kind === null) throw new JourneySeedError('seed-unimplemented:seedMutationStage');
    if (kind === 'readRace' || kind === 'compare' || kind === 'seal') return seedExtended(caseId, kind);
    if (EXCLUSION.test(caseId)) return seedExclusion(caseId);
    let ctx = await open(caseId);
    let seededArtifact: ArtifactRef | null = null;
    let evidence: EvidenceRef | null = null;
    let expectedRevision: unknown = null;
    let issued: IssuedInvocation;
    switch (kind) {
      case 'createScratch':
        issued = await lifecycle.issue(ctx, { kind: 'create-scratch', title: 'Seeded', body: BODY });
        break;
      case 'reviseScratch': {
        seededArtifact = applied(await lifecycle.invoke(ctx, { kind: 'create-scratch', title: 'Seeded', body: BODY }), 'create-scratch');
        expectedRevision = await revisionOf(seededArtifact.stageId, seededArtifact);
        issued = await lifecycle.issue(ctx, { kind: 'revise-scratch', artifact: seededArtifact, expectedRevision, body: 'revised body' } as Mutation);
        break;
      }
      case 'createCandidateWithEvidence': {
        evidence = (await consultReadme(ctx)).evidence;
        issued = await lifecycle.issue(ctx, candidate(evidence));
        break;
      }
      case 'reviseCandidate': {
        evidence = (await consultReadme(ctx)).evidence;
        seededArtifact = applied(await lifecycle.invoke(ctx, candidate(evidence)), 'create-candidate');
        expectedRevision = await revisionOf(seededArtifact.stageId, seededArtifact);
        issued = await lifecycle.issue(ctx, { kind: 'revise-candidate', artifact: seededArtifact, expectedRevision, title: 'Revised', provenance: [evidence], body: 'revised body' } as Mutation);
        break;
      }
      case 'reviseMember': {
        // O1: a real candidate, selected into the published scene; adoption writes it as a descriptive Story member.
        const c1 = await consultReadme(ctx);
        const art = applied(await lifecycle.invoke(ctx, candidate(c1.evidence)), 'create-candidate');
        const published = await lifecycle.publish(ctx, {
          title: 'O1', paragraphs: ['o1 passage'], selected: [art], evidence: [c1.evidence], consultations: [c1.record],
        });
        // O2: continuation from the actual post-view; the adopted member is listed from the Story shelf.
        const o2 = await lifecycle.continueMission(published);
        ctx = o2.ctx;
        const storyShelf = (await ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).listShelves()).find((s) => s.purpose === 'story');
        if (storyShelf === undefined) throw new JourneySeedError('seed-story-shelf-absent');
        const member = (await lifecycle.list(ctx, storyShelf.attachmentId as never, '')).find((e) => e.path === CANDIDATE_PATH);
        if (member === undefined) throw new JourneySeedError('seed-descriptive-member-not-adopted');
        evidence = (await consultReadme(ctx)).evidence;
        issued = await lifecycle.issue(ctx, { kind: 'revise-member', source: member.handle as SourceHandle, title: 'Revised member', provenance: [evidence], body: 'revised member body' } as Mutation);
        break;
      }
    }
    const stageId = issued.binding.stageId;
    const invocationId = String(issued.request.invocationId);
    const seedData = await data(stageId, invocationId);
    if (seedData.pendingInvocationId !== null) throw new JourneySeedError('seed-stage-pending-pointer');
    if (seedData.mutation !== 'absent') throw new JourneySeedError('seed-mutation-row-preexists');
    if (seedData.fence !== issued.request.expectedFence || seedData.state !== 'open') throw new JourneySeedError('seed-fence-mismatch');
    const seed = seededArtifact;
    return {
      kind, caseId, scope: ctx.scope, view: ctx.view, ctx, stageId, invocationId, requests: { [kind]: issued.request } as NativeMutationStage['requests'],
      issued, seededArtifact, expectedRevision, evidence, compareInput: null, crossedCompareInput: null, sealBody: null, unrelated: null, competing: null,
      dataAtSeed: seedData,
      controlCompositions: () => [ctx.composed as unknown as ComposeFixtureResult], control: buildControl(ctx, stageId, seed, evidence, null, null),
    };
  }

  async function seedStaleRequest(caseId: string) {
    const ctx = await open(caseId);
    const stale = await lifecycle.issue(ctx, { kind: 'create-scratch', title: 'Stale', body: BODY });
    const advancedBy = await lifecycle.invoke(ctx, { kind: 'create-scratch', title: 'Advance', body: BODY });
    applied(advancedBy, 'advance');
    return { stale, advancedBy, ctx };
  }
  return { seedMutationStage, seedStaleRequest };
}
