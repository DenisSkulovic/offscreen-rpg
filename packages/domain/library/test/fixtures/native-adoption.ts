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
import { DatabaseTransactionError } from '@offscreen/db';
import { nativeWritePolicy } from './native-policy.js';
import type { MissionScope, PreparedRef, ResultRef } from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';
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
    revokeGrant: () => Promise<void>;
    cancelOperation: () => Promise<void>;
    disableOwner: () => Promise<void>;
  }>;
  /** ONE managed caller transaction running publishFixtureCaller (nativeWritePolicy). */
  publish: () => Promise<Readonly<{ receipt: Readonly<{ id: string; digest: string }> }>>;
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
      };
    },
  };
}
export type NativeAdoptionHost = NativeCaseHost & Readonly<{ adoptionSeed: NativeAdoptionSeedPort }>;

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

function errorCode(e: unknown): string {
  if (e instanceof LibraryError) return e.code;
  if (e instanceof DatabaseTransactionError) return `db:${String(e.category)}`;
  return e instanceof Error ? e.name : 'unknown';
}
const noTx = (c: ComposeFixtureResult): number => c.observations.originUnderTransaction.length + c.observations.observerErrors.length;

async function sessions<T>(host: NativeAdoptionHost, run: (c: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try { return await run(control); } finally { await control.close(); }
}

const n = async (c: NativeSql, text: string): Promise<number> => Number((await c.query(text)).rows[0]?.n);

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
  roots: string;
  members: string;
  scenes: string;
  preparation: string;
}>;
const str = (v: unknown): string => String(v);
export async function snapshotAdoption(c: NativeSql, ids: NativeAdoptionIds): Promise<AdoptionSnapshot> {
  const sel = (await c.query('SELECT current_view, published_scene_id, active_operation_id FROM fixture_campaign WHERE id = $1 AND owner_id = $2', [ids.campaignId, ids.ownerId])).rows[0];
  const op = (await c.query('SELECT phase FROM fixture_operation WHERE id = $1', [ids.operationId])).rows[0];
  const st = (await c.query('SELECT state, pending_invocation_id FROM library_stage WHERE id = $1', [ids.stageId])).rows[0];
  const ad = (await c.query('SELECT receipt_id, receipt_digest, admitted_root_id, passage_member_version_id FROM library_adoption WHERE stage_id = $1', [ids.stageId])).rows[0];
  const roots = (await c.query(`SELECT string_agg(ordinal::text || ':' || id::text || ':' || digest, ',' ORDER BY ordinal) AS v FROM library_root WHERE library_id = $1`, [ids.storyLibraryId])).rows[0];
  const members = (await c.query(`SELECT count(*)::text || ':' || COALESCE(md5(string_agg(id::text, ',' ORDER BY id::text)), '') AS v FROM library_member_version WHERE library_id = $1`, [ids.storyLibraryId])).rows[0];
  const scenes = (await c.query(`SELECT COALESCE(string_agg(id::text || ':' || md5(s::text), ',' ORDER BY id::text), '') AS v FROM fixture_scene s WHERE campaign_id = $1`, [ids.campaignId])).rows[0];
  const prep = (await c.query(`SELECT COALESCE(string_agg(id::text || ':' || status || ':' || md5(p::text), ',' ORDER BY id::text), '') AS v FROM library_preparation p WHERE stage_id = $1`, [ids.stageId])).rows[0];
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
    roots: roots === undefined || roots.v == null ? '' : str(roots.v),
    members: members === undefined ? '' : str(members.v),
    scenes: scenes === undefined ? '' : str(scenes.v),
    preparation: prep === undefined ? '' : str(prep.v),
  };
}
/** 1 iff the ACTUAL current view or published scene IDENTITY differs (ids compared, never a count of non-null campaigns). */
export function headAdvanceDelta(a: AdoptionSnapshot, b: AdoptionSnapshot): number {
  if (a.selector === null || b.selector === null) return -1;
  return a.selector.currentView !== b.selector.currentView || a.selector.publishedSceneId !== b.selector.publishedSceneId ? 1 : 0;
}
export const snapshotsEqual = (a: AdoptionSnapshot, b: AdoptionSnapshot): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Sum of private-prepared and root/member/scene rows is identical (ROLLBACK of all writes + retained prepared bytes). */
export const preparedRetained = (a: AdoptionSnapshot, b: AdoptionSnapshot): boolean => a.preparation !== '' && a.preparation === b.preparation;

const ctl = (id: string, r: NativeBarrierRoute): FiniteBarrierController =>
  createFiniteBarrierController({ scenarioId: id, policyName: r.policyName, ordinal: r.ordinal, edge: r.edge, action: r.action });

/** The fixture publication caller inside ONE real managed transaction (no second authority). */
type PublishInput = Readonly<{ scope: MissionScope; result: ResultRef; prepared: PreparedRef }>;
function publish(c: ComposeFixtureResult, s: PublishInput, hooks?: PublishFixtureCallerHooks) {
  return c.database.transaction(nativeWritePolicy(ADOPTION_CALLER_POLICY), (tx) =>
    publishFixtureCaller(tx, c.service, { scope: s.scope, result: s.result, prepared: s.prepared, authority: c.authority }, hooks),
  ) as unknown as Promise<Readonly<{ receipt: Readonly<{ id: string; digest: string }> }>>;
}

type Control = keyof NativeAdoptionStage['control'];

/** Count lock waiters in this disposable database only (no other databases, no query text). */
async function lockWaiters(control: NativeSql): Promise<number> {
  return n(control, `SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`);
}
/** Bounded poll of an OBSERVABLE condition (never a sleep standing in for state). */
async function untilBlocked(control: NativeSql): Promise<boolean> {
  for (let i = 0; i < 40; i += 1) {
    if ((await lockWaiters(control)) >= 1) return true;
    await new Promise<void>((r) => setTimeout(r, 25));
  }
  return false;
}

/** Order 1: control action commits first (barrier before caller tx); caller must refuse, zero adoption. */
function controlFirst(id: string, action: Control) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const barrier = ctl(id, route('pause', 'before'));
    const composed = host.compose({ scenarioId: id, barrier, variant: 'original' });
    const running = runFixtureInvocation(id, () => publish(composed, stage)).then(
      (r) => ({ ok: r as unknown, error: undefined as unknown }), (error: unknown) => ({ ok: undefined as unknown, error }));
    await barrier.arrived;
    let heldFailure: unknown;
    try { await stage.control[action](); } catch (e) { heldFailure = e; } finally { barrier.release(); }
    const settled = await running;
    barrier.assertTriggered();
    if (heldFailure !== undefined) throw heldFailure;
    const after = await adoptionRowCounts(control);
    const snap1 = await snapshotAdoption(control, stage.ids);
    return {
      refused: settled.error !== undefined,
      refusalCode: settled.error === undefined ? 'none' : errorCode(settled.error),
      receiptReturned: settled.ok !== undefined,
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      headAdvanceDelta: headAdvanceDelta(snap0, snap1),
      publishedOperationDelta: delta(base, after, 'publishedOperations'),
      preparedRowsRetained: after.library_preparation === base.library_preparation && preparedRetained(snap0, snap1),
      originDelta: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(composed),
    };
  });
}
const controlFirstDisc = (): NativeDiscriminator[] => [
  D('refused', 'caller publication refused after control committed', true),
  D('refusalCode', 'bounded refusal', 'not-eligible'),
  D('receiptReturned', 'no receipt', false),
  zero('rootRowDelta', 'no adopted root'), zero('adoptionRowDelta', 'no receipt row'), zero('sceneRowDelta', 'no scene row'),
  zero('headAdvanceDelta', 'selector/head not advanced'), zero('publishedOperationDelta', 'operation not published'),
  D('preparedRowsRetained', 'private prepared bytes retained', true),
  zero('originDelta', 'no origin during refused adoption'), zero('originUnderTransaction', 'no I/O under tx'),
];

/** Order 2: caller adopts first (pauses in its real tx after adoptPrepared); control blocks, then commits. */
function adoptFirst(id: string, action: Control) {
  return (host: NativeAdoptionHost) => sessions(host, async (control) => {
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const composed = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    let controlRun: Promise<string> | undefined;
    let blocked = false;
    let atHold: Readonly<Record<string, number>> = {};
    const hooks: PublishFixtureCallerHooks = {
      afterAdoptPrepared: async () => {
        controlRun = stage.control[action]().then(() => 'committed', (e: unknown) => errorCode(e));
        blocked = await untilBlocked(control);
        atHold = await adoptionRowCounts(control);
      },
    };
    let receipt: Readonly<{ receipt: Readonly<{ id: string; digest: string }> }> | undefined;
    let error: unknown;
    try { receipt = await runFixtureInvocation(id, () => publish(composed, stage, hooks)); } catch (e) { error = e; }
    let controlOutcome = controlRun === undefined ? 'never-started' : await controlRun;
    // Lock-timeout of the control is deliberate evidence; retry the control action once as eligible.
    if (controlOutcome !== 'committed' && controlOutcome !== 'never-started') {
      controlOutcome = await stage.control[action]().then(() => `retried-after:${controlOutcome}`, (e: unknown) => errorCode(e));
    }
    const after = await adoptionRowCounts(control);
    const snap1 = await snapshotAdoption(control, stage.ids);
    return {
      controlBlockedBehindCaller: blocked,
      publishCommitted: receipt !== undefined && error === undefined,
      rootRowsVisibleToOthersBeforeCommit: delta(base, atHold, 'library_root'),
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      headAdvanceDelta: headAdvanceDelta(snap0, snap1),
      controlCommittedAfterCaller: controlOutcome === 'committed' || controlOutcome.startsWith('retried-after:'),
      adoptedRootRetainedAfterControl: delta(base, after, 'library_root') === 1 && delta(base, after, 'library_adoption') === 1,
      originDelta: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(composed),
    };
  });
}
const adoptFirstDisc = (): NativeDiscriminator[] => [
  D('controlBlockedBehindCaller', 'control observed waiting on a lock held by the caller tx (pg_stat_activity)', true),
  D('publishCommitted', 'caller commits the adoption', true),
  zero('rootRowsVisibleToOthersBeforeCommit', 'uncommitted adopted root invisible to other sessions'),
  D('rootRowDelta', 'exactly one adopted root', 1), D('adoptionRowDelta', 'exactly one receipt', 1),
  D('sceneRowDelta', 'exactly one scene', 1), D('headAdvanceDelta', 'head advanced once', 1),
  D('controlCommittedAfterCaller', 'control then committed', true),
  D('adoptedRootRetainedAfterControl', 'prior admitted root not recalled', true),
  zero('originDelta', 'adoption causes no origin effect'), zero('originUnderTransaction', 'no I/O under tx'),
];

async function executeLateSceneFailure(host: NativeAdoptionHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a5-late-scene-failure-rollback';
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const snap0 = await snapshotAdoption(control, stage.ids);
    const originBefore = await originTotal(host);
    const failing = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    let error: unknown;
    try {
      await runFixtureInvocation(id, () => publish(failing, stage, {
        afterAdoptPrepared: () => { throw FIXTURE_PUBLICATION_ROLLBACK_FAULT; },
      }));
    } catch (e) { error = e; }
    const after = await adoptionRowCounts(control);
    const snapAfter = await snapshotAdoption(control, stage.ids);
    const retry = host.compose({ scenarioId: `${id}-retry`, barrier: null, variant: 'original' });
    let retried = false;
    try { await runFixtureInvocation(`${id}-retry`, () => publish(retry, stage)); retried = true; } catch { retried = false; }
    const final = await adoptionRowCounts(control);
    return {
      faultIsFixtureRollback: error === FIXTURE_PUBLICATION_ROLLBACK_FAULT
        || (error instanceof Error && error.message === FIXTURE_PUBLICATION_ROLLBACK_FAULT.message),
      rootRowDeltaAfterFault: delta(base, after, 'library_root'),
      adoptionRowDeltaAfterFault: delta(base, after, 'library_adoption'),
      sceneRowDeltaAfterFault: delta(base, after, 'fixture_scene'),
      headAdvanceDeltaAfterFault: headAdvanceDelta(snap0, snapAfter),
      publishedOperationDeltaAfterFault: delta(base, after, 'publishedOperations'),
      preparedRowsRetained: after.library_preparation === base.library_preparation && preparedRetained(snap0, snapAfter),
      originDeltaAfterFault: (await originTotal(host)) - originBefore,
      retryAfterRollbackSucceeds: retried,
      adoptionRowsAfterRetry: delta(base, final, 'library_adoption'),
      originUnderTransaction: noTx(failing),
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

async function executeLostAck(host: NativeAdoptionHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a5-lost-ack-exact-receipt';
    const stage = await host.adoptionSeed.seedAdoptionStage(id);
    const base = await adoptionRowCounts(control);
    const originBefore = await originTotal(host);
    const barrier = ctl(id, route('suppress-ack', 'after-commit'));
    const first = host.compose({ scenarioId: id, barrier, variant: 'original' });
    let code = 'no-error';
    try { await runFixtureInvocation(id, () => publish(first, stage)); } catch (e) { code = errorCode(e); }
    barrier.assertTriggered();
    const afterLoss = await adoptionRowCounts(control);
    const committed = (await control.query('SELECT receipt_id, receipt_digest FROM library_adoption LIMIT 2')).rows;
    const retry = host.compose({ scenarioId: `${id}-retry`, barrier: null, variant: 'original' });
    let replay: Readonly<{ receipt: Readonly<{ id: string; digest: string }> }> | undefined;
    let replayError = 'none';
    try { replay = await runFixtureInvocation(`${id}-retry`, () => publish(retry, stage)); } catch (e) { replayError = errorCode(e); }
    const afterReplay = await adoptionRowCounts(control);
    return {
      ackLossCode: code,
      committedAdoptionRows: committed.length,
      adoptionRowDeltaAfterLoss: delta(base, afterLoss, 'library_adoption'),
      rootRowDeltaAfterLoss: delta(base, afterLoss, 'library_root'),
      sceneRowDeltaAfterLoss: delta(base, afterLoss, 'fixture_scene'),
      replayRefusal: replayError,
      replayReceiptIdEqualsCommitted: replay !== undefined && String(committed[0]?.receipt_id) === replay.receipt.id,
      replayReceiptDigestEqualsCommitted: replay !== undefined && String(committed[0]?.receipt_digest) === replay.receipt.digest,
      rowDeltaOnReplay: Object.keys(afterLoss).reduce((a, k) => a + Math.abs((afterReplay[k] ?? 0) - (afterLoss[k] ?? 0)), 0),
      originDeltaTotal: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTx(retry),
    };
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
  A('a5-revoke-after-adopt', 'Adoption commits first; revoke blocked then committed; admitted root retained', 'a5-revoke-after',
    [], adoptFirst('a5-revoke-after-adopt', 'revokeGrant'), adoptFirstDisc()),
  A('a5-cancel-after-adopt', 'Adoption commits first; cancel blocked then committed; admitted root retained', 'a5-cancel-after',
    [], adoptFirst('a5-cancel-after-adopt', 'cancelOperation'), adoptFirstDisc()),
  A('a5-owner-disable-after-adopt', 'Adoption commits first; owner disable blocked then committed; root retained', 'a5-disable-after',
    [], adoptFirst('a5-owner-disable-after-adopt', 'disableOwner'), adoptFirstDisc()),
  A('a5-late-scene-failure-rollback', 'Forced failure after adoptPrepared before scene/selector: full rollback', 'a5-late-failure',
    [], executeLateSceneFailure, [
      D('faultIsFixtureRollback', 'the fixed caller fault, not another error', true),
      zero('rootRowDeltaAfterFault', 'no adopted root'), zero('adoptionRowDeltaAfterFault', 'no receipt'),
      zero('sceneRowDeltaAfterFault', 'no scene'), zero('headAdvanceDeltaAfterFault', 'head not advanced'),
      zero('publishedOperationDeltaAfterFault', 'operation not published'),
      D('preparedRowsRetained', 'private prepared bytes retained', true), zero('originDeltaAfterFault', 'no origin effect'),
      D('retryAfterRollbackSucceeds', 'exact retry adopts after rollback', true),
      D('adoptionRowsAfterRetry', 'exactly one receipt after retry', 1), zero('originUnderTransaction', 'no I/O under tx'),
    ]),
  A('a5-lost-ack-exact-receipt', 'Caller ACK lost after real commit: replay returns the exact committed receipt', 'a5-lost-ack',
    [route('suppress-ack', 'after-commit')], executeLostAck, [
      D('ackLossCode', 'simulated caller ACK loss after REAL commit', 'db:commit-unknown'),
      D('committedAdoptionRows', 'one committed receipt row', 1), D('adoptionRowDeltaAfterLoss', 'one receipt', 1),
      D('rootRowDeltaAfterLoss', 'one root', 1), D('sceneRowDeltaAfterLoss', 'one scene', 1),
      D('replayRefusal', 'replay accepted via historical receipt path', 'none'),
      D('replayReceiptIdEqualsCommitted', 'exact receipt id', true), D('replayReceiptDigestEqualsCommitted', 'exact receipt digest', true),
      zero('rowDeltaOnReplay', 'duplicate publication writes nothing'), zero('originDeltaTotal', 'no origin effect'),
      zero('originUnderTransaction', 'no I/O under tx'),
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
