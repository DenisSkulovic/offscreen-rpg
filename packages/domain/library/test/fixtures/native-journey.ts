/**
 * LIB-E1-12 T04 part a: representative native journey definition (PROOF 2) and the injected host
 * builder. SOURCE ONLY until a separately authorized native run. Importing connects to nothing; the
 * host refuses an unauthorized/forged AuthorizedTarget BEFORE any connection factory call. The SQL
 * session factory is injected by the runner (part c) from the authorized target; this file performs
 * no connection discovery and has no defaults. Actual A2-A8 outcomes are recorded only by a real run.
 *
 * STILL OPEN (see report): NativeSeedPort members and NativeMutationSeedPort need D01-backed release
 * data and live-run decisions; here they refuse with seed-unimplemented rather than fake data.
 * `reserveOpeningFromData` / `reserveReferenceFromData` are the real, tested builders they will call.
 */
import type { Database } from '@offscreen/db';
import type { AccountId, UUID } from '@offscreen/library/contracts';
import type { ExecutorContext, NamespaceConfig } from '@offscreen/library/server';
import { composeFixture } from './composition.js';
import type { OriginLedger } from './native-observations.js';
import {
  createSeedLifecycle, JourneySeedError, type AdmittedReference, type ContinuedMission, type MissionCtx, type OpenedMission, type PublishedScene,
  type SeedLifecycle, type HistoryScenario, type MixedSuccessorScenario, type SubstitutionScenario, type NamespaceSwapScenario, type OpeningNamespaceSwapScenario,
} from './native-seeds.js';
import type {
  NativeCaseHost, NativeHistorySeed, NativeIntentSeed, NativeMixedSuccessorSeed, NativeOriginCounts, NativeSeedPort, NativeSql,
} from './native-history.js';
import { countRows, NATIVE_HISTORY_CASES, nativeRestartPortsOf, NativeRestartHold, NativeRowCountHold, runNativeHistoryCase } from './native-history.js';
import type { MutationCustodyPorts, NativeMutationHost, NativeMutationSeedPort } from './native-mutations.js';
import { NATIVE_MUTATION_CASES, NativeMutationCustodyHold, createMutationSeedPort, mutationCustodyPortsOf, runNativeMutationCase } from './native-mutations.js';
import type { NativeAdoptionHost, NativeAdoptionSeedPort } from './native-adoption.js';
import { NATIVE_ADOPTION_CASES, createAdoptionSeedPort, runNativeAdoptionCase } from './native-adoption.js';
import type { NativeCapacityHost, NativeCapacitySeedPort, WorstShapeFamilyReceipt } from './native-capacity.js';
import { NATIVE_CAPACITY_CASES, capacityRestartPortsOf, capacityMutationPortsOf, capacityPassagePortsOf, createCapacitySeedPort, runNativeCapacityCase, evaluateWorstShapeAggregate, WORST_SHAPE_FAMILY_IDS, WORST_SHAPE_AGGREGATE_ID } from './native-capacity.js';
import type { NativePlanHost } from './native-plans.js';
import { NATIVE_PLAN_CASES, runNativePlanStress } from './native-plans.js';
import type { AuthorizedTarget, NativeCheckpoint } from './native-target.js';
import { createJourneySteps } from './native-journey-steps.js';
import { assertAuthorized, CHECKPOINT_FORMAT, parseCheckpoint } from './native-target.js';

export type JourneyStepId =
  | 'w1-w2-q1-authoring' | 'two-campaigns-pinned' | 'private-stage-mission-o1' | 'seal-prepare-adopt'
  | 'campaign-b-isolation' | 'next-mission-o2' | 'restart' | 'historical-read-after-restart' | 'swapped-binding-proof';

export type JourneyStepDefinition = Readonly<{
  id: JourneyStepId;
  /** PROOF 2 item (1-4) the step belongs to. */
  proofItem: 1 | 2 | 3 | 4;
  title: string;
  /** Abstract action invoked via an injected port (restart orchestration lives in the runner). */
  action: 'run' | 'restart';
}>;

/** PROOF 2 order, pinned by the offline test. */
export const JOURNEY_STEPS: readonly JourneyStepDefinition[] = [
  { id: 'w1-w2-q1-authoring', proofItem: 1, action: 'run', title: 'Author W1 (2 Markdown members), publish W2 (one revised member) and rule release Q1 with verified readback' },
  { id: 'two-campaigns-pinned', proofItem: 1, action: 'run', title: 'Start campaigns A/B pinned to W1/Q1 and W2/Q1; same paths across shelves, old revision unaffected; zero public scene before admission' },
  { id: 'private-stage-mission-o1', proofItem: 2, action: 'run', title: 'A runs O1: shelves/find/ranged read, scratch, candidate with evidence, revise, discard, compare incl. sibling refusal' },
  { id: 'seal-prepare-adopt', proofItem: 2, action: 'run', title: 'Seal selected set, prepare passage, adopt and advance selector in one transaction; old view and committed passage re-read; draft not player-readable' },
  { id: 'campaign-b-isolation', proofItem: 2, action: 'run', title: 'B observes none of A candidates or committed Story changes' },
  { id: 'next-mission-o2', proofItem: 3, action: 'run', title: 'Continue A with O2 from exact post-view; revise admitted member and publish another passage; caps <=4 openings, <=4 releases, <=12 operations, <=652 write units' },
  { id: 'restart', proofItem: 4, action: 'restart', title: 'Retained deployment/process restart via injected restart port (runner owns kubectl orchestration)' },
  { id: 'historical-read-after-restart', proofItem: 4, action: 'run', title: 'Exact historical read after actual retained restart; no reseed' },
  { id: 'swapped-binding-proof', proofItem: 4, action: 'run', title: 'Swapped valid descriptors under the same owned target refuse before any transport call' },
];

export type JourneyStepStatus = 'PASS' | 'FAIL' | 'HOLD' | 'SKIPPED';
export type JourneyStepReceipt = Readonly<{
  stepId: JourneyStepId;
  status: JourneyStepStatus;
  reason: string;
  sourceSha: string;
  targetIds: Readonly<{ nonce: string; manifestDigest: string; authorizationId: string }>;
  commands: readonly string[];
  startedAtMs: number;
  endedAtMs: number;
  sqlCounts: Readonly<Record<string, number>>;
  originCounts: Readonly<Record<string, NativeOriginCounts>>;
  /** Actual negative-discriminator outcomes; empty until a real run observed them. */
  negativeResults: Readonly<Record<string, string | number | boolean>>;
  /** Actual resource observations (data only; never pre-filled). */
  resourceObservations: Readonly<Record<string, number | string>>;
}>;

export type JourneyStepContext = Readonly<{ host: NativeCaseHost; sourceSha: string }>;
export type JourneyStepResult = Readonly<{
  commands: readonly string[];
  sqlCounts: Readonly<Record<string, number>>;
  negativeResults: Readonly<Record<string, string | number | boolean>>;
  resourceObservations: Readonly<Record<string, number | string>>;
  /** Step passes only when every declared discriminator was actually observed true. */
  passed: boolean;
}>;
export type JourneyPorts = Readonly<{
  steps: Readonly<Partial<Record<JourneyStepId, (ctx: JourneyStepContext) => Promise<JourneyStepResult>>>>;
  /** Abstract restart; the runner implements the owned kubectl patch/rollout/forward. */
  restart: () => Promise<JourneyStepResult>;
  now: () => number;
}>;

export type JourneyReceipt = Readonly<{
  status: 'PASS' | 'NOT PASS';
  steps: readonly JourneyStepReceipt[];
}>;

/** Pure: journey passes only if every pinned step is present exactly once, in order, and PASS. */
export function evaluateJourney(steps: readonly JourneyStepReceipt[]): JourneyReceipt {
  const ordered = steps.length === JOURNEY_STEPS.length && JOURNEY_STEPS.every((d, i) => steps[i]?.stepId === d.id);
  const allPass = steps.every((s) => s.status === 'PASS');
  return { status: ordered && allPass ? 'PASS' : 'NOT PASS', steps };
}

async function runSteps(
  defs: readonly JourneyStepDefinition[], host: NativeCaseHost, sourceSha: string, ports: JourneyPorts,
): Promise<readonly JourneyStepReceipt[]> {
  assertAuthorized(host.target);
  const m = host.target.manifest;
  const targetIds = { nonce: m.nonce, manifestDigest: m.manifestDigest, authorizationId: m.authorizationId };
  const out: JourneyStepReceipt[] = [];
  let stop = false;
  for (const def of defs) {
    const startedAtMs = ports.now();
    const base = { stepId: def.id, sourceSha, targetIds, startedAtMs };
    const finish = async (status: JourneyStepStatus, reason: string, r?: JourneyStepResult): Promise<void> => {
      out.push({
        ...base, status, reason, commands: r?.commands ?? [], endedAtMs: ports.now(),
        sqlCounts: r?.sqlCounts ?? {}, originCounts: status === 'SKIPPED' ? {} : await host.originCounts(),
        negativeResults: r?.negativeResults ?? {}, resourceObservations: r?.resourceObservations ?? {},
      });
    };
    if (stop) { await finish('SKIPPED', 'prior-step-not-pass'); continue; }
    const exec = def.action === 'restart' ? () => ports.restart() : ports.steps[def.id];
    if (exec === undefined) { await finish('HOLD', 'no-executor'); stop = true; continue; }
    try {
      const r = def.action === 'restart' ? await ports.restart() : await (exec as (c: JourneyStepContext) => Promise<JourneyStepResult>)({ host, sourceSha });
      await finish(r.passed ? 'PASS' : 'FAIL', r.passed ? 'all-discriminators-observed' : 'discriminator-not-met', r);
    } catch (error) {
      if (error instanceof Error && error.name === 'JourneyStepHold') await finish('HOLD', `hold:${(error as Error & { code?: string }).code ?? 'unknown'}`);
      else await finish('FAIL', `executor-error:${error instanceof Error ? error.name : 'unknown'}`);
    }
    if (out[out.length - 1]?.status !== 'PASS') stop = true;
  }
  return out;
}

export async function runJourney(host: NativeCaseHost, sourceSha: string, ports: JourneyPorts): Promise<JourneyReceipt> {
  return evaluateJourney(await runSteps(JOURNEY_STEPS, host, sourceSha, ports));
}

export type JourneySegment = 'pre-restart' | 'post-restart';
const segmentDefs = (segment: JourneySegment): readonly JourneyStepDefinition[] => {
  const at = JOURNEY_STEPS.findIndex((d) => d.action === 'restart');
  return segment === 'pre-restart' ? JOURNEY_STEPS.slice(0, at) : JOURNEY_STEPS.slice(at + 1);
};
/**
 * One worker process runs one segment; the restart step between them is owned by the supervisor
 * (the worker exits first, so a process can never survive the retained restart).
 */
export async function runJourneySegment(
  host: NativeCaseHost, sourceSha: string, ports: JourneyPorts, segment: JourneySegment,
): Promise<readonly JourneyStepReceipt[]> {
  return runSteps(segmentDefs(segment), host, sourceSha, ports);
}

/** Pure: all pinned steps in order; any step not supplied is HOLD `not-run`, never PASS. */
export function assembleJourney(
  parts: readonly JourneyStepReceipt[],
  ctx: Readonly<{ sourceSha: string; targetIds: JourneyStepReceipt['targetIds']; nowMs: number }>,
): JourneyReceipt {
  const byId = new Map(parts.map((p) => [p.stepId, p]));
  const steps = JOURNEY_STEPS.map((d): JourneyStepReceipt => byId.get(d.id) ?? {
    stepId: d.id, status: 'HOLD', reason: 'not-run', sourceSha: ctx.sourceSha, targetIds: ctx.targetIds, commands: [],
    startedAtMs: ctx.nowMs, endedAtMs: ctx.nowMs, sqlCounts: {}, originCounts: {}, negativeResults: {}, resourceObservations: {},
  });
  return evaluateJourney(steps);
}

// ------------------------------------------------------------------ host (injected owned seams)


export type NativeJourneyHostDeps = Readonly<{
  target: AuthorizedTarget;
  /** Opens one owned SQL session from the authorized target; injected, called only after authorization. */
  openSql: (label: string, target: AuthorizedTarget) => Promise<NativeSql>;
  database: Database;
  actor: AccountId;
  executor: ExecutorContext;
  namespaces: Readonly<{ original: readonly NamespaceConfig[]; swapped: readonly NamespaceConfig[] }>;
  /** Real origin ledger (one per authorized worker host); preferred over `originCounts`. */
  /** Selection (fresh DB) id for the single budget: REQUIRED, identical across the supervisor's workers of one selection. */
  selectionId: string;
  originLedger?: OriginLedger;
  /** Injected counts (offline tests only). Required when no ledger is given. */
  originCounts?: () => Promise<Readonly<Record<string, NativeOriginCounts>>>;
}>;

export { JourneySeedError, seedUuid, insertFixtureBudget, caseFixtureMaxBytes, caseBudgetMaxWriteUnits, reserveOpeningFromData, reserveReferenceFromData } from './native-seeds.js';

function createHostLifecycle(deps: NativeJourneyHostDeps, compose: NativeCaseHost['compose']): SeedLifecycle {
  return createSeedLifecycle({
    nonce: deps.target.manifest.nonce,
    selectionId: deps.selectionId,
    ownerId: deps.actor,
    namespaces: deps.namespaces.original,
    compose: (scenarioId, actor) => compose({ scenarioId, barrier: null, variant: 'original', ...(actor === undefined ? {} : { actor }) }),
    openSql: (label) => deps.openSql(label, deps.target),
  });
}

/** Seed port: seedReference returns the RESERVATION only; seedOpening returns a reserved opening WITH an admitted world. */
export type NativeSeedMissionMembers = Readonly<{
  /** W1 -> one opening -> admitted mission at fence 0 (typed). */
  openMission: (caseId: string) => Promise<OpenedMission>;
  invoke: SeedLifecycle['invoke'];
  consult: SeedLifecycle['consult'];
  prepareScene: SeedLifecycle['prepareScene'];
  publishPrepared: (p: Awaited<ReturnType<SeedLifecycle['prepareScene']>>) => Promise<PublishedScene>;
  publish: SeedLifecycle['publish'];
  continueMission: (from: PublishedScene) => Promise<ContinuedMission>;
  /** R12-05 part a: typed scenario seeds for part c (decorator/namespace cases); no case logic here. */
  seedSubstitution: (caseId?: string) => Promise<SubstitutionScenario>;
  seedNamespaceSwap: (caseId?: string) => Promise<NamespaceSwapScenario>;
  seedOpeningNamespaceSwap: (caseId?: string) => Promise<OpeningNamespaceSwapScenario>;
  /** Richer typed history scenario (the NativeHistorySeed fields are a projection of it). */
  seedHistory: (caseId?: string) => Promise<NativeHistorySeed & Readonly<{ scenario: HistoryScenario }>>;
  seedMixedSuccessor: (caseId: string) => Promise<NativeMixedSuccessorSeed & Readonly<{ scenario: MixedSuccessorScenario }>>;
}>;
export type { MissionCtx };

/**
 * Worst-shape witness seeds (legitimate inputs, normal authority): the opening carries a client key with a quote and a backslash (legal opaque
 * text), the reference carries a canonical body containing NUL (escaped to \\u0000 in the retained canonical text). The owner stays the lifecycle
 * owner: the later prepare is composed by the capacity ports as the default actor (host.compose has no per-prepare actor in suppressedRun),
 * so an escaped OWNER would make the prepare unauthorized without a port change; that witness is not claimed.
 */
export const WITNESS_OPENING_CASE = 'a6-worst-shape-opening';
export const WITNESS_REFERENCE_CASE = 'a6-worst-shape-reference';
export const ESCAPED_CLIENT_KEY = 'wk"\\q';
export const OPENING_WITNESS_OPTIONS = { clientKey: ESCAPED_CLIENT_KEY } as const;
export const REFERENCE_WITNESS_OPTIONS = {
  entries: [{ path: 'WORLD.md', title: 'World', body: 'world\u0000text' }],
} as const;

function createSeedPort(deps: NativeJourneyHostDeps, compose: NativeCaseHost['compose'], lifecycle: SeedLifecycle = createHostLifecycle(deps, compose)): NativeSeedPort & NativeSeedMissionMembers {
  async function seedReference(caseId: string): Promise<NativeIntentSeed> {
    const r = await lifecycle.reserveReference(caseId, caseId === WITNESS_REFERENCE_CASE ? REFERENCE_WITNESS_OPTIONS : {});
    return { ownerId: r.ownerId, intentId: r.intentId, key: r.key };
  }
  async function seedOpening(caseId: string): Promise<NativeIntentSeed & Readonly<{ world: AdmittedReference }>> {
    await lifecycle.preflightOpening(caseId);
    const world = await lifecycle.admitReference(await lifecycle.reserveReference(caseId));
    const o = await lifecycle.reserveOpening(world, caseId === WITNESS_OPENING_CASE ? OPENING_WITNESS_OPTIONS : {});
    return { ownerId: o.ownerId, intentId: o.intentId, key: o.key, world };
  }
  return {
    openMission: async (caseId) => {
      await lifecycle.preflightOpening(caseId);
      return lifecycle.openMission(await lifecycle.reserveOpening(await lifecycle.admitReference(await lifecycle.reserveReference(caseId))));
    },
    invoke: lifecycle.invoke, consult: lifecycle.consult, prepareScene: lifecycle.prepareScene,
    publishPrepared: lifecycle.publishPrepared, publish: lifecycle.publish, continueMission: lifecycle.continueMission,
    seedHistory: async (caseId = 'a2-history') => {
      const h = await lifecycle.seedHistoryScenario(caseId);
      return {
        scope: h.a.scope, oldView: h.oldView, attachmentId: h.attachmentId, expectedFilteredPages: h.expectedFilteredPages,
        filterPrefix: h.filterPrefix, limit: h.limit, readHandle: h.readHandle, foreignHandle: h.foreignHandle,
        revokeReadAuthority: h.revokeReadAuthority, scenario: h,
      };
    },
    seedOpening, seedReference,
    seedMixedSuccessor: async (caseId) => {
      const m = await lifecycle.seedMixedSuccessorScenario(caseId);
      const key = (r: AdmittedReference): NativeIntentSeed => ({ ownerId: r.reserved.ownerId, intentId: r.intentId, key: r.key });
      return {
        predecessor: key(m.w1), successor: key(m.w2), newerHead: async () => { await m.newerHead(); },
        oldPinnedView: m.oldPinnedView, oldPinnedAttachmentId: m.oldPinnedAttachmentId, expectedOldPinnedPaths: m.expectedOldPinnedPaths,
        oldPinnedBind: m.oldPinnedBind, expectedOldPassage: m.expectedOldPassage, revisedSlots: m.revisedSlots, newSlots: m.newSlots, scenario: m,
      };
    },
    seedSubstitution: (caseId = 'a3-substitution') => lifecycle.seedSubstitutionScenario(caseId),
    seedNamespaceSwap: (caseId = 'a3-namespace-swap') => lifecycle.seedNamespaceSwapScenario(caseId),
    seedOpeningNamespaceSwap: (caseId = 'a3-opening-namespace-swap') => lifecycle.seedOpeningNamespaceSwapScenario(caseId),
  };
}

/** Authorization is checked before any injected factory is touched. */
export type NativeJourneyHost = NativeMutationHost & NativeAdoptionHost & NativeCapacityHost & Readonly<{ seedLifecycle: SeedLifecycle }>;
export function createNativeJourneyHost(deps: NativeJourneyHostDeps): NativeJourneyHost {
  assertAuthorized(deps.target);
  if (typeof deps.selectionId !== 'string' || deps.selectionId.length === 0) throw new JourneySeedError('selection-id-required');
  const ledger = deps.originLedger;
  if (ledger === undefined && deps.originCounts === undefined) throw new JourneySeedError('origin-ledger-required');
  const compose: NativeCaseHost['compose'] = ({ barrier, variant, lockOpening, serviceAuthority, actor }) => {
    if (variant === 'swapped' && deps.namespaces.swapped.length < 2) throw new JourneySeedError('swapped-namespace-unavailable');
    const reg = ledger?.register();
    const composed = composeFixture({
      actor: actor ?? deps.actor, database: deps.database, executor: deps.executor,
      namespaces: variant === 'swapped' ? deps.namespaces.swapped : deps.namespaces.original,
      barrierController: barrier,
      ...(lockOpening ? { lockOpening } : {}),
      ...(serviceAuthority ? { serviceAuthority } : {}),
      ...(reg ? { observeOrigin: reg.observe } : {}),
    });
    if (ledger && reg) ledger.retain(reg.compositionId, composed);
    return composed;
  };
  const originCounts: NativeCaseHost['originCounts'] = ledger === undefined ? deps.originCounts! : async () => {
    const snap = ledger.snapshot();
    if (!snap.valid) throw new JourneySeedError(`origin-evidence-invalid:${snap.reasons.join(',')}`);
    return snap.scopes;
  };
  const lifecycle = createHostLifecycle(deps, compose);
  const mutationSeed: NativeMutationSeedPort = createMutationSeedPort(lifecycle);
  const adoptionSeed: NativeAdoptionSeedPort = createAdoptionSeedPort(lifecycle);
  const capacitySeed: NativeCapacitySeedPort = createCapacitySeedPort(lifecycle);
  return {
    adoptionSeed, capacitySeed,
    target: deps.target,
    openSession: async (label) => { assertAuthorized(deps.target); return deps.openSql(label, deps.target); },
    compose,
    originCounts,
    ...(ledger === undefined ? {} : { ledger }),
    seed: createSeedPort(deps, compose, lifecycle), mutationSeed, seedLifecycle: lifecycle,
  };
}

// ------------------------------------------------------------------ case/group selection (runner-facing)

export const NATIVE_GROUP_IDS = ['A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'journey', 'stress'] as const;
export type NativeGroupId = (typeof NATIVE_GROUP_IDS)[number];
export class NativeSelectionError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'NativeSelectionError'; this.code = code; }
}
type CaseTier = 'history' | 'mutation' | 'adoption' | 'capacity' | 'plan';
type CaseEntry = Readonly<{ id: string; proof: string; tier: CaseTier; def: unknown }>;
const CASE_TABLE: readonly CaseEntry[] = [
  ...NATIVE_HISTORY_CASES.map((def) => ({ id: def.id, proof: def.proof, tier: 'history' as const, def })),
  ...NATIVE_MUTATION_CASES.map((def) => ({ id: def.id, proof: def.proof, tier: 'mutation' as const, def })),
  ...NATIVE_ADOPTION_CASES.map((def) => ({ id: def.id, proof: def.proof, tier: 'adoption' as const, def })),
  ...NATIVE_CAPACITY_CASES.map((def) => ({ id: def.id, proof: def.proof, tier: 'capacity' as const, def })),
  ...NATIVE_PLAN_CASES.map((def) => ({ id: def.id, proof: def.proof, tier: 'plan' as const, def })),
];
const GROUP_PROOF: Readonly<Record<string, string>> = { A2: 'LIB-A2', A3: 'LIB-A3', A4: 'LIB-A4', A5: 'LIB-A5', A6: 'LIB-A6', A7: 'LIB-A7' };

export type NativeSelection = Readonly<{
  kind: 'case' | 'group';
  id: string;
  /** journey: supervised two-segment journey; stress: SQL-only plan tiers; cases: registry cases. */
  mode: 'cases' | 'journey' | 'stress';
  cases: readonly CaseEntry[];
  /**
   * stopped-holder: the supervisor runs two workers (first -> observed exit receipt -> fresh recovery worker)
   * over the same allocation. Absent for every other selection (single worker).
   */
  custody?: NativeCustodyKind;
}>;

/**
 * Typed custody kinds (R12-04). stopped-holder: first worker -> exit -> recovery. returned-holder: the first worker is
 * paused before origin so the owned forward can be stopped and the REAL SDK fails. attempt-cap: three workers (two
 * confirmed attempts, then the refused third). live-holder: a separate executor probes while the holder is paused.
 */
export type NativeCustodyKind = 'stopped-holder' | 'returned-holder' | 'attempt-cap' | 'live-holder';

/**
 * Cases whose recovery must follow a really stopped first executor. Membership selects the supervisor's
 * two-worker custody; later cards (R12-05/06/08) add their stopped-holder cases here, never a caller-supplied list.
 */
export const STOPPED_HOLDER_CASE_IDS: ReadonlySet<string> = new Set(['a4-recovery-stopped-holder', 'a3-opening-partial-restart', 'a3-reference-partial-restart', 'a6-worst-shape-opening', 'a6-worst-shape-reference', 'a6-worst-shape-mutation', 'a6-worst-shape-passage']);
export const RETURNED_HOLDER_CASE_IDS: ReadonlySet<string> = new Set(['a4-recovery-returned-holder']);
export const ATTEMPT_CAP_CASE_IDS: ReadonlySet<string> = new Set(['a4-recovery-attempt-cap']);
export const LIVE_HOLDER_CASE_IDS: ReadonlySet<string> = new Set(['a4-recovery-holder-alive']);

/** Only registry case ids map to a custody kind; wiring cases to the custody ports is a later card (HOLD until then). */
export function custodyKindOf(caseId: string): NativeCustodyKind | undefined {
  if (STOPPED_HOLDER_CASE_IDS.has(caseId)) return 'stopped-holder';
  if (RETURNED_HOLDER_CASE_IDS.has(caseId)) return 'returned-holder';
  if (ATTEMPT_CAP_CASE_IDS.has(caseId)) return 'attempt-cap';
  if (LIVE_HOLDER_CASE_IDS.has(caseId)) return 'live-holder';
  return undefined;
}

/**
 * Real custody ports of a case (R12-05: the two A3 partial-restart ids). Undefined => the worker HOLDs
 * custody-ports-unimplemented. A history-side custody refusal becomes the worker's NativeCustodyHold (HOLD, no effect).
 */
export function custodyPortsOf(caseId: string): NativeCustodyPorts | undefined {
  const p = nativeRestartPortsOf(caseId) ?? capacityRestartPortsOf(caseId);
  const mp = p === undefined ? (mutationCustodyPortsOf(caseId) ?? capacityMutationPortsOf(caseId) ?? (capacityPassagePortsOf(caseId) as unknown as MutationCustodyPorts | undefined)) : undefined;
  if (p === undefined && mp === undefined) return undefined;
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try { return await run(); } catch (e) {
      throw e instanceof NativeRestartHold || e instanceof NativeRowCountHold || e instanceof NativeMutationCustodyHold ? new NativeCustodyHold(e.code) : e;
    }
  };
  const outcomeOf = async (
    host: NativeJourneyHost, startedAtMs: number, receipt: Readonly<{ caseId: string; proof: string; status: 'PASS' | 'FAIL' | 'HOLD'; reason: string; observed: NativeCaseOutcome['observed'] }>,
    ledger?: NativeSelectionReceipt['ledger'],
  ): Promise<NativeSelectionReceipt> => {
    const m = host.target.manifest;
    let sqlCounts: Readonly<Record<string, number>> = {};
    const session = await host.openSession(`${caseId}-receipt`);
    try { sqlCounts = await countRows(session); } finally { await session.close(); }
    const originCounts = await host.originCounts();
    const outcome: NativeCaseOutcome = {
      ...receipt, sourceSha: m.sourceSha, targetIds: { nonce: m.nonce, manifestDigest: m.manifestDigest, authorizationId: m.authorizationId },
      commands: [], startedAtMs, endedAtMs: Date.now(), sqlCounts, originCounts, negativeResults: {}, resourceObservations: {},
    };
    return { selection: { kind: 'case', id: caseId }, status: receipt.status, cases: [outcome], ...(ledger !== undefined ? { ledger } : {}) };
  };
  if (mp !== undefined) {
    return {
      first: (host, gate) => guard(() => mp.first(host, gate)),
      ...(mp.second === undefined ? {} : { second: (host: NativeJourneyHost, cp: NativeCheckpoint) => guard(() => mp.second!(host, cp)) }),
      ...(mp.holder === undefined ? {} : {
        holder: (host: NativeJourneyHost, gate: NativeCustodyGate) => guard(async () => {
          assertAuthorized(host.target);
          const startedAtMs = Date.now();
          return outcomeOf(host, startedAtMs, await mp.holder!(host, gate));
        }),
      }),
      recover: (host, checkpoint) => guard(async () => {
        assertAuthorized(host.target);
        const startedAtMs = Date.now();
        const { receipt, ledger } = await mp.recover(host, checkpoint);
        return outcomeOf(host, startedAtMs, receipt, ledger);
      }),
    };
  }
  const rp = p!;
  return {
    first: (host) => guard(() => rp.first(host)),
    recover: (host, checkpoint) => guard(async () => {
      assertAuthorized(host.target);
      const startedAtMs = Date.now();
      const { receipt, ledger } = await rp.recover(host, checkpoint);
      return outcomeOf(host, startedAtMs, receipt, ledger);
    }),
  };
}

/** Custody kinds whose first worker pauses once (bounded IPC) after the confirmed permit and before origin. */
export const PAUSING_CUSTODY: ReadonlySet<NativeCustodyKind> = new Set<NativeCustodyKind>(['returned-holder', 'live-holder']);
export const PAUSE_POINT = 'permit-confirmed-before-origin' as const;

/** Exactly one of case/group; none, both or unknown are refused before any target work. */
export function resolveNativeSelection(input: Readonly<{ case?: string | undefined; group?: string | undefined }>): NativeSelection {
  const hasCase = input.case !== undefined;
  const hasGroup = input.group !== undefined;
  if (!hasCase && !hasGroup) throw new NativeSelectionError('selection-missing');
  if (hasCase && hasGroup) throw new NativeSelectionError('selection-multiple');
  if (hasGroup) {
    const g = input.group as string;
    if (g === 'journey') return { kind: 'group', id: g, mode: 'journey', cases: [] };
    if (g === 'stress') return { kind: 'group', id: g, mode: 'stress', cases: CASE_TABLE.filter((c) => c.tier === 'plan') };
    // Independent A2-A7 groups are never run as one allocation: each case needs its own fresh DB/manifest.
    if (Object.prototype.hasOwnProperty.call(GROUP_PROOF, g)) throw new NativeSelectionError('independent-case-target-required');
    throw new NativeSelectionError('selection-unknown');
  }
  const one = CASE_TABLE.find((c) => c.id === input.case);
  if (one === undefined) throw new NativeSelectionError('selection-unknown');
  // A plan tier cannot be built as an isolated noninitial tier (prefix dataset); only the stress group runs them.
  if (one.tier === 'plan') throw new NativeSelectionError('stress-group-required');
  const custody = custodyKindOf(one.id);
  return { kind: 'case', id: one.id, mode: 'cases', cases: [one], ...(custody !== undefined ? { custody } : {}) };
}

export type NativeCaseOutcome = Readonly<{
  caseId: string;
  proof: string;
  status: 'PASS' | 'FAIL' | 'HOLD';
  reason: string;
  observed: Readonly<Record<string, number | string | boolean>>;
  sourceSha: string;
  targetIds: Readonly<{ nonce: string; manifestDigest: string; authorizationId: string }>;
  commands: readonly string[];
  startedAtMs: number;
  endedAtMs: number;
  sqlCounts: Readonly<Record<string, number>>;
  originCounts: Readonly<Record<string, NativeOriginCounts>>;
  negativeResults: Readonly<Record<string, number | string | boolean>>;
  resourceObservations: Readonly<Record<string, number | string>>;
}>;
export type NativeSelectionReceipt = Readonly<{
  selection: Readonly<{ kind: 'case' | 'group'; id: string }>;
  status: 'PASS' | 'FAIL' | 'HOLD';
  cases: readonly NativeCaseOutcome[];
  /** Set only by a custody HOLD that happened before any case effect. */
  reason?: string;
  /**
   * Per-worker ledger deltas observed by a recovery/probe worker (origin sends and new permits during ITS run only).
   * The supervisor reads these; zero extra sends is measured here, never assumed.
   */
  ledger?: Readonly<{ originDelta: number; permitDelta: number }>;
}>;

const isUnimplemented = (e: unknown): string | undefined => {
  const code = e instanceof JourneySeedError ? e.code : undefined;
  return code !== undefined && code.includes('-unimplemented') ? code : undefined;
};

/** Wrap every function member so an unimplemented seam is recorded (never swallowed) and rethrown. */
function guardFns<T extends object>(obj: T, onHold: (reason: string) => void): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = typeof v !== 'function' ? v : (...args: unknown[]) => {
      const note = (e: unknown): never => { const r = isUnimplemented(e); if (r !== undefined) onHold(r); throw e; };
      try {
        const r = (v as (...a: unknown[]) => unknown)(...args);
        return r instanceof Promise ? r.catch(note) : r;
      } catch (e) { return note(e); }
    };
  }
  return out as T;
}

/** Deep lazy guard (stage objects with nested members and throwing getters): an unimplemented seam is recorded and rethrown. */
function guardDeep<T extends object>(obj: T, onHold: (reason: string) => void): T {
  const note = (e: unknown): never => { const r = isUnimplemented(e); if (r !== undefined) onHold(r); throw e; };
  return new Proxy(obj, {
    get(target, key, receiver) {
      let v: unknown;
      try { v = Reflect.get(target, key, receiver); } catch (e) { return note(e); }
      if (typeof v === 'function') {
        return (...args: unknown[]) => {
          try {
            const r = (v as (...a: unknown[]) => unknown).apply(target, args);
            return r instanceof Promise ? r.catch(note) : r;
          } catch (e) { return note(e); }
        };
      }
      return typeof v === 'object' && v !== null && !Array.isArray(v) ? guardDeep(v, onHold) : v;
    },
  });
}

const aggregate = (xs: readonly { status: 'PASS' | 'FAIL' | 'HOLD' }[]): 'PASS' | 'FAIL' | 'HOLD' =>
  xs.some((x) => x.status === 'FAIL') ? 'FAIL' : xs.length === 0 || xs.some((x) => x.status === 'HOLD') ? 'HOLD' : 'PASS';

export type NativeSelectionDeps = Readonly<{
  sourceSha: string;
  now: () => number;
  /** Required for mode cases. */
  host?: NativeJourneyHost;
  /** Required for mode stress; built by the runner from its own verified inputs. */
  planHost?: NativePlanHost;
  /** Prior case receipts of THIS run (supplied by the supervisor); consumed only by the aggregate obligation case. */
  priorReceipts?: readonly NativeCaseOutcome[];
}>;

/**
 * Aggregate obligation (a6-worst-shape-row-measurement): judges the four family receipts of the same run. Never a custody case, never
 * repeats allocations. A receipt of another source SHA/target identity, or a duplicate family receipt, is an unusable input => HOLD.
 */
export function judgeWorstShapeAggregate(
  prior: readonly NativeCaseOutcome[] | undefined, sourceSha: string, targetIds: NativeCaseOutcome['targetIds'],
): Readonly<{ status: 'PASS' | 'FAIL' | 'HOLD'; reason: string }> {
  const all = prior ?? [];
  const usable: WorstShapeFamilyReceipt[] = [];
  for (const id of WORST_SHAPE_FAMILY_IDS) {
    const mine = all.filter((x) => x.caseId === id);
    if (mine.length > 1) return { status: 'HOLD', reason: `duplicate-family-receipt:${id}` };
    const one = mine[0];
    if (one === undefined) continue;
    if (one.sourceSha !== sourceSha || one.targetIds.nonce !== targetIds.nonce || one.targetIds.manifestDigest !== targetIds.manifestDigest
      || one.targetIds.authorizationId !== targetIds.authorizationId) return { status: 'HOLD', reason: `family-receipt-identity-mismatch:${id}` };
    usable.push({ caseId: one.caseId, status: one.status, observed: one.observed });
  }
  return evaluateWorstShapeAggregate(usable);
}

/**
 * Runs the selected registry cases/tiers in order and returns per-case receipts. An unimplemented seed
 * or origin probe makes the case HOLD with that reason even if the case body swallowed or ignored it.
 * A case with no registered discriminator observations is HOLD by the registry evaluators, never PASS.
 */
export async function runNativeSelection(selection: NativeSelection, deps: NativeSelectionDeps): Promise<NativeSelectionReceipt> {
  const sel = { kind: selection.kind, id: selection.id } as const;
  if (selection.mode === 'cases' && (selection.cases.length !== 1 || selection.kind !== 'case')) {
    throw new NativeSelectionError('independent-case-target-required');
  }
  if (selection.mode === 'journey') throw new NativeSelectionError('journey-runs-by-segment');
  if (selection.mode === 'stress') {
    const ph = deps.planHost;
    if (ph === undefined) throw new NativeSelectionError('plan-host-missing');
    assertAuthorized(ph.target);
    const m = ph.target.manifest;
    const targetIds = { nonce: m.nonce, manifestDigest: m.manifestDigest, authorizationId: m.authorizationId };
    const startedAtMs = deps.now();
    const run = await runNativePlanStress(ph, selection.cases.map((c) => c.def) as never);
    const endedAtMs = deps.now();
    const cases = run.receipts.map((r): NativeCaseOutcome => ({
      caseId: r.caseId, proof: r.proof, status: r.status, reason: r.reason, observed: r.observed, sourceSha: deps.sourceSha, targetIds,
      commands: [], startedAtMs, endedAtMs, sqlCounts: {}, originCounts: {}, negativeResults: {},
      resourceObservations: r.evidence?.sizes ? { ...r.evidence.sizes } : {},
    }));
    // tiers the run never reported are HOLD, never absent
    for (const c of selection.cases) {
      if (!cases.some((o) => o.caseId === c.id)) {
        cases.push({ caseId: c.id, proof: c.proof, status: 'HOLD', reason: 'not-run', observed: {}, sourceSha: deps.sourceSha, targetIds, commands: [], startedAtMs, endedAtMs, sqlCounts: {}, originCounts: {}, negativeResults: {}, resourceObservations: {} });
      }
    }
    return { selection: sel, status: aggregate(cases), cases };
  }
  const base = deps.host;
  if (base === undefined) throw new NativeSelectionError('host-missing');
  assertAuthorized(base.target);
  const m = base.target.manifest;
  const targetIds = { nonce: m.nonce, manifestDigest: m.manifestDigest, authorizationId: m.authorizationId };
  const outcomes: NativeCaseOutcome[] = [];
  for (const c of selection.cases) {
    const holds: string[] = [];
    const onHold = (r: string): void => { holds.push(r); };
    const host: NativeJourneyHost = {
      ...base,
      seed: guardFns(base.seed, onHold),
      mutationSeed: guardFns(base.mutationSeed, onHold),
      adoptionSeed: guardFns(base.adoptionSeed, onHold),
      capacitySeed: { seedCapacityStage: async (caseId: string) => guardDeep(await guardFns(base.capacitySeed, onHold).seedCapacityStage(caseId), onHold), seedPassageStage: async (caseId: string) => guardDeep(await guardFns(base.capacitySeed, onHold).seedPassageStage(caseId), onHold) },
      originCounts: guardFns({ originCounts: base.originCounts }, onHold).originCounts,
    };
    const startedAtMs = deps.now();
    let r: Readonly<{ status: 'PASS' | 'FAIL' | 'HOLD'; reason: string; observed: NativeCaseOutcome['observed'] }>;
    try {
      if (c.id === WORST_SHAPE_AGGREGATE_ID) {
        const j = judgeWorstShapeAggregate(deps.priorReceipts, deps.sourceSha, targetIds);
        r = { status: j.status, reason: j.status === 'PASS' ? 'ok' : j.reason, observed: {} };
      } else switch (c.tier) {
        case 'history': r = await runNativeHistoryCase(c.def as never, host); break;
        case 'mutation': r = await runNativeMutationCase(c.def as never, host); break;
        case 'adoption': r = await runNativeAdoptionCase(c.def as never, host); break;
        case 'capacity': r = await runNativeCapacityCase(c.def as never, host); break;
        default: throw new NativeSelectionError('plan-case-outside-stress');
      }
    } catch (e) {
      r = { status: 'FAIL', reason: `runner-error:${e instanceof Error ? e.name : 'unknown'}`, observed: {} };
    }
    const resourceObservations: Record<string, number | string> = {};
    let sqlCounts: Readonly<Record<string, number>> = {};
    let originCounts: Readonly<Record<string, NativeOriginCounts>> = {};
    try {
      const session = await host.openSession(`${c.id}-receipt`);
      try { sqlCounts = await countRows(session); } finally { await session.close(); }
    } catch (e) { resourceObservations.sqlCountsUnavailable = e instanceof NativeRowCountHold ? e.code.replace('row-count-unobserved:', '') : e instanceof Error ? e.name : 'unknown'; }
    // A required SQL count that is absent, non-finite or negative (countRows yields NaN for a missing row)
    // is an unavailable observation: HOLD naming the count, never silently treated as empty/zero.
    let countHold: string | undefined = resourceObservations.sqlCountsUnavailable !== undefined ? 'sql-counts-unavailable' : undefined;
    if (countHold === undefined) {
      const entries = sqlCounts !== null && typeof sqlCounts === 'object' ? Object.entries(sqlCounts) : [];
      const bad = entries.filter(([, n]) => typeof n !== 'number' || !Number.isInteger(n) || n < 0).map(([k]) => k);
      if (entries.length === 0) countHold = 'sql-counts-unavailable';
      else if (bad.length > 0) { countHold = `sql-count-unavailable:${bad.join(',')}`; resourceObservations.sqlCountsUnavailable = bad.join(','); }
    }
    try { originCounts = await host.originCounts(); } catch (e) { resourceObservations.originCountsUnavailable = e instanceof Error ? e.name : 'unknown'; }
    // the aggregate obligation is a pure judgement of prior receipts: it reads no SQL counts of its own
    if (c.id === WORST_SHAPE_AGGREGATE_ID) countHold = undefined;
    const held = holds[0] ?? (resourceObservations.originCountsUnavailable !== undefined ? 'origin-counts-unavailable' : undefined);
    // A discriminator mismatch (FAIL) outranks an unavailable count; otherwise unavailable counts are HOLD, never PASS.
    const final = held !== undefined ? { status: 'HOLD' as const, reason: `hold:${held}` }
      : countHold !== undefined && r.status !== 'FAIL' ? { status: 'HOLD' as const, reason: `hold:${countHold}` }
        : { status: r.status, reason: r.reason };
    outcomes.push({
      caseId: c.id, proof: c.proof, ...final, observed: r.observed, sourceSha: deps.sourceSha, targetIds, commands: [],
      startedAtMs, endedAtMs: deps.now(), sqlCounts, originCounts, negativeResults: {}, resourceObservations,
    });
  }
  return { selection: sel, status: aggregate(outcomes), cases: outcomes };
}

export type NativeWorkerMessage =
  | Readonly<{ type: 'selection-receipt'; receipt: NativeSelectionReceipt }>
  | Readonly<{ type: 'journey-segment'; segment: JourneySegment; steps: readonly JourneyStepReceipt[]; restartRequired: boolean }>
  | Readonly<{ type: 'checkpoint'; nonce: string; executorId: string; checkpoint: NativeCheckpoint }>;

/** Stopped-holder case ports (supplied by the case cards): first effect then stop, and exact recovery. */
export type NativeCheckpointDraft = Pick<NativeCheckpoint, 'key' | 'namespace' | 'sqlStateDigest' | 'originDelta'>
  & Partial<Pick<NativeCheckpoint, 'holderState' | 'attemptNumber'>>;
/** Bounded one-shot pause handed to a pausing custody worker; resolves only on the supervisor's exact release. */
export type NativeCustodyGate = Readonly<{ pause: (point: typeof PAUSE_POINT, draft?: NativeCheckpointDraft) => Promise<void> }>;
export type NativeWorkerGate = Readonly<{ pause: (point: typeof PAUSE_POINT, checkpoint?: NativeCheckpoint) => Promise<void> }>;
export type NativeCustodyPorts = Readonly<{
  /**
   * First worker: actual commit of reserve/permit, ACK suppressed or stop after first item settlement; returns what it
   * observed. returned-holder: calls `gate.pause` after the confirmed permit and before origin, then the REAL origin
   * fails and the port READS (never writes) the production-recorded returned state into `holderState`.
   */
  first: (host: NativeJourneyHost, gate?: NativeCustodyGate) => Promise<NativeCheckpointDraft>;
  /** attempt-cap: second worker recovers to a second confirmed permit that again becomes a stopped/returned holder. */
  second?: (host: NativeJourneyHost, checkpoint: NativeCheckpoint) => Promise<NativeCheckpointDraft>;
  /** live-holder: the paused first worker (pauses with a draft, then finishes normally after release). */
  holder?: (host: NativeJourneyHost, gate: NativeCustodyGate) => Promise<NativeSelectionReceipt>;
  /**
   * Fresh worker: re-reads the canonical capture and compares it with the checkpoint (throw NativeCustodyHold on any
   * difference, before any effect), then recovers the exact key. No reseed, no reset.
   */
  recover: (host: NativeJourneyHost, checkpoint: NativeCheckpoint) => Promise<NativeSelectionReceipt>;
}>;

/** A custody check that could not be satisfied: the worker reports HOLD (never FAIL, never an effect). */
export class NativeCustodyHold extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'NativeCustodyHold'; this.code = code; }
}

/** Pure comparison of the retained checkpoint with the freshly re-read canonical capture. */
export function assertCheckpointMatchesCapture(
  checkpoint: NativeCheckpoint, capture: Readonly<{ key: string; namespace: string; sqlStateDigest: string }>,
): void {
  if (capture.key !== checkpoint.key) throw new NativeCustodyHold('checkpoint-key-mismatch');
  if (capture.namespace !== checkpoint.namespace) throw new NativeCustodyHold('checkpoint-namespace-mismatch');
  if (capture.sqlStateDigest !== checkpoint.sqlStateDigest) throw new NativeCustodyHold('checkpoint-state-mismatch');
}

export type NativeWorkerInput = Readonly<{
  /** worker phase: run => journey pre-restart segment; resume => post-restart segment. */
  phase: 'run' | 'resume';
  selection: NativeSelection;
  sourceSha: string;
  now: () => number;
  send: (m: NativeWorkerMessage) => void;
  host?: NativeJourneyHost;
  planHost?: NativePlanHost;
  priorReceipts?: readonly NativeCaseOutcome[];
  /** Journey step executors; default: createJourneySteps(host.seedLifecycle) (steps 1-2 only; the rest are HOLD no-executor). */
  journeySteps?: JourneyPorts['steps'];
  /** Custody (stopped-holder) inputs: the supervisor's session nonce and this worker's executor id. */
  sessionNonce?: string;
  executorId?: string;
  /** Prior checkpoint, present only for the recovery (resume) worker; already validated by the supervisor. */
  checkpoint?: NativeCheckpoint;
  custodyPorts?: NativeCustodyPorts;
  /** Bounded one-shot pause (pausing custody kinds only); built by the runner over the nonce-bound IPC. */
  gate?: NativeWorkerGate;
}>;

const holdReceipt = (selection: NativeSelection, reason: string): NativeSelectionReceipt => ({
  selection: { kind: selection.kind, id: selection.id }, status: 'HOLD', cases: [], reason,
});

async function runCustodyWorker(input: NativeWorkerInput): Promise<void> {
  const { selection } = input;
  const host = input.host;
  if (host === undefined) throw new NativeSelectionError('host-missing');
  const kind = selection.custody;
  try {
    if (kind === undefined) throw new NativeCustodyHold('custody-kind-missing');
    if (input.sessionNonce === undefined || input.executorId === undefined) throw new NativeCustodyHold('custody-identity-missing');
    const ports = input.custodyPorts;
    if (ports === undefined) throw new NativeCustodyHold('custody-ports-unimplemented');
    const executorId = input.executorId;
    const toCheckpoint = (draft: NativeCheckpointDraft) => parseCheckpoint({
      format: CHECKPOINT_FORMAT, selection: { kind: selection.kind, id: selection.id }, phase: input.phase,
      key: draft.key, namespace: draft.namespace, sqlStateDigest: draft.sqlStateDigest, executorId, originDelta: draft.originDelta,
      ...(draft.holderState !== undefined ? { holderState: draft.holderState } : {}),
      ...(draft.attemptNumber !== undefined ? { attemptNumber: draft.attemptNumber } : {}),
    });
    const gate: NativeCustodyGate | undefined = input.gate === undefined ? undefined : {
      pause: (point, draft) => input.gate!.pause(point, draft === undefined ? undefined : toCheckpoint({ ...draft })),
    };
    if (input.phase === 'run') {
      if (input.checkpoint !== undefined) throw new NativeCustodyHold('checkpoint-unexpected');
      if (PAUSING_CUSTODY.has(kind) && gate === undefined) throw new NativeCustodyHold('custody-gate-missing');
      if (kind === 'live-holder') {
        if (ports.holder === undefined) throw new NativeCustodyHold('custody-ports-unimplemented');
        input.send({ type: 'selection-receipt', receipt: await ports.holder(host, gate!) });
        return;
      }
      const draft = await ports.first(host, kind === 'returned-holder' ? gate : undefined);
      input.send({ type: 'checkpoint', nonce: input.sessionNonce, executorId, checkpoint: toCheckpoint(draft) });
      return;
    }
    const prior = input.checkpoint;
    if (prior === undefined) throw new NativeCustodyHold('checkpoint-missing');
    const checkpoint = parseCheckpoint(prior);
    if (checkpoint.selection.id !== selection.id || checkpoint.selection.kind !== selection.kind) throw new NativeCustodyHold('checkpoint-selection-mismatch');
    if (checkpoint.executorId === executorId) throw new NativeCustodyHold('recovery-executor-not-fresh');
    if (kind === 'attempt-cap' && checkpoint.phase === 'run') {
      if (ports.second === undefined) throw new NativeCustodyHold('custody-ports-unimplemented');
      input.send({ type: 'checkpoint', nonce: input.sessionNonce, executorId, checkpoint: toCheckpoint(await ports.second(host, checkpoint)) });
      return;
    }
    input.send({ type: 'selection-receipt', receipt: await ports.recover(host, checkpoint) });
  } catch (error) {
    if (error instanceof NativeCustodyHold) { input.send({ type: 'selection-receipt', receipt: holdReceipt(selection, error.code) }); return; }
    throw error;
  }
}

/** Compiled worker entry used by the runner (`--worker`): executes exactly the selected case/group. */
export async function runNativeWorker(input: NativeWorkerInput): Promise<void> {
  const { selection } = input;
  if (selection.custody !== undefined) { await runCustodyWorker(input); return; }
  if (selection.mode !== 'journey') {
    const deps: NativeSelectionDeps = { sourceSha: input.sourceSha, now: input.now, ...(input.priorReceipts ? { priorReceipts: input.priorReceipts } : {}), ...(input.host ? { host: input.host } : {}), ...(input.planHost ? { planHost: input.planHost } : {}) };
    input.send({ type: 'selection-receipt', receipt: await runNativeSelection(selection, deps) });
    return;
  }
  const host = input.host;
  if (host === undefined) throw new NativeSelectionError('host-missing');
  const segment: JourneySegment = input.phase === 'run' ? 'pre-restart' : 'post-restart';
  const ports: JourneyPorts = {
    // Only the steps with a real executor are wired (R12-10a: authoring, pinned campaigns); every other step stays HOLD no-executor.
    steps: input.journeySteps ?? (host.seedLifecycle === undefined ? {} : createJourneySteps(host.seedLifecycle)),
    restart: () => { throw new NativeSelectionError('restart-is-supervisor-owned'); },
    now: input.now,
  };
  const steps = await runJourneySegment(host, input.sourceSha, ports, segment);
  const restartRequired = segment === 'pre-restart' && steps.length > 0 && steps.every((s) => s.status === 'PASS');
  input.send({ type: 'journey-segment', segment, steps, restartRequired });
}

export type { UUID };
