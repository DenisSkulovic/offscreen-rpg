/**
 * LIB-E1-12 T03 part 1: maintained native LIB-A5 adoption race / rollback / lost-ACK case definitions.
 * SOURCE ONLY until a separately authorized native acceptance run. Nothing runs or connects at import;
 * every executor receives an injected host (authorized target brand) and an injected seed port
 * (implementation carried to T04). Scenario-local zero-based ordinals follow native-history.ts: the
 * fixture publication caller (publishFixtureCaller, the ONLY adoption authority here) runs as the first
 * and only wrapped managed transaction of its invocation, named ADOPTION_CALLER_POLICY (ordinal 0).
 * Order 1 ("control first"): barrier pauses BEFORE the caller transaction, an independent control session
 * commits revoke/cancel/owner-disable, then the caller runs and must refuse with zero adoption.
 * Order 2 ("adopt first"): the caller pauses INSIDE its real transaction after adoptPrepared wrote the
 * root/receipt (hooks.afterAdoptPrepared), the control action is started in its own session and must be
 * observed BLOCKED in pg_stat_activity (no timing guess), the caller commits, then the control commits.
 */
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { DatabaseTransactionError } from '@offscreen/db';
import type { Transaction } from '@offscreen/db';
import { nativeWritePolicy } from './native-policy.js';
import type { MissionScope, PreparedRef, ResultRef } from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';
import { nativeErrorCode as errorCode, nativeDbCategory as dbCategory } from './native-errors.js';
import type { ComposeFixtureInput, ComposeFixtureResult } from './composition.js';
import { canonicalKnowledgeViewText } from './canonical.js';
import type { SeedLifecycle, AdoptionScenario } from './native-seeds.js';
import { runFixtureInvocation } from './composition.js';
import { createFiniteBarrierController } from './fault-controller.js';
import type { FiniteBarrierController } from './fault-controller.js';
import { NATIVE_HISTORY_POLICIES, countRows, originTotal } from './native-history.js';
import type {
  NativeBarrierRoute, NativeCaseBudget, NativeCaseHost, NativeCaseStatus, NativeDiscriminator,
  NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import { assertAuthorized } from './native-target.js';
import { FIXTURE_PUBLICATION_ROLLBACK_FAULT, publishFixtureCaller } from './publication.js';
import type { PublishFixtureCallerHooks } from './publication.js';

/** Policy name of the single wrapped caller transaction (ordinal 0 of the publication invocation). */
export const ADOPTION_CALLER_POLICY = 'library.fixture-publish';
export const ADOPTION_CALLER_ORDINAL = 0;
void NATIVE_HISTORY_POLICIES;

export type NativeAdoptionProof = 'LIB-A5';
export type NativeAdoptionReceipt = Readonly<{
  caseId: string; proof: NativeAdoptionProof; status: NativeCaseStatus; reason: string; observed: NativeObservations;
}>;

/** Exact identities of the targeted campaign / stage / operation (typed seed data, not rediscovered by SQL guesses). */
export type NativeAdoptionIds = Readonly<{
  ownerId: string; campaignId: string; operationId: string; stageId: string; storyLibraryId: string; sceneId: string;
}>;
/** Prepared passage ready for adoption (result-ready operation, retained private prepared bytes). */
export type NativeAdoptionStage = Readonly<{
  scope: MissionScope;
  result: ResultRef;
  prepared: PreparedRef;
  ids: NativeAdoptionIds;
  nonEmpty: boolean;
  /** Independent control-session actions; each is its own committed transaction taking real locks. */
  control: Readonly<{
    revokeGrant: (ownPid?: ControlPidSink) => Promise<void>;
    cancelOperation: (ownPid?: ControlPidSink) => Promise<void>;
    disableOwner: (ownPid?: ControlPidSink) => Promise<void>;
  }>;
  /** ONE managed caller transaction running publishFixtureCaller (nativeWritePolicy). */
  publish: () => Promise<Readonly<{ receipt: Readonly<{ id: string; digest: string }> }>>;
  /** Compositions the control actions run through (control I/O is never exempt from the no-origin-under-tx proof). */
  controlCompositions?: () => readonly ComposeFixtureResult[];
}>;
export type NativeAdoptionSeedOptions = Readonly<{ nonEmpty?: boolean; /** second legitimate operation: distinct collections */ second?: boolean }>;
export type NativeAdoptionSeedPort = Readonly<{
  seedAdoptionStage: (caseId: string, options?: NativeAdoptionSeedOptions) => Promise<NativeAdoptionStage>;
}>;

/** Real lifecycle (shared R12-03 helpers, prepareScene NOT publish) adapted to the typed stage. */
export function createAdoptionSeedPort(lifecycle: Pick<SeedLifecycle, 'seedAdoptionScenario'>): NativeAdoptionSeedPort {
  return {
    seedAdoptionStage: async (caseId, options = {}) => {
      const sc: AdoptionScenario = await lifecycle.seedAdoptionScenario(caseId, {
        nonEmpty: options.nonEmpty === true, ...(options.second === true ? { collectionSuffix: '2' } : {}),
      });
      const ctx = sc.ctx;
      return {
        scope: ctx.scope, result: sc.prepared.result, prepared: sc.prepared.prepared, nonEmpty: sc.nonEmpty,
        ids: {
          ownerId: ctx.scope.ownerId, campaignId: ctx.scope.campaignId, operationId: ctx.scope.operationId,
          stageId: sc.prepared.stageId, storyLibraryId: ctx.storyLibraryId, sceneId: ctx.sceneId,
        },
        control: sc.control, publish: sc.publish,
        controlCompositions: () => [ctx.composed as unknown as ComposeFixtureResult],
      };
    },
  };
}
export type NativeAdoptionHost = NativeCaseHost & Readonly<{
  adoptionSeed: NativeAdoptionSeedPort;
  /** Test seam only (recording-adapter proof): replaces publishFixtureCaller; absent => the real fixture caller. */
  publishCaller?: typeof publishFixtureCaller;
  /** Injected clock for the bounded block-evidence poll; absent => real time. */
  clock?: Readonly<{ now: () => number; sleep: (ms: number) => Promise<void> }>;
}>;

export type NativeAdoptionCaseDefinition = Readonly<{
  id: string; proof: NativeAdoptionProof; title: string;
  routes: readonly NativeBarrierRoute[];
  discriminators: readonly NativeDiscriminator[];
  budget: NativeCaseBudget;
  execute: (host: NativeAdoptionHost) => Promise<NativeObservations>;
}>;

const BUDGET = (key: string): NativeCaseBudget => ({ budgetKey: key, caseDeadlineMs: 25_000, barrierDeadlineMs: 15_000 });
const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({ id, description, expected });
const zero = (id: string, d: string) => D(id, d, 0);
const route = (action: 'pause' | 'suppress-ack', edge: 'before' | 'after-commit'): NativeBarrierRoute =>
  ({ policyName: ADOPTION_CALLER_POLICY, ordinal: ADOPTION_CALLER_ORDINAL, edge, action });

/** Cause chain of an error (bounded, cycle-safe). */
function causeChain(e: unknown): unknown[] {
  const out: unknown[] = []; let cur: unknown = e;
  for (let i = 0; i < 8 && cur !== undefined && cur !== null && !out.includes(cur); i += 1) {
    out.push(cur);
    cur = typeof cur === 'object' && 'cause' in (cur as object) ? (cur as { cause?: unknown }).cause : undefined;
  }
  return out;
}
const isFixtureFault = (x: unknown): boolean =>
  x === FIXTURE_PUBLICATION_ROLLBACK_FAULT || (x instanceof Error && x.message === FIXTURE_PUBLICATION_ROLLBACK_FAULT.message);
const sha = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const noTx = (c: ComposeFixtureResult): number => c.observations.originUnderTransaction.length + c.observations.observerErrors.length;

async function sessions<T>(host: NativeAdoptionHost, run: (c: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try { return await run(control); } finally { await control.close(); }
}

const n = async (c: NativeSql, text: string, params?: readonly unknown[]): Promise<number> => Number((await c.query(text, params)).rows[0]?.n);

/** Actual persisted row counts (not mocks): roots, adoption receipts, scenes, head advances, private prepared. */
export async function adoptionRowCounts(control: NativeSql): Promise<Readonly<Record<string, number>>> {
  return {
    ...(await countRows(control)),
    library_adoption: await n(control, 'SELECT count(*)::int AS n FROM library_adoption'),
    library_preparation: await n(control, 'SELECT count(*)::int AS n FROM library_preparation'),
    fixture_scene: await n(control, 'SELECT count(*)::int AS n FROM fixture_scene'),
    publishedOperations: await n(control, `SELECT count(*)::int AS n FROM fixture_operation WHERE phase = 'published'`),
  };
}
const delta = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>, k: string): number => (b[k] ?? 0) - (a[k] ?? 0);

/** Exact before/after evidence for ONE targeted campaign / stage / operation (selector + roots + receipt + scene + private prepared). */
export type AdoptionSnapshot = Readonly<{
  selector: Readonly<{ currentView: string; publishedSceneId: string | null; activeOperationId: string | null }> | null;
  operationPhase: string | null;
  stage: Readonly<{ state: string; pending: string | null }> | null;
  receipt: Readonly<{ receiptId: string; receiptDigest: string; rootId: string; memberVersionId: string }> | null;
  /** Complete, deterministically ordered retained row text (full row contents, stable key order). */
  roots: string;
  slots: string;
  members: string;
  scenes: string;
  preparation: string;
  adoptionRow: string;
  stageRow: string;
  operationRow: string;
}>;
const str = (v: unknown): string => String(v);
export async function snapshotAdoption(c: NativeSql, ids: NativeAdoptionIds): Promise<AdoptionSnapshot> {
  const sel = (await c.query('SELECT current_view, published_scene_id, active_operation_id FROM fixture_campaign WHERE id = $1 AND owner_id = $2', [ids.campaignId, ids.ownerId])).rows[0];
  const op = (await c.query('SELECT phase, fixture_operation::text AS row_text FROM fixture_operation WHERE id = $1', [ids.operationId])).rows[0];
  const st = (await c.query('SELECT state, pending_invocation_id, library_stage::text AS row_text FROM library_stage WHERE id = $1', [ids.stageId])).rows[0];
  const ad = (await c.query('SELECT receipt_id, receipt_digest, admitted_root_id, passage_member_version_id, library_adoption::text AS row_text FROM library_adoption WHERE stage_id = $1', [ids.stageId])).rows[0];
  // COMPLETE rows (whole-row text, not id/count/md5 aggregates), ordered by stable keys, so a changed column with unchanged ids/counts is visible.
  const roots = (await c.query(`SELECT string_agg(library_root::text, E'\n' ORDER BY ordinal, id::text) AS v FROM library_root WHERE library_id = $1`, [ids.storyLibraryId])).rows[0];
  const slots = (await c.query(`SELECT string_agg(library_member_slot::text, E'\n' ORDER BY id::text) AS v FROM library_member_slot WHERE library_id = $1`, [ids.storyLibraryId])).rows[0];
  const members = (await c.query(`SELECT string_agg(library_member_version::text, E'\n' ORDER BY slot_id::text, ordinal, id::text) AS v FROM library_member_version WHERE library_id = $1`, [ids.storyLibraryId])).rows[0];
  const scenes = (await c.query(`SELECT COALESCE(string_agg(s::text, E'\n' ORDER BY id::text), '') AS v FROM fixture_scene s WHERE campaign_id = $1`, [ids.campaignId])).rows[0];
  const prep = (await c.query(`SELECT COALESCE(string_agg(p::text, E'\n' ORDER BY id::text), '') AS v FROM library_preparation p WHERE stage_id = $1`, [ids.stageId])).rows[0];
  const text = (r: { v?: unknown } | undefined): string => (r === undefined || r.v == null ? '' : str(r.v));
  return {
    selector: sel === undefined ? null : {
      currentView: str(sel.current_view), publishedSceneId: sel.published_scene_id == null ? null : str(sel.published_scene_id),
      activeOperationId: sel.active_operation_id == null ? null : str(sel.active_operation_id),
    },
    operationPhase: op === undefined ? null : str(op.phase),
    stage: st === undefined ? null : { state: str(st.state), pending: st.pending_invocation_id == null ? null : str(st.pending_invocation_id) },
    receipt: ad === undefined ? null : {
      receiptId: str(ad.receipt_id), receiptDigest: str(ad.receipt_digest), rootId: str(ad.admitted_root_id), memberVersionId: str(ad.passage_member_version_id),
    },
    roots: text(roots), slots: text(slots), members: text(members), scenes: text(scenes), preparation: text(prep),
    adoptionRow: ad === undefined || ad.row_text == null ? '' : str(ad.row_text),
    stageRow: st === undefined || st.row_text == null ? '' : str(st.row_text),
    operationRow: op === undefined || op.row_text == null ? '' : str(op.row_text),
  };
}
/** 1 iff the ACTUAL current view or published scene IDENTITY differs (ids compared, never a count of non-null campaigns). */
export function headAdvanceDelta(a: AdoptionSnapshot, b: AdoptionSnapshot): number {
  if (a.selector === null || b.selector === null) return -1;
  return a.selector.currentView !== b.selector.currentView || a.selector.publishedSceneId !== b.selector.publishedSceneId ? 1 : 0;
}
/**
 * Retained-row comparison over the COMPLETE ordered rows. `allowControlTransition` (control-first only) tolerates the legitimate control
 * effect: the operation phase/row and active-operation pointer (terminate/revoke/disable may move them) and the full stage row text;
 * everything else (roots, slots, versions, receipt row, scenes, preparation, typed stage state, selector view/scene) must be identical.
 */
export function retainedRowsEqual(a: AdoptionSnapshot, b: AdoptionSnapshot, o: Readonly<{ allowControlTransition?: boolean }> = {}): boolean {
  const core = (x: AdoptionSnapshot): unknown[] => [x.roots, x.slots, x.members, x.scenes, x.preparation, x.adoptionRow, x.receipt, x.stage];
  if (JSON.stringify(core(a)) !== JSON.stringify(core(b))) return false;
  if (o.allowControlTransition === true) {
    const sel = (x: AdoptionSnapshot): unknown => (x.selector === null ? null : [x.selector.currentView, x.selector.publishedSceneId]);
    return JSON.stringify(sel(a)) === JSON.stringify(sel(b));
  }
  return a.stageRow === b.stageRow && a.operationRow === b.operationRow && a.operationPhase === b.operationPhase && JSON.stringify(a.selector) === JSON.stringify(b.selector);
}
export const snapshotsEqual = (a: AdoptionSnapshot, b: AdoptionSnapshot): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Sum of private-prepared and root/member/scene rows is identical (ROLLBACK of all writes + retained prepared bytes). */
export const preparedRetained = (a: AdoptionSnapshot, b: AdoptionSnapshot): boolean => a.preparation !== '' && a.preparation === b.preparation;

const ctl = (id: string, r: NativeBarrierRoute): FiniteBarrierController =>
  createFiniteBarrierController({ scenarioId: id, policyName: r.policyName, ordinal: r.ordinal, edge: r.edge, action: r.action });

/** The fixture publication caller inside ONE real managed transaction (no second authority). */
type PublishInput = Readonly<{ scope: MissionScope; result: ResultRef; prepared: PreparedRef }>;
type PublishOptions = Readonly<{ caller?: typeof publishFixtureCaller; pidSink?: { pid: number | undefined } }>;
/** Backend PID of the ORIGINAL caller transaction, read inside it as its first statement (undefined when unreadable). */
async function backendPid(tx: Transaction): Promise<number | undefined> {
  const r = (await tx.execute(sql`SELECT pg_backend_pid()::int AS pid` as never)) as unknown as { rows?: Record<string, unknown>[] };
  const v = r.rows?.[0]?.pid;
  return isPid(v) ? Number(v) : undefined;
}
function publish(c: ComposeFixtureResult, s: PublishInput, hooks?: PublishFixtureCallerHooks, opts: PublishOptions = {}) {
  const caller = opts.caller ?? publishFixtureCaller;
  return c.database.transaction(nativeWritePolicy(ADOPTION_CALLER_POLICY), async (tx) => {
    if (opts.pidSink !== undefined) opts.pidSink.pid = await backendPid(tx);
    return caller(tx, c.service, { scope: s.scope, result: s.result, prepared: s.prepared, authority: c.authority }, hooks);
  }) as unknown as Promise<Readonly<{ receipt: Readonly<{ id: string; digest: string }>; view?: unknown }>>;
}

const hp = (host: NativeAdoptionHost): PublishOptions => (host.publishCaller ? { caller: host.publishCaller } : {});
type Control = keyof NativeAdoptionStage['control'];
export const LOCK_TIMEOUT_CODE = 'db:lock-timeout';
/** Production refusal of every control-first case (see report): revoke -> validateCurrentGrants/assertCompleteGrantVector,
 *  cancel -> publishFixtureCaller active_operation_id check, disable -> authority.checkResult owner-enabled check. */
export const CONTROL_FIRST_REFUSAL_CODE = 'not-eligible';
/** Real bound for the in-transaction hold poll (below the 5000 ms caller transaction timeout). */
export const HOLD_POLL_DEADLINE_MS = 3000;
export const HOLD_POLL_INTERVAL_MS = 20;

export const isPid = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 || (typeof v === 'string' && /^[1-9][0-9]{0,9}$/.test(v));
export type BackendWait = Readonly<{ pid: number; blockers: readonly number[]; waitEventType: string | null }>;
/** Parses pg_stat_activity x pg_blocking_pids rows (blockers as comma text); malformed rows throw. */
export function parseBlockingRows(rows: readonly Record<string, unknown>[]): readonly BackendWait[] {
  return rows.map((r) => {
    if (!isPid(r.pid)) throw new Error('blocking-row-pid-invalid');
    const text = r.blockers == null ? '' : String(r.blockers);
    const blockers = text === '' ? [] : text.split(',').map((x) => { if (!isPid(x.trim())) throw new Error('blocking-row-blocker-invalid'); return Number(x.trim()); });
    return { pid: Number(r.pid), blockers, waitEventType: r.wait_event_type == null ? null : String(r.wait_event_type) };
  });
}
/** Own-PID identity of the CONTROL transaction, captured by the control INSIDE its transaction BEFORE its locking operation. */
export type ControlPidSink = { pid: number | undefined };
export type BlockedFinding = Readonly<{ status: 'blocked'; pid: number }> | Readonly<{ status: 'none' }> | Readonly<{ status: 'ambiguous'; pids: readonly number[] }>;
/** The control is the backend WAITING on a lock whose blockers include the ORIGINAL tx backend PID (exactly one). */
export function findBlockedControl(entries: readonly BackendWait[], publishPid: number, observerPid?: number, strict?: Readonly<{ controlPid: number | undefined }>): BlockedFinding {
  // strict: ONLY the control's own captured PID may satisfy the discriminator; an unrelated waiter, or a missing own PID, is never accepted.
  if (strict !== undefined && strict.controlPid === undefined) return { status: 'none' };
  const w = entries.filter((e) => e.pid !== publishPid && e.pid !== observerPid && e.waitEventType === 'Lock' && e.blockers.includes(publishPid)
    && (strict === undefined || e.pid === strict.controlPid));
  if (w.length === 0) return { status: 'none' };
  if (w.length > 1) return { status: 'ambiguous', pids: w.map((e) => e.pid) };
  return { status: 'blocked', pid: w[0]!.pid };
}
export type BlockPoll = Readonly<{ status: 'blocked'; pid: number; polls: number }>
  | Readonly<{ status: 'not-observed' | 'ambiguous' | 'settled-early'; polls: number }>;
/** Bounded poll of an OBSERVABLE condition with an injected clock (no sleep standing in for state). */
export async function pollBlockedControl(o: Readonly<{
  sample: () => Promise<readonly BackendWait[]>; publishPid: number; observerPid?: number; deadlineMs: number; intervalMs: number;
  now: () => number; sleep: (ms: number) => Promise<void>; controlSettled: () => boolean;
  /** When supplied, strict identity matching against the control's own captured PID (read at each poll; may still be undefined). */
  controlPid?: () => number | undefined;
}>): Promise<BlockPoll> {
  const start = o.now();
  let polls = 0;
  for (;;) {
    polls += 1;
    const f = findBlockedControl(await o.sample(), o.publishPid, o.observerPid, o.controlPid === undefined ? undefined : { controlPid: o.controlPid() });
    if (f.status === 'blocked') return { status: 'blocked', pid: f.pid, polls };
    if (f.status === 'ambiguous') return { status: 'ambiguous', polls };
    if (o.controlSettled()) return { status: 'settled-early', polls };
    if (o.now() - start >= o.deadlineMs) return { status: 'not-observed', polls };
    await o.sleep(o.intervalMs);
  }
}
/** Retry ONLY the exact lock-timeout outcome, and only while the control is still eligible. */
export const retryDecision = (first: string, eligible: boolean): boolean => first === LOCK_TIMEOUT_CODE && eligible;
/** Documented final control outcome after the adoption won (see report). */
export function controlOutcomeDocumented(action: Control, final: string, effectDelta: number): boolean {
  // A lock-timeout alone is NEVER proof of the post-publication cancellation refusal; the documented not-eligible must be observed.
  if (action === 'cancelOperation') return final === CONTROL_FIRST_REFUSAL_CODE && effectDelta === 0;
  return final === 'committed' && effectDelta === 1;
}
const realClock = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };

async function sampleBlocking(control: NativeSql): Promise<readonly BackendWait[]> {
  return parseBlockingRows((await control.query(`SELECT a.pid::int AS pid, a.wait_event_type AS wait_event_type,
    array_to_string(pg_blocking_pids(a.pid), ',') AS blockers FROM pg_stat_activity a
    WHERE a.datname = current_database() AND a.pid <> pg_backend_pid()`)).rows);
}
/** Real committed effect of one control action as a count (delta 1 = the control took effect). */
async function effectProbe(c: NativeSql, ids: NativeAdoptionIds, action: Control): Promise<number> {
  if (action === 'revokeGrant') return n(c, `SELECT count(*)::int AS n FROM library_attachment_grant WHERE state = 'revoked'`);
  if (action === 'disableOwner') return n(c, 'SELECT count(*)::int AS n FROM fixture_owner WHERE id = $1 AND enabled = false', [ids.ownerId]);
  return n(c, `SELECT count(*)::int AS n FROM fixture_operation WHERE id = $1 AND phase = 'terminated'`, [ids.operationId]);
}
const controlTx = (s: NativeAdoptionStage): number => {
  if (typeof s.controlCompositions !== 'function') throw new Error('control-compositions-absent');
  return s.controlCompositions().reduce((a, c) => {
    if (c.observations === undefined) throw new Error('control-composition-unobservable');
    return a + noTx(c);
  }, 0);
};
const ownStarts = (c: ComposeFixtureResult): number =>
  ((c.observations.origin as readonly { event: string }[] | undefined) ?? []).filter((e) => e.event === 'send-start').length;
const sameAdoptionRows = (a: AdoptionSnapshot, b: AdoptionSnapshot): boolean => retainedRowsEqual(a, b, { allowControlTransition: true });

/** Order 1 (CONTROL-FIRST): the control commits at the ordinal-0 before-edge of library.fixture-publish; the caller must refuse. */
function controlFirst(id: string, action: Control) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const effect0 = await effectProbe(control, stage.ids, action);
    const originBefore = await originTotal(host);
    const barrier = ctl(id, route('pause', 'before'));
    const composed = host.compose({ scenarioId: id, barrier, variant: 'original' });
    const running = runFixtureInvocation(id, () => publish(composed, stage, undefined, host.publishCaller ? hp(host) : {})).then(
      (r) => ({ ok: r as unknown, error: undefined as unknown }), (error: unknown) => ({ ok: undefined as unknown, error }));
    await barrier.arrived;
    let heldFailure: unknown;
    let effectBeforeCaller = effect0;
    try { await stage.control[action](); effectBeforeCaller = await effectProbe(control, stage.ids, action); } catch (e) { heldFailure = e; } finally { barrier.release(); }
    const settled = await running;
    barrier.assertTriggered();
    if (heldFailure !== undefined) throw heldFailure;
    const after = await adoptionRowCounts(control);
    const snap1 = await snapshotAdoption(control, stage.ids);
    return {
      controlEffectDelta: effectBeforeCaller - effect0,
      refused: settled.error !== undefined,
      refusalCode: settled.error === undefined ? 'none' : errorCode(settled.error),
      receiptReturned: settled.ok !== undefined,
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      headAdvanceDelta: headAdvanceDelta(snap0, snap1),
      publishedOperationDelta: delta(base, after, 'publishedOperations'),
      adoptionRowsUnchanged: sameAdoptionRows(snap0, snap1),
      preparedRowsRetained: after.library_preparation === base.library_preparation && preparedRetained(snap0, snap1),
      originDelta: (await originTotal(host)) - originBefore,
      originOriginalComposition: ownStarts(composed),
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
  });
}
const controlFirstDisc = (): NativeDiscriminator[] => [
  D('controlEffectDelta', 'the real control committed its effect before the caller transaction began', 1),
  D('refused', 'caller publication refused after control committed', true),
  D('refusalCode', 'production refusal at the exact invariant', CONTROL_FIRST_REFUSAL_CODE),
  D('receiptReturned', 'no receipt', false),
  zero('rootRowDelta', 'no adopted root'), zero('adoptionRowDelta', 'no receipt row'), zero('sceneRowDelta', 'no scene row'),
  zero('headAdvanceDelta', 'selector/head not advanced'), zero('publishedOperationDelta', 'operation not published'),
  D('adoptionRowsUnchanged', 'roots/members/scenes/receipt/stage/preparation snapshots unchanged', true),
  D('preparedRowsRetained', 'private prepared bytes retained', true),
  zero('originDelta', 'zero origin during refused adoption'), zero('originOriginalComposition', 'original composition caused no origin'),
  zero('originUnderTransaction', 'no I/O under tx (original and control compositions)'),
];

/** Order 2 (ADOPTION-FIRST): hold inside the caller tx after adoptPrepared; control must be BLOCKED by that exact backend PID. */
function adoptFirst(id: string, action: Control) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const clock = host.clock ?? realClock;
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const effect0 = await effectProbe(control, stage.ids, action);
    const originBefore = await originTotal(host);
    const observerRow = (await control.query('SELECT pg_backend_pid()::int AS pid')).rows[0]?.pid;
    const observerPid = isPid(observerRow) ? Number(observerRow) : undefined;
    const composed = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    const pidSink: { pid: number | undefined } = { pid: undefined };
    let controlRun: Promise<string> | undefined;
    const ownPid: ControlPidSink = { pid: undefined };
    let settledOutcome: string | undefined;
    let poll: BlockPoll = { status: 'not-observed', polls: 0 };
    let atHold: Readonly<Record<string, number>> = {};
    const hooks: PublishFixtureCallerHooks = {
      afterAdoptPrepared: async () => {
        controlRun = stage.control[action](ownPid).then(() => 'committed', (e: unknown) => errorCode(e)).then((o) => { settledOutcome = o; return o; });
        if (pidSink.pid !== undefined) {
          poll = await pollBlockedControl({
            sample: () => sampleBlocking(control), publishPid: pidSink.pid, ...(observerPid === undefined ? {} : { observerPid }),
            deadlineMs: HOLD_POLL_DEADLINE_MS, intervalMs: HOLD_POLL_INTERVAL_MS, now: clock.now, sleep: clock.sleep,
            controlSettled: () => settledOutcome !== undefined, controlPid: () => ownPid.pid,
          });
        }
        atHold = await adoptionRowCounts(control);
      },
    };
    let returned: Readonly<{ receipt: Readonly<{ id: string; digest: string }>; view?: unknown }> | undefined;
    let error: unknown;
    try { returned = await runFixtureInvocation(id, () => publish(composed, stage, hooks, { pidSink, ...(host.publishCaller ? hp(host) : {}) })); } catch (e) { error = e; }
    // Original transaction released (committed/rolled back); now OBSERVE the control outcome.
    const first = controlRun === undefined ? 'never-started' : await controlRun;
    const effectMid = (await effectProbe(control, stage.ids, action)) - effect0;
    const mid = await snapshotAdoption(control, stage.ids);
    const eligible = action === 'cancelOperation' ? mid.operationPhase === 'result-ready' : effectMid === 0;
    let retried: string | null = null;
    if (retryDecision(first, eligible)) retried = await stage.control[action]().then(() => 'committed', (e: unknown) => errorCode(e));
    // Initial lock-timeout is NOT a refusal. For terminate, establish not-eligible by a distinct observation after the original released.
    let refusal: string | null = null;
    if (action === 'cancelOperation' && first === LOCK_TIMEOUT_CODE && !eligible) refusal = await stage.control[action]().then(() => 'committed', (e: unknown) => errorCode(e));
    const final = retried ?? refusal ?? first;
    const effectDelta = (await effectProbe(control, stage.ids, action)) - effect0;
    const after = await adoptionRowCounts(control);
    const snap1 = await snapshotAdoption(control, stage.ids);
    const postView = returned?.view === undefined ? '' : canonicalKnowledgeViewText(returned.view as never);
    const obs: Record<string, NativeObservation> = {
      publishCommitted: returned !== undefined && error === undefined,
      rootRowsVisibleToOthersBeforeCommit: delta(base, atHold, 'library_root'),
      returnedReceiptEqualsRow: returned !== undefined && snap1.receipt?.receiptId === returned.receipt.id && snap1.receipt?.receiptDigest === returned.receipt.digest,
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      publishedOperationDelta: delta(base, after, 'publishedOperations'),
      headAdvanceDelta: headAdvanceDelta(snap0, snap1),
      controlRetriedOnlyOnLockTimeout: (retried !== null) === retryDecision(first, eligible),
      controlOutcomeDocumented: controlOutcomeDocumented(action, final, effectDelta),
      controlEffectDelta: effectDelta,
      publishedReceiptAndSelectorPreserved: returned !== undefined && postView !== '' && snap1.selector?.currentView === postView
        && snap1.selector?.publishedSceneId === stage.ids.sceneId && snap1.selector?.activeOperationId === null
        && snap1.receipt !== null && snap1.operationPhase === 'published',
      originDelta: (await originTotal(host)) - originBefore,
      originOriginalComposition: ownStarts(composed),
      originUnderTransaction: noTx(composed) + controlTx(stage),
    };
    const fin = poll as BlockPoll;
    if (fin.status === 'blocked') {
      obs.controlBlockedByOriginalPid = true;
      obs.controlPidDistinctFromOriginal = pidSink.pid !== undefined && fin.pid !== pidSink.pid && fin.pid !== observerPid;
      obs.controlBlockedPidIsOwnCapturedPid = ownPid.pid !== undefined && fin.pid === ownPid.pid;
    } else if (fin.status === 'settled-early' && settledOutcome !== LOCK_TIMEOUT_CODE) {
      obs.controlBlockedByOriginalPid = false; // finished while the original held its locks: impossible serialization
      obs.controlPidDistinctFromOriginal = false;
      obs.controlBlockedPidIsOwnCapturedPid = false;
    } // else: blocker evidence absent/ambiguous => discriminator missing => HOLD
    return obs;
  });
}
const adoptFirstDisc = (action: Control): NativeDiscriminator[] => [
  D('controlBlockedByOriginalPid', 'control backend PID observed in pg_blocking_pids with the ORIGINAL tx backend PID as blocker', true),
  D('controlBlockedPidIsOwnCapturedPid', 'blocked backend PID equals the control tx OWN pg_backend_pid captured before its locking operation (unrelated waiter never matches)', true),
  D('controlPidDistinctFromOriginal', 'blocked control PID differs from the original and observer PIDs', true),
  D('publishCommitted', 'caller commits the adoption', true),
  zero('rootRowsVisibleToOthersBeforeCommit', 'uncommitted adopted root invisible to other sessions'),
  D('returnedReceiptEqualsRow', 'returned AdoptionResult receipt id+digest equal the committed row', true),
  D('rootRowDelta', 'exactly one adopted root', 1), D('adoptionRowDelta', 'exactly one receipt', 1),
  D('sceneRowDelta', 'exactly one scene', 1), D('publishedOperationDelta', 'operation published once', 1),
  D('headAdvanceDelta', 'head advanced once', 1),
  D('controlRetriedOnlyOnLockTimeout', 'retry only on the exact lock-timeout while still eligible', true),
  D('controlOutcomeDocumented', action === 'cancelOperation' ? 'terminate after publication refused (not-eligible) with no effect' : 'control committed after the original released', true),
  D('controlEffectDelta', action === 'cancelOperation' ? 'terminate has no effect on the published operation' : 'control effect committed after adoption', action === 'cancelOperation' ? 0 : 1),
  D('publishedReceiptAndSelectorPreserved', 'published receipt, selector and operation phase preserved after the control', true),
  zero('originDelta', 'adoption causes no origin effect'), zero('originOriginalComposition', 'original composition caused no origin'),
  zero('originUnderTransaction', 'no I/O under tx (original and control compositions)'),
];

/**
 * R12-07 part c ATOMIC ROLLBACK. The fault is the real FIXTURE_PUBLICATION_ROLLBACK_FAULT thrown from hooks.afterAdoptPrepared INSIDE the
 * caller transaction AFTER adoptPrepared wrote root/receipt/stage (no raw patch). Production category: the managed transaction wraps the
 * non-library callback error as DatabaseTransactionError('application') with the fault on its cause chain (db/transaction/errors.ts
 * classifyDatabaseError); never a LibraryError and never commit-unknown.
 */
async function executeLateSceneFailure(host: NativeAdoptionHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a5-late-scene-failure-rollback';
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const failing = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    let error: unknown; let returned = false;
    try {
      await runFixtureInvocation(id, () => publish(failing, stage, {
        afterAdoptPrepared: () => { throw FIXTURE_PUBLICATION_ROLLBACK_FAULT; },
      }, hp(host)));
      returned = true;
    } catch (e) { error = e; }
    const after = await adoptionRowCounts(control);
    const snapAfter = await snapshotAdoption(control, stage.ids);
    const originAfterFault = (await originTotal(host)) - originBefore;
    const retry = host.compose({ scenarioId: `${id}-retry`, barrier: null, variant: 'original' });
    let retried: Receipt | undefined; let retryError = 'none';
    try { retried = await runFixtureInvocation(`${id}-retry`, () => publish(retry, stage, undefined, hp(host))) as Receipt; } catch (e) { retryError = errorCode(e); }
    const final = await adoptionRowCounts(control);
    const snapFinal = await snapshotAdoption(control, stage.ids);
    const postView = retried?.view === undefined ? '' : canonicalKnowledgeViewText(retried.view as never);
    return {
      refusedByFault: !returned && error !== undefined,
      faultIsFixtureRollback: causeChain(error).some(isFixtureFault),
      faultDbCategory: dbCategory(error),
      faultIsNotLibraryError: !(error instanceof LibraryError) && !causeChain(error).some((x) => x instanceof LibraryError),
      rootRowDeltaAfterFault: delta(base, after, 'library_root'),
      adoptionRowDeltaAfterFault: delta(base, after, 'library_adoption'),
      sceneRowDeltaAfterFault: delta(base, after, 'fixture_scene'),
      headAdvanceDeltaAfterFault: headAdvanceDelta(snap0, snapAfter),
      publishedOperationDeltaAfterFault: delta(base, after, 'publishedOperations'),
      snapshotEqualAfterFault: snapshotsEqual(snap0, snapAfter),
      snapshotHashEqualAfterFault: sha(snap0) === sha(snapAfter),
      rootsUnchangedAfterFault: snap0.roots === snapAfter.roots && snap0.members === snapAfter.members,
      receiptAbsentAfterFault: snap0.receipt === null && snapAfter.receipt === null,
      sceneRowsUnchangedAfterFault: snap0.scenes === snapAfter.scenes,
      selectorUnchangedAfterFault: JSON.stringify(snap0.selector) === JSON.stringify(snapAfter.selector) && snap0.selector !== null,
      stageStateUnchangedAfterFault: JSON.stringify(snap0.stage) === JSON.stringify(snapAfter.stage) && snap0.stage !== null,
      operationPhaseUnchangedAfterFault: snap0.operationPhase !== null && snap0.operationPhase === snapAfter.operationPhase,
      preparedRowsRetained: after.library_preparation === base.library_preparation && preparedRetained(snap0, snapAfter),
      preparedHashUnchangedAfterFault: sha(snap0.preparation) === sha(snapAfter.preparation) && snap0.preparation !== '',
      originDeltaAfterFault: originAfterFault,
      retryAfterRollbackSucceeds: retried !== undefined && retryError === 'none',
      retryRootRowDelta: delta(base, final, 'library_root'),
      adoptionRowsAfterRetry: delta(base, final, 'library_adoption'),
      retrySceneRowDelta: delta(base, final, 'fixture_scene'),
      retryPublishedOperationDelta: delta(base, final, 'publishedOperations'),
      retryHeadAdvanceDelta: headAdvanceDelta(snapAfter, snapFinal),
      retrySelectorAtNewView: snapFinal.selector?.currentView === postView && postView !== '' && snapFinal.selector?.publishedSceneId === stage.ids.sceneId
        && snapFinal.selector?.activeOperationId === null,
      retryReceiptEqualsRow: retried !== undefined && snapFinal.receipt?.receiptId === retried.receipt.id && snapFinal.receipt?.receiptDigest === retried.receipt.digest,
      originDeltaTotal: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(failing) + noTx(retry) + controlTx(stage),
    };
  });
}

type Receipt = Readonly<{ receipt: Readonly<{ id: string; digest: string }>; view?: unknown }>;

/** Part a POSITIVE: real caller tx publishes once; exact selector/root/receipt/scene delta; exact preparation replay unchanged. */
function executePositive(id: string, nonEmpty: boolean) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id, { nonEmpty });
    const before = await snapshotAdoption(control, stage.ids);
    const base = await adoptionRowCounts(control);
    // Exact preparation replay on the sealed/result-ready operation (origin outside any tx); selected set cannot change.
    const replayOrigin0 = await originTotal(host);
    const replayC = host.compose({ scenarioId: `${id}-replay`, barrier: null, variant: 'original' });
    const replayed = await runFixtureInvocation(`${id}-replay`, () => replayC.service.publication.prepareAdoption({ scope: stage.scope, result: stage.result }));
    const replayOrigin = (await originTotal(host)) - replayOrigin0;
    const afterReplay = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const composed = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    const returned = await runFixtureInvocation(id, () => publish(composed, stage)) as Receipt;
    const after = await snapshotAdoption(control, stage.ids);
    const counts = await adoptionRowCounts(control);
    const postView = returned.view === undefined ? '' : canonicalKnowledgeViewText(returned.view as never);
    return {
      nonEmptySelection: stage.nonEmpty === nonEmpty,
      preparedReplayEqual: replayed.id === stage.prepared.id && replayed.digest === stage.prepared.digest,
      preparedReplayRowsUnchanged: snapshotsEqual(before, afterReplay),
      preparedReplayOriginDelta: replayOrigin,
      rootRowDelta: delta(base, counts, 'library_root'),
      adoptionRowDelta: delta(base, counts, 'library_adoption'),
      sceneRowDelta: delta(base, counts, 'fixture_scene'),
      publishedOperationDelta: delta(base, counts, 'publishedOperations'),
      headAdvanceDelta: headAdvanceDelta(before, after),
      selectorCurrentViewIsPostView: after.selector?.currentView === postView && postView !== '',
      selectorSceneIsStageScene: after.selector?.publishedSceneId === stage.ids.sceneId,
      selectorActiveOperationCleared: before.selector?.activeOperationId === stage.ids.operationId && after.selector?.activeOperationId === null,
      returnedReceiptEqualsRow: after.receipt?.receiptId === returned.receipt.id && after.receipt?.receiptDigest === returned.receipt.digest,
      stageAdopted: before.stage?.state === 'sealed' && after.stage?.state === 'adopted',
      operationPublished: before.operationPhase === 'result-ready' && after.operationPhase === 'published',
      originDelta: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(composed) + noTx(replayC),
    };
  });
}
const positiveDisc = (): NativeDiscriminator[] => [
  D('nonEmptySelection', 'seed has the requested selection shape', true),
  D('preparedReplayEqual', 'exact preparation replay returns the same prepared ref', true),
  D('preparedReplayRowsUnchanged', 'replay after seal/result-ready changes no row', true),
  zero('preparedReplayOriginDelta', 'replay causes no origin effect'),
  D('rootRowDelta', 'exactly one admitted root', 1), D('adoptionRowDelta', 'exactly one receipt row', 1),
  D('sceneRowDelta', 'exactly one scene row', 1), D('publishedOperationDelta', 'operation published once', 1),
  D('headAdvanceDelta', 'actual current view/published scene identity advanced', 1),
  D('selectorCurrentViewIsPostView', 'selector current_view equals the returned post view', true),
  D('selectorSceneIsStageScene', 'selector published scene is the reserved scene id', true),
  D('selectorActiveOperationCleared', 'active operation cleared from the stage operation', true),
  D('returnedReceiptEqualsRow', 'returned AdoptionResult receipt id+digest equal the committed row', true),
  D('stageAdopted', 'stage sealed -> adopted', true), D('operationPublished', 'operation result-ready -> published', true),
  zero('originDelta', 'adoption causes no origin effect'), zero('originUnderTransaction', 'no I/O under tx'),
];

type AuthorityDecorator = NonNullable<ComposeFixtureInput['serviceAuthority']>;
type NegativeKind = 'cross-scope' | 'other-prepared' | 'other-result-pair' | 'binding-scope' | 'wrong-base' | 'wrong-scene';
/** Exact refused code per immutable invariant, from src/server/publication.ts + test/fixtures/publication.ts (see report). */
export const NEGATIVE_EXPECTED_CODE: Readonly<Record<NegativeKind, string>> = {
  'cross-scope': 'not-found',        // publishFixtureCaller: operation.campaignId !== scope.campaignId
  'other-prepared': 'conflict',      // assemblePassageRequestContext: existingPrep.id !== forcedPrepId
  'other-result-pair': 'not-found',  // fixture authority.checkResult: stored.resultId !== result.id
  'binding-scope': 'conflict',       // assertAdoptEligible: !missionScopeEqual(binding.reservation.scope, input.scope)
  'wrong-base': 'conflict',          // assertAdoptEligible: !knowledgeViewEqual(binding.view, resultBinding.view)
  'wrong-scene': 'conflict',         // assemblePassageRequestContext: existingPrep.requestCanonical !== prCommitment.canonical
};
const flipHex = (h: string): string => `${h[0] === 'a' ? 'b' : 'a'}${h.slice(1)}`;

function executeNegative(id: string, kind: NegativeKind) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id, { nonEmpty: kind === 'wrong-scene' });
    const other = (kind === 'cross-scope' || kind === 'other-prepared' || kind === 'other-result-pair' || kind === 'binding-scope')
      ? await host.adoptionSeed.seedAdoptionStage(`${id}-other`, { second: true }) : null;
    const before = await snapshotAdoption(control, stage.ids);
    const otherBefore = other === null ? null : await snapshotAdoption(control, other.ids);
    const counts0 = await adoptionRowCounts(control);
    const originBefore = await originTotal(host);
    let realCheckPassed = false;
    let altered = false;
    let decorate: AuthorityDecorator | undefined;
    if (kind === 'wrong-base') {
      decorate = (real) => ({ ...real, lockEligible: async (tx, input) => {
        const b = await real.lockEligible(tx, input);
        realCheckPassed = true;
        if (input.action !== 'adopt') return b;
        altered = true;
        return { ...b, view: { ...b.view, storyRoot: { ...b.view.storyRoot, digest: flipHex(b.view.storyRoot.digest) } } } as typeof b;
      } });
    } else if (kind === 'binding-scope') {
      decorate = (real) => ({ ...real, lockEligible: async (tx, input) => {
        const b = await real.lockEligible(tx, input);
        realCheckPassed = true;
        if (input.action !== 'adopt' || other === null) return b;
        altered = true;
        return { ...b, reservation: { ...b.reservation, scope: other.scope } } as typeof b;
      } });
    } else if (kind === 'wrong-scene') {
      decorate = (real) => ({ ...real, checkBody: async (tx, scope, body) => {
        const b = await real.checkBody(tx, scope, body);
        realCheckPassed = true;
        altered = true;
        return { ...b, sceneId: flipHex(b.sceneId) } as typeof b;
      } });
    }
    const input: PublishInput =
      kind === 'cross-scope' && other !== null ? { scope: { ...stage.scope, campaignId: other.scope.campaignId }, result: stage.result, prepared: stage.prepared }
      : kind === 'other-prepared' && other !== null ? { scope: stage.scope, result: stage.result, prepared: other.prepared }
      : kind === 'other-result-pair' && other !== null ? { scope: stage.scope, result: other.result, prepared: other.prepared }
      : { scope: stage.scope, result: stage.result, prepared: stage.prepared };
    const composed = host.compose({ scenarioId: id, barrier: null, variant: 'original', ...(decorate ? { serviceAuthority: decorate } : {}) });
    let error: unknown; let returned = false;
    try { await runFixtureInvocation(id, () => publish(composed, input)); returned = true; } catch (e) { error = e; }
    const afterRefusal = await snapshotAdoption(control, stage.ids);
    const otherAfter = other === null ? null : await snapshotAdoption(control, other.ids);
    const counts1 = await adoptionRowCounts(control);
    const originDelta = (await originTotal(host)) - originBefore;
    // Distinct from unrelated missing body/permission: the EXACT original input then publishes once on a plain composition.
    const plain = host.compose({ scenarioId: `${id}-exact`, barrier: null, variant: 'original' });
    let exactOk = false;
    try { await runFixtureInvocation(`${id}-exact`, () => publish(plain, stage)); exactOk = true; } catch { exactOk = false; }
    const final = await snapshotAdoption(control, stage.ids);
    return {
      refused: !returned,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      ...(decorate === undefined ? {} : { decoratorAppliedAfterRealCheck: realCheckPassed && altered }),
      receiptReturned: returned,
      rowsUnchangedAfterRefusal: snapshotsEqual(before, afterRefusal) && (otherBefore === null || snapshotsEqual(otherBefore, otherAfter as AdoptionSnapshot)),
      rootRowDelta: delta(counts0, counts1, 'library_root'),
      adoptionRowDelta: delta(counts0, counts1, 'library_adoption'),
      sceneRowDelta: delta(counts0, counts1, 'fixture_scene'),
      headAdvanceDelta: headAdvanceDelta(before, afterRefusal),
      preparedRowsRetained: preparedRetained(before, afterRefusal),
      originDelta,
      originUnderTransaction: noTx(composed),
      exactOriginalPublishesAfterRefusal: exactOk && headAdvanceDelta(afterRefusal, final) === 1,
    };
  });
}
const negativeDisc = (kind: NegativeKind): NativeDiscriminator[] => [
  D('refused', 'production/fixture refused the immutable-binding violation', true),
  D('refusalCode', `exact refusal at the immutable invariant (${kind})`, NEGATIVE_EXPECTED_CODE[kind]),
  ...(kind === 'wrong-base' || kind === 'binding-scope' || kind === 'wrong-scene'
    ? [D('decoratorAppliedAfterRealCheck', 'test-only decorator altered the binding AFTER the real positive authority check', true)] : []),
  D('receiptReturned', 'no receipt', false),
  D('rowsUnchangedAfterRefusal', 'every targeted row/selector/prepared snapshot unchanged', true),
  zero('rootRowDelta', 'no adopted root'), zero('adoptionRowDelta', 'no receipt row'), zero('sceneRowDelta', 'no scene row'),
  zero('headAdvanceDelta', 'selector/head identity not advanced'),
  D('preparedRowsRetained', 'private prepared bytes retained', true),
  zero('originDelta', 'zero unexpected origin'), zero('originUnderTransaction', 'no I/O under tx'),
  D('exactOriginalPublishesAfterRefusal', 'exact original then publishes (refusal was the binding, not a missing body/permission)', true),
];

/** Committed receipt EXACTLY as SQL holds it (never the lost return): receipt id/digest, admitted root id+ordinal, scene id, post view. */
export type SqlReceipt = Readonly<{ receiptId: string; receiptDigest: string; rootId: string; rootOrdinal: string; sceneId: string; postView: string }>;
export async function readCommittedReceipt(c: NativeSql, ids: NativeAdoptionIds): Promise<Readonly<{ rows: number; receipt: SqlReceipt | null }>> {
  const count = await n(c, 'SELECT count(*)::int AS n FROM library_adoption WHERE stage_id = $1', [ids.stageId]);
  const ad = (await c.query('SELECT receipt_id, receipt_digest, admitted_root_id FROM library_adoption WHERE stage_id = $1 LIMIT 1', [ids.stageId])).rows[0];
  if (ad === undefined || ad.receipt_id == null || ad.receipt_digest == null || ad.admitted_root_id == null) return { rows: count, receipt: null };
  const root = (await c.query('SELECT ordinal::text AS ordinal FROM library_root WHERE id = $1', [str(ad.admitted_root_id)])).rows[0];
  const scenes = (await c.query('SELECT id, post_view FROM fixture_scene WHERE campaign_id = $1 AND operation_id = $2 ORDER BY sequence', [ids.campaignId, ids.operationId])).rows;
  const sc = scenes[0];
  if (root === undefined || root.ordinal == null || scenes.length !== 1 || sc === undefined || sc.id == null || sc.post_view == null) return { rows: count, receipt: null };
  return { rows: count, receipt: { receiptId: str(ad.receipt_id), receiptDigest: str(ad.receipt_digest), rootId: str(ad.admitted_root_id), rootOrdinal: str(root.ordinal), sceneId: str(sc.id), postView: str(sc.post_view) } };
}

/**
 * R12-07 part c LOST ACK. Production facts (src/server/publication.ts + fixtures/publication.ts): the ACK is lost AFTER the real COMMIT (barrier throws
 * DatabaseTransactionError('commit-unknown')); publishFixtureCaller has no propagateTransactionError catch, so the caller observes the RAW typed DB
 * category (no LibraryError('uncertain') mapping on this path). A fresh exact retry sees operation.phase === 'published' and returns
 * readFixtureHistoricalAdoption -> service.publication.readAdoption: the ORIGINAL historical AdoptionResult (receipt, post-view whose storyRoot is the
 * admitted root); it never re-adopts and does not require the selector to be at the pre-adoption head.
 */
async function executeLostAck(host: NativeAdoptionHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a5-lost-ack-exact-receipt';
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const barrier = ctl(id, route('suppress-ack', 'after-commit'));
    const first = host.compose({ scenarioId: id, barrier, variant: 'original' });
    let lost: unknown; let firstReturned = false;
    try { await runFixtureInvocation(id, () => publish(first, stage, undefined, hp(host))); firstReturned = true; } catch (e) { lost = e; }
    barrier.assertTriggered();
    const afterLoss = await adoptionRowCounts(control);
    const snapLoss = await snapshotAdoption(control, stage.ids);
    const sql0 = await readCommittedReceipt(control, stage.ids); // captured from SQL after the lost ACK
    const originBeforeRetry = await originTotal(host);
    const retry = host.compose({ scenarioId: `${id}-retry`, barrier: null, variant: 'original' });
    let replay: Receipt | undefined; let replayError = 'none';
    try { replay = await runFixtureInvocation(`${id}-retry`, () => publish(retry, stage, undefined, hp(host))) as Receipt; } catch (e) { replayError = errorCode(e); }
    const afterReplay = await adoptionRowCounts(control);
    const snapReplay = await snapshotAdoption(control, stage.ids);
    const sql1 = await readCommittedReceipt(control, stage.ids);
    const committed = sql0.receipt;
    const replayPostView = replay?.view === undefined ? '' : canonicalKnowledgeViewText(replay.view as never);
    const replayRootId = replay?.view === undefined ? '' : String((replay.view as { storyRoot?: { rootId?: unknown } }).storyRoot?.rootId ?? '');
    const obs: Record<string, NativeObservation> = {
      ackLossCode: firstReturned ? 'no-error' : errorCode(lost),
      ackLossDbCategory: dbCategory(lost),
      ackLossNotPublicLibraryError: !firstReturned && !(lost instanceof LibraryError),
      committedAdoptionRows: sql0.rows,
      adoptionRowDeltaAfterLoss: delta(base, afterLoss, 'library_adoption'),
      rootRowDeltaAfterLoss: delta(base, afterLoss, 'library_root'),
      sceneRowDeltaAfterLoss: delta(base, afterLoss, 'fixture_scene'),
      selectorAdvancedByCommit: headAdvanceDelta(snap0, snapLoss),
      replayRefusal: replayError,
      noDuplicateAdoption: delta(afterLoss, afterReplay, 'library_adoption'),
      noDuplicateRoot: delta(afterLoss, afterReplay, 'library_root'),
      noDuplicateScene: delta(afterLoss, afterReplay, 'fixture_scene'),
      selectorUnchangedOnReplay: headAdvanceDelta(snapLoss, snapReplay),
      snapshotEqualOnReplay: snapshotsEqual(snapLoss, snapReplay),
      rowDeltaOnReplay: Object.keys(afterLoss).reduce((a, k) => a + Math.abs((afterReplay[k] ?? 0) - (afterLoss[k] ?? 0)), 0),
      replayStartedAtPostAdoptionSelector: snapLoss.selector !== null && snapLoss.selector.publishedSceneId === stage.ids.sceneId && snapLoss.selector.activeOperationId === null,
      sqlReceiptStableAcrossReplay: sql1.receipt !== null && committed !== null && JSON.stringify(sql1.receipt) === JSON.stringify(committed),
      originDeltaOnReplay: (await originTotal(host)) - originBeforeRetry,
      originDeltaTotal: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(first) + noTx(retry) + controlTx(stage),
    };
    // Observations that need the SQL receipt are OMITTED (=> HOLD) when it is absent or malformed; never defaulted to success.
    if (committed !== null && replay !== undefined) {
      obs.replayReceiptIdEqualsSql = replay.receipt.id === committed.receiptId;
      obs.replayReceiptDigestEqualsSql = replay.receipt.digest === committed.receiptDigest;
      obs.replayRootIdEqualsSql = replayRootId !== '' && replayRootId === committed.rootId;
      obs.replayPostViewEqualsSql = replayPostView !== '' && replayPostView === committed.postView;
      obs.sqlSceneIsStageScene = committed.sceneId === stage.ids.sceneId;
      obs.selectorPostViewEqualsSql = snapReplay.selector?.currentView === committed.postView;
    }
    return obs;
  });
}

const A = (id: string, title: string, key: string, routes: readonly NativeBarrierRoute[],
  execute: NativeAdoptionCaseDefinition['execute'], discriminators: readonly NativeDiscriminator[]): NativeAdoptionCaseDefinition =>
  ({ id, proof: 'LIB-A5', title, routes, budget: BUDGET(key), execute, discriminators });

export const NATIVE_ADOPTION_CASES: readonly NativeAdoptionCaseDefinition[] = [
  A('a5-positive-publication-empty', 'Result-ready empty selection publishes once through the caller tx; exact selector advance', 'a5-pos-empty',
    [], executePositive('a5-positive-publication-empty', false), positiveDisc()),
  A('a5-positive-publication-nonempty', 'Result-ready nonempty selection (candidate+consultation) publishes once; exact selector advance', 'a5-pos-nonempty',
    [], executePositive('a5-positive-publication-nonempty', true), positiveDisc()),
  A('a5-immutable-cross-scope', 'Cross scope (operation in another campaign) refused, nothing changes', 'a5-imm-cross-scope',
    [], executeNegative('a5-immutable-cross-scope', 'cross-scope'), negativeDisc('cross-scope')),
  A('a5-immutable-other-prepared', 'Result of A with prepared of another legitimate result-ready operation refused at the preparation binding', 'a5-imm-other-prepared',
    [], executeNegative('a5-immutable-other-prepared', 'other-prepared'), negativeDisc('other-prepared')),
  A('a5-immutable-other-result-pair', 'Result+prepared of another legitimate operation refused in this scope', 'a5-imm-other-result-pair',
    [], executeNegative('a5-immutable-other-result-pair', 'other-result-pair'), negativeDisc('other-result-pair')),
  A('a5-immutable-binding-scope', 'Authority binding scope altered after real check refused at scope equality', 'a5-imm-binding-scope',
    [], executeNegative('a5-immutable-binding-scope', 'binding-scope'), negativeDisc('binding-scope')),
  A('a5-immutable-wrong-base', 'Authority base view altered after real check refused at base binding', 'a5-imm-wrong-base',
    [], executeNegative('a5-immutable-wrong-base', 'wrong-base'), negativeDisc('wrong-base')),
  A('a5-immutable-wrong-scene', 'Body scene id altered after real check refused at the committed request', 'a5-imm-wrong-scene',
    [], executeNegative('a5-immutable-wrong-scene', 'wrong-scene'), negativeDisc('wrong-scene')),
  A('a5-revoke-before-adopt', 'Revoke committed before caller adoption: no adoption, origin retained', 'a5-revoke-first',
    [route('pause', 'before')], controlFirst('a5-revoke-before-adopt', 'revokeGrant'), controlFirstDisc()),
  A('a5-cancel-before-adopt', 'Cancel committed before caller adoption: no adoption', 'a5-cancel-first',
    [route('pause', 'before')], controlFirst('a5-cancel-before-adopt', 'cancelOperation'), controlFirstDisc()),
  A('a5-owner-disable-before-adopt', 'Owner disable committed before caller adoption: no adoption', 'a5-disable-first',
    [route('pause', 'before')], controlFirst('a5-owner-disable-before-adopt', 'disableOwner'), controlFirstDisc()),
  A('a5-revoke-after-adopt', 'Adoption first holds in-tx; revoke blocked by the exact original PID, then commits; published receipt preserved', 'a5-revoke-after',
    [], adoptFirst('a5-revoke-after-adopt', 'revokeGrant'), adoptFirstDisc('revokeGrant')),
  A('a5-cancel-after-adopt', 'Adoption first holds in-tx; cancel blocked by the exact original PID, then refused not-eligible; published receipt preserved', 'a5-cancel-after',
    [], adoptFirst('a5-cancel-after-adopt', 'cancelOperation'), adoptFirstDisc('cancelOperation')),
  A('a5-owner-disable-after-adopt', 'Adoption first holds in-tx; owner disable blocked by the exact original PID, then commits; published receipt preserved', 'a5-disable-after',
    [], adoptFirst('a5-owner-disable-after-adopt', 'disableOwner'), adoptFirstDisc('disableOwner')),
  A('a5-late-scene-failure-rollback', 'Forced failure after adoptPrepared inside the caller tx: atomic rollback of every write, prepared retained, exact retry adopts once', 'a5-late-failure',
    [], executeLateSceneFailure, [
      D('refusedByFault', 'the caller did not return a receipt', true),
      D('faultIsFixtureRollback', 'the fixed caller fault is on the thrown error cause chain, not another error', true),
      D('faultDbCategory', 'production category: managed transaction wraps the non-library callback error as application', 'application'),
      D('faultIsNotLibraryError', 'not a LibraryError (not a refusal) and not commit-unknown', true),
      zero('rootRowDeltaAfterFault', 'no adopted root'), zero('adoptionRowDeltaAfterFault', 'no receipt'),
      zero('sceneRowDeltaAfterFault', 'no scene'), zero('headAdvanceDeltaAfterFault', 'head not advanced'),
      zero('publishedOperationDeltaAfterFault', 'operation not published'),
      D('snapshotEqualAfterFault', 'whole targeted snapshot (root, members, receipt, scene, selector, stage, phase, preparation) equal before/after', true),
      D('snapshotHashEqualAfterFault', 'snapshot hash equal before/after', true),
      D('rootsUnchangedAfterFault', 'roots and member versions unchanged', true),
      D('receiptAbsentAfterFault', 'no adoption/receipt row before or after', true),
      D('sceneRowsUnchangedAfterFault', 'scene rows unchanged', true),
      D('selectorUnchangedAfterFault', 'current_view, published_scene_id, active_operation_id unchanged', true),
      D('stageStateUnchangedAfterFault', 'stage state and pending invocation unchanged', true),
      D('operationPhaseUnchangedAfterFault', 'operation phase unchanged', true),
      D('preparedRowsRetained', 'private prepared bytes retained', true),
      D('preparedHashUnchangedAfterFault', 'retained preparation row hash unchanged', true),
      zero('originDeltaAfterFault', 'no origin effect'),
      D('retryAfterRollbackSucceeds', 'exact fresh retry adopts after rollback', true),
      D('retryRootRowDelta', 'exactly one root after retry', 1), D('adoptionRowsAfterRetry', 'exactly one receipt after retry', 1),
      D('retrySceneRowDelta', 'exactly one scene after retry', 1), D('retryPublishedOperationDelta', 'operation published once', 1),
      D('retryHeadAdvanceDelta', 'selector advanced once by the retry', 1),
      D('retrySelectorAtNewView', 'selector at the returned post-view, stage scene, active operation cleared', true),
      D('retryReceiptEqualsRow', 'returned AdoptionResult digest/id equals the committed row', true),
      zero('originDeltaTotal', 'no origin effect over the whole case'), zero('originUnderTransaction', 'no I/O under tx (original, retry and control compositions)'),
    ]),
  A('a5-lost-ack-exact-receipt', 'Caller ACK lost after real commit: fresh exact retry returns the original SQL receipt, no duplicate adoption/scene/selector', 'a5-lost-ack',
    [route('suppress-ack', 'after-commit')], executeLostAck, [
      D('ackLossCode', 'caller observes the raw typed database category after the REAL commit', 'db:commit-unknown'),
      D('ackLossDbCategory', 'typed DB category is commit-unknown', 'commit-unknown'),
      D('ackLossNotPublicLibraryError', 'fixture caller does not map to a public LibraryError on this path', true),
      D('committedAdoptionRows', 'one committed receipt row (SQL)', 1), D('adoptionRowDeltaAfterLoss', 'one receipt', 1),
      D('rootRowDeltaAfterLoss', 'one root', 1), D('sceneRowDeltaAfterLoss', 'one scene', 1),
      D('selectorAdvancedByCommit', 'selector advanced once by the committed adoption', 1),
      D('replayRefusal', 'fresh exact retry accepted via the historical receipt path (production returns the original receipt)', 'none'),
      D('replayReceiptIdEqualsSql', 'replayed receipt id equals the SQL receipt id', true),
      D('replayReceiptDigestEqualsSql', 'replayed receipt digest equals the SQL receipt digest', true),
      D('replayRootIdEqualsSql', 'replayed post-view root id equals the SQL admitted root id', true),
      D('replayPostViewEqualsSql', 'replayed post view equals the SQL scene post view', true),
      D('sqlSceneIsStageScene', 'SQL scene is the reserved stage scene', true),
      D('selectorPostViewEqualsSql', 'selector current view equals the SQL scene post view', true),
      D('sqlReceiptStableAcrossReplay', 'SQL receipt (id, digest, root id/ordinal, scene, post view) identical before and after the retry', true),
      D('replayStartedAtPostAdoptionSelector', 'retry ran with the selector already at the post-adoption scene (no pre-adoption head required)', true),
      zero('noDuplicateAdoption', 'retry adds no adoption'), zero('noDuplicateRoot', 'retry adds no root'), zero('noDuplicateScene', 'retry adds no scene'),
      zero('selectorUnchangedOnReplay', 'retry does not move the selector'),
      D('snapshotEqualOnReplay', 'whole snapshot equal before/after the retry', true),
      zero('rowDeltaOnReplay', 'duplicate publication writes nothing'),
      zero('originDeltaOnReplay', 'retry causes no origin effect'), zero('originDeltaTotal', 'no origin effect'),
      zero('originUnderTransaction', 'no I/O under tx (original, retry and control compositions)'),
    ]),
];

/** Same PASS/HOLD/FAIL semantics as native-history evaluateNativeCase (missing => HOLD, mismatch => FAIL). */
export function evaluateNativeAdoptionCase(
  def: NativeAdoptionCaseDefinition, observed: NativeObservations | undefined, failure?: unknown,
): NativeAdoptionReceipt {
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

export async function runNativeAdoptionCase(def: NativeAdoptionCaseDefinition, host: NativeAdoptionHost): Promise<NativeAdoptionReceipt> {
  assertAuthorized(host.target);
  try { return evaluateNativeAdoptionCase(def, await def.execute(host)); } catch (e) { return evaluateNativeAdoptionCase(def, undefined, e); }
}
