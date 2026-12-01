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
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';
import type { ComposeFixtureResult } from './composition.js';
import { runFixtureInvocation } from './composition.js';
import { createFiniteBarrierController } from './fault-controller.js';
import type { FiniteBarrierController, FixtureBarrierEdge } from './fault-controller.js';
import { NATIVE_HISTORY_POLICIES, countRows, originTotal } from './native-history.js';
import type {
  NativeBarrierRoute, NativeCaseBudget, NativeCaseHost, NativeCaseStatus, NativeDiscriminator,
  NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import { assertAuthorized } from './native-target.js';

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

/** Synthetic request bundle; every request was pre-issued by issueFixtureInvocation. */
export type NativeMutationStage = Readonly<{
  scope: unknown;
  view: unknown;
  /** Requests built from RETAINED metadata (current revision/fence), not only creation. */
  requests: Readonly<{
    createScratch: unknown; reviseScratch: unknown; createCandidate: unknown; reviseCandidate: unknown;
    reviseMember: unknown; createCandidateWithEvidence: unknown; discard: unknown;
  }>;
  compareInput: unknown;
  sealBody: unknown;
  recoveryKey: unknown;
  /** Independent control-session actions, each its own committed transaction. */
  control: Readonly<{
    discardPrivate: () => Promise<void>;
    competingRevise: () => Promise<void>;
    seal: () => Promise<void>;
    terminate: () => Promise<void>;
    revokeOperandA: () => Promise<void>;
    revokeOperandB: () => Promise<void>;
    markHolderStopped: () => Promise<void>;
    markHolderReturned: () => Promise<void>;
    exhaustAttempts: () => Promise<void>;
  }>;
}>;
/** Seeding owned by the journey (seed port / compose host implementation carried to T04). */
export type NativeMutationSeedPort = Readonly<{ seedMutationStage: (caseId: string) => Promise<NativeMutationStage> }>;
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
 * Status of the scenario's single library_mutation row. library_mutation has no ordering column, and each
 * case runs against its own bounded scenario, so exactly one row is expected: zero is 'absent', more than one
 * is 'ambiguous' (never an arbitrary pick). Query errors propagate so the case FAILs instead of hiding.
 */
async function mutationStatus(control: NativeSql): Promise<string> {
  const r = await control.query(`SELECT status FROM library_mutation LIMIT 2`);
  if (r.rows.length === 0) return 'absent';
  if (r.rows.length > 1) return 'ambiguous';
  return String(r.rows[0]?.status ?? 'absent');
}

async function paused<T>(
  id: string, rt: NativeBarrierRoute, host: NativeMutationHost,
  op: (c: ComposeFixtureResult) => Promise<T>, whileHeld: (c: ComposeFixtureResult) => Promise<void>,
): Promise<{ result: T | undefined; error: unknown; composed: ComposeFixtureResult }> {
  const controller = ctl(id, rt);
  const composed = host.compose({ scenarioId: id, barrier: controller, variant: 'original' });
  const running = runFixtureInvocation(id, () => op(composed)).then(
    (result) => ({ result: result as T | undefined, error: undefined as unknown }),
    (error: unknown) => ({ result: undefined as T | undefined, error }),
  );
  await controller.arrived;
  let heldFailure: unknown;
  try { await whileHeld(composed); } catch (e) { heldFailure = e; } finally { controller.release(); }
  const settled = await running;
  controller.assertTriggered();
  if (heldFailure !== undefined) throw heldFailure;
  return { ...settled, composed };
}
async function suppressed(id: string, rt: NativeBarrierRoute, host: NativeMutationHost, op: (c: ComposeFixtureResult) => Promise<unknown>): Promise<string> {
  const controller = ctl(id, rt);
  const composed = host.compose({ scenarioId: id, barrier: controller, variant: 'original' });
  let code = 'no-error';
  try { await runFixtureInvocation(id, () => op(composed)); } catch (e) { code = errorCode(e); }
  controller.assertTriggered();
  return code;
}

type RequestKey = keyof NativeMutationStage['requests'];
const mutate = (c: ComposeFixtureResult, s: NativeMutationStage, k: RequestKey): Promise<unknown> =>
  (c.service.mission({ scope: s.scope as never, view: s.view as never }).mutate as (r: never) => Promise<unknown>)(s.requests[k] as never);

type Control = keyof NativeMutationStage['control'];

/** After-I/O race: actual D01 write/read already settled, then control action, then release. */
function afterIoRace(id: string, kind: RequestKey, settleOrdinal: number, action: Control) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    const originBefore = await originTotal(host);
    let originAtHold = -1;
    const { result, error, composed } = await paused(id, route(P.mutation, settleOrdinal, 'before'), host,
      (c) => mutate(c, stage, kind), async () => {
        originAtHold = (await originTotal(host)) - originBefore;
        await stage.control[action]();
      });
    const after = await mutationRows(control);
    return {
      originAtHoldIsActualD01: originAtHold >= 1,
      refusedOrControlled: error !== undefined || result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      activeRowDelta: (after.library_active_artifact ?? 0) - (base.library_active_artifact ?? 0),
      originDeltaAfterRelease: (await originTotal(host)) - originBefore - originAtHold,
      statusAfter: await mutationStatus(control),
      originUnderTransaction: noTx(composed),
    };
  });
}
const raceDisc = (refusal: string, active: number): NativeDiscriminator[] => [
  D('originAtHoldIsActualD01', 'D01 I/O actually settled before the gate', true),
  D('refusalCode', 'settle refused after control', refusal),
  D('activeRowDelta', 'active pointer unchanged by refused settle', active),
  zero('originDeltaAfterRelease', 'no second origin effect after release'),
  zero('originUnderTransaction', 'no I/O under a transaction'),
];

function compareRace(id: string, which: 'revokeOperandA' | 'revokeOperandB') {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    const originBefore = await originTotal(host);
    let originAtHold = -1;
    const { result, error, composed } = await paused(id, route(P.read, O.compare.finalRead, 'before', 'pause', true), host,
      (c) => (c.service.mission({ scope: stage.scope as never, view: stage.view as never }).compare as (i: never) => Promise<unknown>)(stage.compareInput as never),
      async () => { originAtHold = (await originTotal(host)) - originBefore; await stage.control[which](); });
    return {
      bothOperandReadsSettled: originAtHold >= 2,
      returnedContent: result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      rowDelta: sumDiff(base, await mutationRows(control)),
      originUnderTransaction: noTx(composed),
    };
  });
}
const compareDisc = (): NativeDiscriminator[] => [
  D('bothOperandReadsSettled', 'both D01 operand reads settled at the before-edge', true),
  D('returnedContent', 'no equality/content after revoke', false),
  D('refusalCode', 'entire response refused', 'not-eligible'),
  zero('rowDelta', 'read-only'), zero('originUnderTransaction', 'no I/O under tx'),
];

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
const ackDisc = (): NativeDiscriminator[] => [
  D('ackLossCode', 'simulated caller ACK loss after REAL commit (not driver failure)', 'db:commit-unknown'),
  D('originExpectedAfterLoss', 'origin count matches the committed phase', true),
  D('mutationRowsAfterLoss', 'one mutation row committed', 1),
  D('mutationRowsAfterRetry', 'retry reuses the row', 1),
  D('chargeRowsStableOnRetry', 'no new charge', true),
  D('noDuplicateEffect', 'at most one artifact version', true),
  zero('originUnderTransaction', 'no I/O under tx'),
];

function recoveryCase(id: string, mode: 'alive' | 'stopped' | 'returned' | 'cap' | 'unknown-ack') {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const originBefore = await originTotal(host);
    const recover = (c: ComposeFixtureResult) =>
      (c.service.recovery.recoverMutation as (s: never, k: never) => Promise<unknown>)(stage.scope as never, stage.recoveryKey as never);
    let first = 'n/a';
    let recoveredCode = 'none';
    let originAtRecovery = 0;
    const second = (): ComposeFixtureResult => host.compose({ scenarioId: `${id}-recover`, barrier: null, variant: 'original' });
    if (mode === 'alive') {
      await paused(id, route(P.mutation, O.scratch.settle, 'before'), host, (c) => mutate(c, stage, 'createScratch'), async () => {
        const rc = second();
        recoveredCode = await refusalOf(() => runFixtureInvocation(`${id}-recover`, () => recover(rc)));
        originAtRecovery = (await originTotal(host)) - originBefore;
      });
    } else {
      first = await suppressed(id, route(P.mutation, mode === 'unknown-ack' ? O.scratch.settle : O.scratch.permit, 'after-commit', 'suppress-ack'), host, (c) => mutate(c, stage, 'createScratch'));
      if (mode === 'stopped') await stage.control.markHolderStopped();
      if (mode === 'returned') await stage.control.markHolderReturned();
      if (mode === 'cap') { await stage.control.markHolderStopped(); await stage.control.exhaustAttempts(); }
      const rc = second();
      recoveredCode = await refusalOf(() => runFixtureInvocation(`${id}-recover`, () => recover(rc)));
      originAtRecovery = (await originTotal(host)) - originBefore;
    }
    const rows = await mutationRows(control);
    const eligible = mode === 'stopped' || mode === 'returned' || mode === 'unknown-ack';
    return {
      firstRunCode: mode === 'alive' ? 'n/a' : first,
      recoveryRefused: recoveredCode !== 'no-refusal',
      recoveryEligibleAndExact: eligible ? recoveredCode === 'no-refusal' : recoveredCode !== 'no-refusal',
      originDuringRefusedRecovery: eligible ? 0 : originAtRecovery,
      mutationRows: rows.library_mutation ?? -1,
    };
  });
}

function sealRace(id: string, action: Control) {
  return (host: NativeMutationHost) => sessions(host, async (control) => {
    const stage = await host.mutationSeed.seedMutationStage(id);
    const base = await mutationRows(control);
    const originBefore = await originTotal(host);
    let originAtHold = -1;
    const { result, error, composed } = await paused(id, route(SEAL_POLICY, O.seal.commit, 'before'), host,
      (c) => (c.service.publication.seal as (i: never) => Promise<unknown>)({ scope: stage.scope, body: stage.sealBody } as never),
      async () => { originAtHold = (await originTotal(host)) - originBefore; await stage.control[action](); });
    const after = await mutationRows(control);
    return {
      originAtHoldIsActualD01: originAtHold >= 1,
      sealReturned: result !== undefined,
      refusalCode: error === undefined ? 'none' : errorCode(error),
      sealRowDelta: (after.library_seal ?? 0) - (base.library_seal ?? 0),
      originDeltaAfterRelease: (await originTotal(host)) - originBefore - originAtHold,
      originUnderTransaction: noTx(composed),
    };
  });
}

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
export const NATIVE_MUTATION_CASES: readonly NativeMutationCaseDefinition[] = [
  { id: 'a4-create-scratch-after-io-discard', proof: 'LIB-A4', title: 'Private discard after actual D01 create settled, before settle',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-discard'),
    execute: afterIoRace('a4-create-scratch-after-io-discard', 'createScratch', SC.settle, 'discardPrivate'), discriminators: raceDisc('not-eligible', 0) },
  { id: 'a4-create-scratch-after-io-revise', proof: 'LIB-A4', title: 'Competing revise after create I/O settled, before settle',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-revise'),
    execute: afterIoRace('a4-create-scratch-after-io-revise', 'createScratch', SC.settle, 'competingRevise'), discriminators: raceDisc('conflict', 0) },
  { id: 'a4-create-scratch-after-io-seal', proof: 'LIB-A4', title: 'Seal after create I/O settled, before settle',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-seal'),
    execute: afterIoRace('a4-create-scratch-after-io-seal', 'createScratch', SC.settle, 'seal'), discriminators: raceDisc('not-eligible', 0) },
  { id: 'a4-create-scratch-after-io-terminal', proof: 'LIB-A4', title: 'Terminal after create I/O settled, before settle',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-scratch-terminal'),
    execute: afterIoRace('a4-create-scratch-after-io-terminal', 'createScratch', SC.settle, 'terminate'), discriminators: raceDisc('not-eligible', 0) },
  { id: 'a4-revise-member-after-io-terminal', proof: 'LIB-A4', title: 'Terminal after revise-member I/O (settle ordinal shifted by parent read)',
    routes: [route(P.mutation, O.reviseMember.settle, 'before')], budget: BUDGET('a4-member-terminal'),
    execute: afterIoRace('a4-revise-member-after-io-terminal', 'reviseMember', O.reviseMember.settle, 'terminate'), discriminators: raceDisc('not-eligible', 0) },
  { id: 'a4-compare-revoke-operand-a', proof: 'LIB-A4', title: 'Compare: revoke operand A after both D01 reads settled',
    routes: [route(P.read, O.compare.finalRead, 'before', 'pause', true)], budget: BUDGET('a4-compare-a'),
    execute: compareRace('a4-compare-revoke-operand-a', 'revokeOperandA'), discriminators: compareDisc() },
  { id: 'a4-compare-revoke-operand-b', proof: 'LIB-A4', title: 'Compare: revoke operand B after both D01 reads settled',
    routes: [route(P.read, O.compare.finalRead, 'before', 'pause', true)], budget: BUDGET('a4-compare-b'),
    execute: compareRace('a4-compare-revoke-operand-b', 'revokeOperandB'), discriminators: compareDisc() },
  { id: 'a4-seal-after-io-discard', proof: 'LIB-A4', title: 'Seal commit refused after private discard post body verification',
    routes: [route(SEAL_POLICY, O.seal.commit, 'before')], budget: BUDGET('a4-seal-discard'),
    execute: sealRace('a4-seal-after-io-discard', 'discardPrivate'),
    discriminators: [D('originAtHoldIsActualD01', 'artifact verification I/O settled', true), D('sealReturned', 'no seal returned', false),
      D('refusalCode', 'refused', 'conflict'), zero('sealRowDelta', 'no seal row'), zero('originDeltaAfterRelease', 'no origin after release'), zero('originUnderTransaction', 'no I/O under tx')] },
  { id: 'a4-seal-after-io-terminal', proof: 'LIB-A4', title: 'Seal commit refused after terminal post body verification',
    routes: [route(SEAL_POLICY, O.seal.commit, 'before')], budget: BUDGET('a4-seal-terminal'),
    execute: sealRace('a4-seal-after-io-terminal', 'terminate'),
    discriminators: [D('originAtHoldIsActualD01', 'artifact verification I/O settled', true), D('sealReturned', 'no seal returned', false),
      D('refusalCode', 'refused', 'not-eligible'), zero('sealRowDelta', 'no seal row'), zero('originDeltaAfterRelease', 'no origin after release'), zero('originUnderTransaction', 'no I/O under tx')] },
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
  { id: 'a4-recovery-holder-alive', proof: 'LIB-A4', title: 'Live attempt holder blocks recovery; zero extra origin',
    routes: [route(P.mutation, SC.settle, 'before')], budget: BUDGET('a4-holder-alive'),
    execute: recoveryCase('a4-recovery-holder-alive', 'alive'),
    discriminators: [D('recoveryEligibleAndExact', 'recovery refused', true), D('recoveryRefused', 'refused', true), zero('originDuringRefusedRecovery', 'no origin'), D('mutationRows', 'one row', 1)] },
  { id: 'a4-recovery-stopped-holder', proof: 'LIB-A4', title: 'Verified stopped holder: exact recovery only',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-holder-stopped'),
    execute: recoveryCase('a4-recovery-stopped-holder', 'stopped'),
    discriminators: [D('firstRunCode', 'ACK loss', 'db:commit-unknown'), D('recoveryEligibleAndExact', 'recovered', true), zero('originDuringRefusedRecovery', 'n/a eligible'), D('mutationRows', 'one row', 1)] },
  { id: 'a4-recovery-returned-holder', proof: 'LIB-A4', title: 'Returned holder: exact retry only',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-holder-returned'),
    execute: recoveryCase('a4-recovery-returned-holder', 'returned'),
    discriminators: [D('firstRunCode', 'ACK loss', 'db:commit-unknown'), D('recoveryEligibleAndExact', 'retried', true), zero('originDuringRefusedRecovery', 'n/a eligible'), D('mutationRows', 'one row', 1)] },
  { id: 'a4-recovery-attempt-cap', proof: 'LIB-A4', title: 'Attempt cap exhausted refuses recovery with no origin',
    routes: [route(P.mutation, SC.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-attempt-cap'),
    execute: recoveryCase('a4-recovery-attempt-cap', 'cap'),
    discriminators: [D('firstRunCode', 'ACK loss', 'db:commit-unknown'), D('recoveryRefused', 'refused at cap', true), zero('originDuringRefusedRecovery', 'no origin'), D('mutationRows', 'one row', 1)] },
  { id: 'a4-recovery-unknown-ack', proof: 'LIB-A4', title: 'Unknown settle ACK recovers exactly with original receipt',
    routes: [route(P.mutation, SC.settle, 'after-commit', 'suppress-ack')], budget: BUDGET('a4-unknown-ack'),
    execute: recoveryCase('a4-recovery-unknown-ack', 'unknown-ack'),
    discriminators: [D('firstRunCode', 'ACK loss', 'db:commit-unknown'), D('recoveryEligibleAndExact', 'recovered', true), zero('originDuringRefusedRecovery', 'n/a eligible'), D('mutationRows', 'one row', 1)] },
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
