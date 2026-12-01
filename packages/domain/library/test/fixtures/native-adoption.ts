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
import type { ComposeFixtureResult } from './composition.js';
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

/** Prepared passage ready for adoption (result-ready operation, retained private prepared bytes). */
export type NativeAdoptionStage = Readonly<{
  scope: MissionScope;
  result: ResultRef;
  prepared: PreparedRef;
  /** Independent control-session actions; each is its own committed transaction taking real locks. */
  control: Readonly<{
    revokeGrant: () => Promise<void>;
    cancelOperation: () => Promise<void>;
    disableOwner: () => Promise<void>;
  }>;
}>;
export type NativeAdoptionSeedPort = Readonly<{ seedAdoptionStage: (caseId: string) => Promise<NativeAdoptionStage> }>;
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
    headAdvanced: await n(control, 'SELECT count(*)::int AS n FROM fixture_campaign WHERE published_scene_id IS NOT NULL'),
    publishedOperations: await n(control, `SELECT count(*)::int AS n FROM fixture_operation WHERE phase = 'published'`),
  };
}
const delta = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>, k: string): number => (b[k] ?? 0) - (a[k] ?? 0);

const ctl = (id: string, r: NativeBarrierRoute): FiniteBarrierController =>
  createFiniteBarrierController({ scenarioId: id, policyName: r.policyName, ordinal: r.ordinal, edge: r.edge, action: r.action });

/** The fixture publication caller inside ONE real managed transaction (no second authority). */
function publish(c: ComposeFixtureResult, s: NativeAdoptionStage, hooks?: PublishFixtureCallerHooks) {
  return c.database.transaction(nativeWritePolicy(ADOPTION_CALLER_POLICY), (tx) =>
    publishFixtureCaller(tx, c.service, { scope: s.scope, result: s.result, prepared: s.prepared, authority: c.authority }, hooks),
  ) as Promise<Readonly<{ receipt: Readonly<{ id: string; digest: string }> }>>;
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
    return {
      refused: settled.error !== undefined,
      refusalCode: settled.error === undefined ? 'none' : errorCode(settled.error),
      receiptReturned: settled.ok !== undefined,
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      headAdvanceDelta: delta(base, after, 'headAdvanced'),
      publishedOperationDelta: delta(base, after, 'publishedOperations'),
      preparedRowsRetained: after.library_preparation === base.library_preparation && (after.library_preparation ?? 0) >= 1,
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
    return {
      controlBlockedBehindCaller: blocked,
      publishCommitted: receipt !== undefined && error === undefined,
      rootRowsVisibleToOthersBeforeCommit: delta(base, atHold, 'library_root'),
      rootRowDelta: delta(base, after, 'library_root'),
      adoptionRowDelta: delta(base, after, 'library_adoption'),
      sceneRowDelta: delta(base, after, 'fixture_scene'),
      headAdvanceDelta: delta(base, after, 'headAdvanced'),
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
    const originBefore = await originTotal(host);
    const failing = host.compose({ scenarioId: id, barrier: null, variant: 'original' });
    let error: unknown;
    try {
      await runFixtureInvocation(id, () => publish(failing, stage, {
        afterAdoptPrepared: () => { throw FIXTURE_PUBLICATION_ROLLBACK_FAULT; },
      }));
    } catch (e) { error = e; }
    const after = await adoptionRowCounts(control);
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
      headAdvanceDeltaAfterFault: delta(base, after, 'headAdvanced'),
      publishedOperationDeltaAfterFault: delta(base, after, 'publishedOperations'),
      preparedRowsRetained: after.library_preparation === base.library_preparation && (after.library_preparation ?? 0) >= 1,
      originDeltaAfterFault: (await originTotal(host)) - originBefore,
      retryAfterRollbackSucceeds: retried,
      adoptionRowsAfterRetry: delta(base, final, 'library_adoption'),
      originUnderTransaction: noTx(failing),
    };
  });
}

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
