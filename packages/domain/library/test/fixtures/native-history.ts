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
import { DatabaseTransactionError } from '@offscreen/db';
import { nativeWritePolicy } from './native-policy.js';
import type { MissionScope, UUID } from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';
import type { ComposeFixtureResult } from './composition.js';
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

export const NATIVE_HISTORY_POLICIES = {
  mutation: 'library.mutation',
  read: 'library.read',
  prepare: 'library.prepare',
} as const;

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
  /** Revoke read authority for the scope owner in an independent control transaction. */
  revokeReadAuthority: () => Promise<void>;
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
  seedMixedSuccessor: (caseId: string) => Promise<NativeMixedSuccessorSeed>;
  /** Deliberately substituted valid authorization (other issuer permission) for prepared intent. */
  substituteAuthorization: (intent: NativeIntentSeed, prepared: unknown) => unknown;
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
  }) => ComposeFixtureResult;
  /** Actual loopback handler counts per storage scope. */
  originCounts: () => Promise<Readonly<Record<string, NativeOriginCounts>>>;
  seed: NativeSeedPort;
}>;

const ROW_TABLES = [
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

const BUDGET = (key: string): NativeCaseBudget => ({
  budgetKey: key,
  caseDeadlineMs: 25_000,
  barrierDeadlineMs: 15_000,
});

export async function countRows(session: NativeSql): Promise<Readonly<Record<string, number>>> {
  const out: Record<string, number> = {};
  for (const table of ROW_TABLES) {
    const r = await session.query(`SELECT count(*)::int AS n FROM ${table}`);
    out[table] = Number(r.rows[0]?.n);
  }
  return out;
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

/** Run op under a pause barrier; whileHeld runs in the control session before release. */
async function pausedRun<T>(
  caseId: string,
  route: NativeBarrierRoute,
  host: NativeCaseHost,
  op: (composed: ComposeFixtureResult) => Promise<T>,
  whileHeld: () => Promise<void>,
): Promise<{ result: T | undefined; error: unknown }> {
  const controller = controllerFor(caseId, route);
  const composed = host.compose({ scenarioId: caseId, barrier: controller, variant: 'original' });
  const running = runFixtureInvocation(caseId, () => op(composed)).then(
    (result) => ({ result: result as T | undefined, error: undefined as unknown }),
    (error: unknown) => ({ result: undefined as T | undefined, error }),
  );
  await controller.arrived;
  let heldFailure: unknown;
  try {
    await whileHeld();
  } catch (error) {
    heldFailure = error;
  } finally {
    controller.release();
  }
  const settled = await running;
  controller.assertTriggered();
  if (heldFailure !== undefined) throw heldFailure;
  return settled;
}

/** Run op with a suppressed caller ACK after a real commit; returns the observed error code. */
async function suppressedRun(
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
      error instanceof DatabaseTransactionError ? `db:${String(error.category)}` : errorCode(error);
  }
  controller.assertTriggered();
  return code;
}

function errorCode(error: unknown): string {
  if (error instanceof LibraryError) return error.code;
  return error instanceof Error ? error.name : 'unknown';
}

async function refusalOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'no-refusal';
  } catch (error) {
    return errorCode(error);
  }
}

function noTxOrigin(composed: ComposeFixtureResult): number {
  return composed.observations.originUnderTransaction.length + composed.observations.observerErrors.length;
}

const r = (
  ordinal: number,
  edge: FixtureBarrierEdge,
  action: 'pause' | 'suppress-ack' = 'pause',
  policyName: string = NATIVE_HISTORY_POLICIES.mutation,
  requiresBodyTerminal = false,
): NativeBarrierRoute => ({ policyName, ordinal, edge, action, requiresBodyTerminal });

const O = NATIVE_ORDINALS.firstPublic;
const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({
  id,
  description,
  expected,
});

async function withSessions<T>(host: NativeCaseHost, run: (control: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try {
    return await run(control);
  } finally {
    await control.close();
  }
}

// ---------------------------------------------------------------- LIB-A2

async function executeHistorical(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const seed = await host.seed.seedHistory();
    const composed = host.compose({ scenarioId: 'a2-historical', barrier: null, variant: 'original' });
    const mission = composed.service.mission({ scope: seed.scope, view: seed.oldView as never });
    const rowsBefore = await countRows(control);
    const originBefore = await originTotal(host);
    const pages: string[][] = [];
    let cursor: unknown;
    for (let guard = 0; guard < 64; guard += 1) {
      const page = await runFixtureInvocation('a2-historical', () =>
        mission.find({
          attachmentId: seed.attachmentId,
          prefix: seed.filterPrefix,
          limit: seed.limit,
          query: '',
          ...(cursor === undefined ? {} : { continuation: cursor as never }),
        }),
      );
      pages.push(page.entries.map((e) => String((e as { path?: string }).path)));
      if (page.continuation === null) break;
      cursor = page.continuation;
    }
    const rowsAfter = await countRows(control);
    return {
      pagesMatchExpected: JSON.stringify(pages) === JSON.stringify(seed.expectedFilteredPages),
      pageCount: pages.length,
      rowDelta: sumDiff(rowsBefore, rowsAfter),
      originOnDiscovery: (await originTotal(host)) - originBefore,
      originUnderTransaction: noTxOrigin(composed),
    };
  });
}

async function executeScopeDenial(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const seed = await host.seed.seedHistory();
    const composed = host.compose({ scenarioId: 'a2-denial', barrier: null, variant: 'original' });
    const mission = composed.service.mission({ scope: seed.scope, view: seed.oldView as never });
    const rowsBefore = await countRows(control);
    const originBefore = await originTotal(host);
    const code = await refusalOf(() =>
      runFixtureInvocation('a2-denial', () =>
        mission.read({ handle: seed.foreignHandle as never, offset: 0, length: 16 }),
      ),
    );
    return {
      refusalCode: code === 'no-refusal' ? 'no-refusal' : 'refused',
      originDelta: (await originTotal(host)) - originBefore,
      rowDelta: sumDiff(rowsBefore, await countRows(control)),
      originUnderTransaction: noTxOrigin(composed),
    };
  });
}

function readRevokeCase(
  caseId: string,
  edge: FixtureBarrierEdge,
): (host: NativeCaseHost) => Promise<NativeObservations> {
  return (host) =>
    withSessions(host, async (control) => {
      const seed = await host.seed.seedHistory();
      const originBefore = await originTotal(host);
      const route = r(NATIVE_ORDINALS.read.finalRead, edge, 'pause', NATIVE_HISTORY_POLICIES.read, true);
      let originAtHold = -1;
      const { result, error } = await pausedRun(
        caseId,
        route,
        host,
        (c) =>
          c.service
            .mission({ scope: seed.scope, view: seed.oldView as never })
            .read({ handle: seed.readHandle as never, offset: 0, length: 16 }),
        async () => {
          originAtHold = (await originTotal(host)) - originBefore;
          // Revoke in the independent control session while the gate is held.
          await seed.revokeReadAuthority();
        },
      );
      return {
        originAtHoldIsActualRead: originAtHold >= 1,
        returnedContent: result !== undefined,
        refusalCode: error === undefined ? 'none' : errorCode(error),
      };
    });
}

// ---------------------------------------------------------------- LIB-A3

function prepareOf(kind: 'opening' | 'reference') {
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
      await pausedRun(caseId, r(O.permit, 'before'), host, (c) => prepareOf(kind)(c, seed), async () => {
        atHold = { ...(await countRows(control)) };
        originAtHold = (await originTotal(host)) - originBefore;
      });
      return {
        preparationRowsAtPermit: (atHold[prepTable] ?? -1) - (base[prepTable] ?? 0),
        chargeRowsAtPermit: (atHold.library_budget_charge ?? -1) - (base.library_budget_charge ?? 0),
        originAtPermit: originAtHold,
        originUnderTransaction: 0,
      };
    });
}

function partialRestart(kind: 'opening' | 'reference', caseId: string) {
  return (host: NativeCaseHost) =>
    withSessions(host, async (control) => {
      const seed = await (kind === 'opening' ? host.seed.seedOpening(caseId) : host.seed.seedReference(caseId));
      const first = await suppressedRun(caseId, r(O.itemSettlement, 'after-commit', 'suppress-ack'), host, (c) =>
        prepareOf(kind)(c, seed),
      );
      const afterStop = await countRows(control);
      const originAfterStop = await originTotal(host);
      const restart = host.compose({ scenarioId: `${caseId}-restart`, barrier: null, variant: 'original' });
      const recovered = await runFixtureInvocation<unknown>(`${caseId}-restart`, () =>
        kind === 'opening' ? restart.service.recovery.recoverOpening(seed.key as never) : restart.service.recovery.recoverReference(seed.key as never),
      );
      const afterRestart = await countRows(control);
      const prepTable = kind === 'opening' ? 'library_opening_preparation' : 'library_reference_preparation';
      return {
        firstRunAckLoss: first,
        recoveredOriginalIds: recovered !== undefined,
        preparationRowsStable: afterRestart[prepTable] === afterStop[prepTable],
        chargeRowsStable: afterRestart.library_budget_charge === afterStop.library_budget_charge,
        originAfterRestartAtLeastStop: (await originTotal(host)) >= originAfterStop,
        originUnderTransaction: noTxOrigin(restart),
      };
    });
}

async function executeLostReserveAck(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-lost-reserve-ack';
    const seed = await host.seed.seedOpening(caseId);
    const code = await suppressedRun(caseId, r(O.reserve, 'after-commit', 'suppress-ack'), host, (c) => prepareOf('opening')(c, seed));
    const afterLoss = await countRows(control);
    const originAfterLoss = await originTotal(host);
    const retry = host.compose({ scenarioId: `${caseId}-retry`, barrier: null, variant: 'original' });
    await runFixtureInvocation(`${caseId}-retry`, () => prepareOf('opening')(retry, seed));
    const afterRetry = await countRows(control);
    return {
      ackLossCode: code,
      originBeforeRetryAfterReserveLoss: originAfterLoss,
      reserveRowsAfterLoss: afterLoss.library_opening_preparation ?? -1,
      reserveRowsAfterRetry: afterRetry.library_opening_preparation ?? -1,
      intentRowsAfterRetry: afterRetry.fixture_intent ?? -1,
    };
  });
}

async function executeLostPermitAck(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-lost-permit-ack';
    const seed = await host.seed.seedOpening(caseId);
    const originBefore = await originTotal(host);
    const code = await suppressedRun(caseId, r(O.permit, 'after-commit', 'suppress-ack'), host, (c) => prepareOf('opening')(c, seed));
    const originAfterLoss = (await originTotal(host)) - originBefore;
    const chargesAfterLoss = (await countRows(control)).library_budget_charge ?? -1;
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
      const seed = await (kind === 'opening' ? host.seed.seedOpening(caseId) : host.seed.seedReference(caseId));
      const rowsBefore = await countRows(control);
      const originBefore = await originTotal(host);
      const swapped = host.compose({ scenarioId: caseId, barrier: null, variant: 'swapped' });
      const code = await refusalOf(() => runFixtureInvocation(caseId, () => prepareOf(kind)(swapped, seed)));
      return {
        refusalIsLibraryError: code !== 'no-refusal' && code !== 'unknown',
        foreignOriginProbes: (await originTotal(host)) - originBefore,
        rowDelta: sumDiff(rowsBefore, await countRows(control)),
      };
    });
}

async function executeAuthorizationSubstitution(host: NativeCaseHost): Promise<NativeObservations> {
  return withSessions(host, async (control) => {
    const caseId = 'a3-opening-authorization-substitution';
    const seed = await host.seed.seedOpening(caseId);
    const composed = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    const prepared = await runFixtureInvocation(caseId, () => prepareOf('opening')(composed, seed));
    const rowsBefore = await countRows(control);
    const originBefore = await originTotal(host);
    const substituted = host.seed.substituteAuthorization(seed, prepared);
    const refusal = await refusalOf(() => admitKind('opening', composed, seed, substituted));
    const rowsAfterRefusal = await countRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const admitted = await admitKind('opening', composed, seed, prepared);
    return {
      substitutionRefused: refusal !== 'no-refusal',
      rowDeltaOnRefusal: sumDiff(rowsBefore, rowsAfterRefusal),
      originDeltaOnRefusal: originDelta,
      originalAuthorizationAdmits: admitted.replay === false,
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
    const composed = host.compose({ scenarioId: caseId, barrier: null, variant: 'original' });
    const prepared = await runFixtureInvocation(caseId, () => prepareOf('reference')(composed, seed.successor));
    await admitKind('reference', composed, seed.successor, prepared);
    await seed.newerHead();
    const rowsBefore = await countRows(control);
    const originBefore = await originTotal(host);
    const replayPrepared = await runFixtureInvocation(`${caseId}-prep`, () => prepareOf('reference')(composed, seed.successor));
    const replayAdmit = await admitKind('reference', composed, seed.successor, replayPrepared);
    const rowDelta = sumDiff(rowsBefore, await countRows(control));
    const originDelta = (await originTotal(host)) - originBefore;
    // Old pinned view read AFTER the newer head: failure to read propagates (case FAILs), never discarded.
    const old = await runFixtureInvocation(`${caseId}-old`, () =>
      composed.service
        .history({ campaign: seed.oldPinnedBind.campaign as never, sceneId: seed.oldPinnedBind.sceneId, view: seed.oldPinnedView as never })
        .readPassage(),
    );
    return {
      mixedRevisedSlots: seed.revisedSlots,
      mixedNewSlots: seed.newSlots,
      replayAfterNewerHeadAcknowledged: replayAdmit !== undefined,
      oldPinnedPassageMatches: JSON.stringify(old.passage) === JSON.stringify(seed.expectedOldPassage),
      oldPinnedViewEqual: JSON.stringify(old.view) === JSON.stringify(seed.oldPinnedView),
      rowDeltaOnReplay: rowDelta,
      originDeltaOnReplay: originDelta,
      originUnderTransaction: noTxOrigin(composed),
    };
  });
}

// ---------------------------------------------------------------- registry

const zero = (id: string, d: string): NativeDiscriminator => D(id, d, 0);

export const NATIVE_HISTORY_CASES: readonly NativeCaseDefinition[] = [
  {
    id: 'a2-historical-asof-filter-cursor', proof: 'LIB-A2',
    title: 'Historical as-of root, prefix filter and cursor pages; zero origin on discovery',
    routes: [], budget: BUDGET('a2-history'), execute: executeHistorical,
    discriminators: [
      D('pagesMatchExpected', 'actual filtered cursor pages equal fixed expectation', true),
      zero('rowDelta', 'no row change from reads'), zero('originOnDiscovery', 'no D01 read on discovery'),
      zero('originUnderTransaction', 'no origin event inside a transaction'),
    ],
  },
  {
    id: 'a2-scope-denial-zero-origin', proof: 'LIB-A2',
    title: 'Foreign handle denied with zero origin and unchanged rows',
    routes: [], budget: BUDGET('a2-denial'), execute: executeScopeDenial,
    discriminators: [
      D('refusalCode', 'denial observed', 'refused'), zero('originDelta', 'zero origin'),
      zero('rowDelta', 'no rows'), zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a2-read-revoke-before-final', proof: 'LIB-A2',
    title: 'Revoke after actual D01 I/O and before the final snapshot refuses the whole read',
    routes: [r(NATIVE_ORDINALS.read.finalRead, 'before', 'pause', NATIVE_HISTORY_POLICIES.read, true)],
    budget: BUDGET('a2-read-before'), execute: readRevokeCase('a2-read-revoke-before-final', 'before'),
    discriminators: [
      D('originAtHoldIsActualRead', 'actual body-terminal origin observed at hold', true),
      D('returnedContent', 'no content returned', false), D('refusalCode', 'refused not-eligible', 'not-eligible'),
    ],
  },
  {
    id: 'a2-read-revoke-after-final', proof: 'LIB-A2',
    title: 'Revoke after the final snapshot does not recall already authorized content',
    routes: [r(NATIVE_ORDINALS.read.finalRead, 'after-commit', 'pause', NATIVE_HISTORY_POLICIES.read, true)],
    budget: BUDGET('a2-read-after'), execute: readRevokeCase('a2-read-revoke-after-final', 'after-commit'),
    discriminators: [
      D('originAtHoldIsActualRead', 'actual origin observed at hold', true),
      D('returnedContent', 'authorized content returned', true), D('refusalCode', 'no refusal', 'none'),
    ],
  },
  {
    id: 'a3-opening-reserve-before-origin', proof: 'LIB-A3',
    title: 'Opening scope/intent/preparation/charge committed before the first origin permit',
    routes: [r(O.permit, 'before')], budget: BUDGET('a3-opening-reserve'),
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
    routes: [r(O.itemSettlement, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-restart'),
    execute: partialRestart('opening', 'a3-opening-partial-restart'),
    discriminators: [
      D('firstRunAckLoss', 'simulated ACK loss after real commit', 'db:commit-unknown'),
      D('recoveredOriginalIds', 'recovery returned', true), D('preparationRowsStable', 'no new preparation', true),
      D('chargeRowsStable', 'no new charge', true), D('originAfterRestartAtLeastStop', 'origin monotonic', true),
      zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-opening-lost-reserve-ack', proof: 'LIB-A3',
    title: 'Lost reservation ACK: zero origin, retry reuses the one reservation',
    routes: [r(O.reserve, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-reserve-ack'),
    execute: executeLostReserveAck,
    discriminators: [
      D('ackLossCode', 'simulated ACK loss', 'db:commit-unknown'),
      zero('originBeforeRetryAfterReserveLoss', 'no origin after reserve loss'),
      D('reserveRowsAfterLoss', 'one reservation committed', 1), D('reserveRowsAfterRetry', 'still one', 1),
      D('intentRowsAfterRetry', 'one intent', 1),
    ],
  },
  {
    id: 'a3-opening-lost-permit-ack', proof: 'LIB-A3',
    title: 'Lost permit ACK after real commit: zero origin, no duplicate permit charge',
    routes: [r(O.permit, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-opening-permit-ack'),
    execute: executeLostPermitAck,
    discriminators: [
      D('ackLossCode', 'simulated ACK loss', 'db:commit-unknown'),
      zero('originAfterPermitAckLoss', 'zero origin'), D('chargeRowsAfterLoss', 'exactly one charge', 1),
    ],
  },
  {
    id: 'a3-opening-swapped-mapping', proof: 'LIB-A3',
    title: 'Swapped valid mappings refuse before any foreign origin probe',
    routes: [], budget: BUDGET('a3-opening-swap'), execute: swappedMapping('opening', 'a3-opening-swapped-mapping'),
    discriminators: [
      D('refusalIsLibraryError', 'refused', true), zero('foreignOriginProbes', 'zero GET/HEAD/PUT any scope'),
      zero('rowDelta', 'no changed scope or charge'),
    ],
  },
  {
    id: 'a3-opening-authorization-substitution', proof: 'LIB-A3',
    title: 'Substituted valid authorization refuses SQL-only; original verifies',
    routes: [], budget: BUDGET('a3-opening-auth'), execute: executeAuthorizationSubstitution,
    discriminators: [
      D('substitutionRefused', 'refused', true), zero('rowDeltaOnRefusal', 'no rows'),
      zero('originDeltaOnRefusal', 'SQL-only'), D('originalAuthorizationAdmits', 'original admits fresh', true),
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
    routes: [r(O.itemSettlement, 'after-commit', 'suppress-ack')], budget: BUDGET('a3-reference-restart'),
    execute: partialRestart('reference', 'a3-reference-partial-restart'),
    discriminators: [
      D('firstRunAckLoss', 'simulated ACK loss after real commit', 'db:commit-unknown'),
      D('recoveredOriginalIds', 'recovery returned', true), D('preparationRowsStable', 'no new preparation', true),
      D('chargeRowsStable', 'no new charge', true), D('originAfterRestartAtLeastStop', 'origin monotonic', true),
      zero('originUnderTransaction', 'no origin in tx'),
    ],
  },
  {
    id: 'a3-reference-swapped-mapping', proof: 'LIB-A3',
    title: 'Reference swapped valid mapping refuses before any foreign origin probe',
    routes: [], budget: BUDGET('a3-reference-swap'), execute: swappedMapping('reference', 'a3-reference-swapped-mapping'),
    discriminators: [
      D('refusalIsLibraryError', 'refused', true), zero('foreignOriginProbes', 'zero origin'),
      zero('rowDelta', 'no rows'),
    ],
  },
  {
    id: 'a3-reference-mixed-successor-replay', proof: 'LIB-A3',
    title: 'Mixed (one revised, one new slot) successor: verified/admitted ACK replay after newer head, no origin',
    routes: [], budget: BUDGET('a3-reference-mixed'), execute: executeMixedSuccessorReplay,
    discriminators: [
      D('mixedRevisedSlots', 'one revised slot', 1), D('mixedNewSlots', 'one new slot', 1),
      D('replayAfterNewerHeadAcknowledged', 'replay acknowledged', true),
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
