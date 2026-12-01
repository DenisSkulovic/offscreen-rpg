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
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database, Transaction } from '@offscreen/db';
import type { AccountId, UUID } from '@offscreen/library/contracts';
import type { ExecutorContext, NamespaceConfig } from '@offscreen/library/server';
import {
  createFixtureOwner, createFixturePublisherPermission, reserveOpeningIntent, reserveReferenceIntent,
} from './admission.js';
import { composeFixture, runFixtureInvocation } from './composition.js';
import type { OriginLedger } from './native-observations.js';
import { admitFixtureReference } from './lifecycle.js';
import { nativeWritePolicy } from './native-policy.js';
import type {
  NativeCaseHost, NativeIntentSeed, NativeOriginCounts, NativeSeedPort, NativeSql,
} from './native-history.js';
import { countRows, NATIVE_HISTORY_CASES, runNativeHistoryCase } from './native-history.js';
import type { NativeMutationHost, NativeMutationSeedPort } from './native-mutations.js';
import { NATIVE_MUTATION_CASES, runNativeMutationCase } from './native-mutations.js';
import type { NativeAdoptionHost, NativeAdoptionSeedPort } from './native-adoption.js';
import { NATIVE_ADOPTION_CASES, runNativeAdoptionCase } from './native-adoption.js';
import type { NativeCapacityHost, NativeCapacitySeedPort } from './native-capacity.js';
import { NATIVE_CAPACITY_CASES, runNativeCapacityCase } from './native-capacity.js';
import type { NativePlanHost } from './native-plans.js';
import { NATIVE_PLAN_CASES, runNativePlanStress } from './native-plans.js';
import type { AuthorizedTarget } from './native-target.js';
import { assertAuthorized } from './native-target.js';
import {
  commitmentNamespace,
  originalOpening,
  originalOperationReservation,
  originalReference,
} from '../../dist/server/identity-codec.js';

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
      await finish('FAIL', `executor-error:${error instanceof Error ? error.name : 'unknown'}`);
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

export class JourneySeedError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'JourneySeedError'; this.code = code; }
}
const unimplemented = (member: string) => (): never => { throw new JourneySeedError(`seed-unimplemented:${member}`); };

export type NativeJourneyHostDeps = Readonly<{
  target: AuthorizedTarget;
  /** Opens one owned SQL session from the authorized target; injected, called only after authorization. */
  openSql: (label: string, target: AuthorizedTarget) => Promise<NativeSql>;
  database: Database;
  actor: AccountId;
  executor: ExecutorContext;
  namespaces: Readonly<{ original: readonly NamespaceConfig[]; swapped: readonly NamespaceConfig[] }>;
  /** Real origin ledger (one per authorized worker host); preferred over `originCounts`. */
  originLedger?: OriginLedger;
  /** Injected counts (offline tests only). Required when no ledger is given. */
  originCounts?: () => Promise<Readonly<Record<string, NativeOriginCounts>>>;
}>;

/** Deterministic UUID (fixed seed): sha256(nonce|caseId|label) formatted as a v4-shaped id. */
export function seedUuid(nonce: string, caseId: string, label: string): UUID {
  const h = createHash('sha256').update(`${nonce}|${caseId}|${label}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` as UUID;
}

/** Contract caps of the fixture budget (CAPACITY_CONTRACT in native-capacity.ts); zero counters. */
export async function insertFixtureBudget(tx: Transaction, budgetId: UUID): Promise<void> {
  await tx.execute(sql`
    INSERT INTO library_fixture_budget (id, max_opening_intents, max_operation_keys, max_reference_intents,
      max_write_units, max_logical_bytes, opening_count, operation_count, reference_count,
      write_units_charged, logical_bytes_charged)
    VALUES (${budgetId}, 4, 12, 4, 1024, 268435456, 0, 0, 0, 0, 0)
    ON CONFLICT (id) DO NOTHING
  ` as never);
}

const META = (role: string, title: string) => ({ role, authority: 'source', visibility: 'storyteller-private', title, provenance: [] }) as never;

function createSeedPort(deps: NativeJourneyHostDeps, compose: NativeCaseHost['compose']): NativeSeedPort {
  const nonce = deps.target.manifest.nonce;
  let scopesUsed = 0;
  /** Scopes come only from the owned manifest scopes; exhaustion refuses (no reuse, no invention). */
  const nextScope = (): Readonly<{ scopeId: UUID; namespaceDigest: string }> => {
    const cfg = deps.namespaces.original[scopesUsed];
    if (cfg === undefined) throw new JourneySeedError('scope-pool-exhausted');
    scopesUsed += 1;
    const digest = commitmentNamespace({ deploymentId: cfg.deploymentId, endpoint: cfg.endpoint, region: cfg.region, bucket: cfg.bucket }).digest;
    return { scopeId: cfg.scopeId, namespaceDigest: digest };
  };
  const ownerId = deps.actor;
  const seedTx = <T>(c: ReturnType<typeof compose>, run: (tx: Transaction) => Promise<T>): Promise<T> =>
    c.database.transaction(nativeWritePolicy('library.fixture-seed'), run);

  type World = Readonly<{ libraryId: UUID; releaseId: UUID; releaseEpoch: number; root: Readonly<{ libraryId: UUID; rootId: UUID; digest: string; format: string }>; permission: Awaited<ReturnType<typeof reserveReferenceFromData>>['intent'] }>;

  async function reserveWorld(caseId: string) {
    const id = (l: string) => seedUuid(nonce, caseId, `world:${l}`);
    const ns = nextScope();
    const permission = { permissionId: id('author-permission'), epoch: 1, ownerId, libraryId: id('library'), purpose: 'world' as const };
    const data = {
      intentId: id('intent'), authorId: ownerId, clientKey: `ref-${id('intent').slice(0, 8)}` as never, budgetId: id('budget'),
      libraryId: id('library'), namespace: ns as never, purpose: 'world' as const, parent: null, rootId: id('root'),
      releaseId: id('release'), label: 'W1', permission: permission as never,
      entries: [
        { slotId: id('slot1'), versionId: id('version1'), documentId: id('doc1'), path: 'world/README.md', metadata: META('world-reference', 'World'), body: 'world one', base: null },
        { slotId: id('slot2'), versionId: id('version2'), documentId: id('doc2'), path: 'world/places.md', metadata: META('world-reference', 'Places'), body: 'places one', base: null },
      ],
    } as const;
    const c = compose({ scenarioId: `${caseId}-seed`, barrier: null, variant: 'original' });
    const out = await seedTx(c, async (tx) => {
      await insertFixtureBudget(tx, data.budgetId);
      await createFixtureOwner(tx, ownerId);
      await createFixturePublisherPermission(tx, {
        permissionId: permission.permissionId, ownerId, permissionKind: 'author', purpose: 'world', collectionId: data.libraryId,
      });
      return reserveReferenceFromData(tx, data as never);
    });
    return { c, data, ...out };
  }

  async function seedReference(caseId: string): Promise<NativeIntentSeed> {
    const w = await reserveWorld(caseId);
    return { ownerId, intentId: w.data.intentId, key: { originalId: w.data.intentId, expectedRequestDigest: w.request.digest } };
  }

  /** Real chain: reserve -> prepareReference (actual D01 writes) -> admitFixtureReference -> read admitted root. */
  async function admitWorld(caseId: string, session: NativeSql) {
    const w = await reserveWorld(caseId);
    const scenario = `${caseId}-world`;
    const prepared = await runFixtureInvocation(scenario, () => w.c.service.reference.prepareReference(w.data.intentId));
    await seedTx(w.c, (tx) => admitFixtureReference(tx, w.c.service, { ownerId, intentId: w.data.intentId, prepared: prepared as never }));
    const r = await session.query(
      `SELECT r.epoch AS epoch, ro.id AS root_id, ro.digest AS digest, ro.format AS format
         FROM library_release r JOIN library_root ro ON ro.library_id = r.library_id AND ro.ordinal = r.ordinal WHERE r.id = $1`,
      [w.data.releaseId],
    );
    const row = r.rows[0];
    if (r.rows.length !== 1 || row === undefined) throw new JourneySeedError('admitted-release-not-found');
    return { w, root: { libraryId: w.data.libraryId, rootId: String(row.root_id) as UUID, digest: String(row.digest), format: String(row.format) }, releaseEpoch: Number(row.epoch) };
  }

  async function seedOpening(caseId: string): Promise<NativeIntentSeed> {
    const session = await deps.openSql(`${caseId}-seed`, deps.target);
    try {
      const { w, root, releaseEpoch } = await admitWorld(caseId, session);
      const id = (l: string) => seedUuid(nonce, caseId, `story:${l}`);
      const ns = nextScope();
      const attachmentId = id('attachment');
      const storyLibraryId = id('library');
      const attachPermission = { permissionId: id('attach-permission'), epoch: 1 };
      const issuer = { ...attachPermission, ownerId, libraryId: w.data.libraryId, purpose: 'world' as const, releaseId: w.data.releaseId };
      const grantId = id('grant');
      const data = {
        intentId: id('intent'), ownerId, clientKey: `open-${id('intent').slice(0, 8)}` as never, budgetId: id('budget'),
        scope: { ownerId, campaignId: id('campaign'), operationId: id('operation'), missionId: id('mission') } as never,
        sceneId: id('scene'), libraryId: storyLibraryId, namespace: ns as never, genesisRootId: id('genesis-root'),
        attachmentSetId: id('attachment-set'), storyAttachmentId: id('story-attachment'),
        entries: [
          { slotId: id('slot1'), versionId: id('version1'), documentId: id('doc1'), path: 'STORY_PROMPT.md', metadata: META('premise', 'Prompt'), body: 'story prompt' },
          { slotId: id('slot2'), versionId: id('version2'), documentId: id('doc2'), path: 'STORYTELLER_PROFILE.md', metadata: META('creative-guidance', 'Profile'), body: 'story profile' },
        ],
        attachments: [{
          attachmentId, alias: 'world', purpose: 'world' as const, releaseId: w.data.releaseId, root, label: 'W1',
          releaseEpoch, grantId, issuer,
        }],
        grants: [[attachmentId, w.data.releaseId, releaseEpoch, grantId, 1]],
      } as const;
      const c = compose({ scenarioId: `${caseId}-open-seed`, barrier: null, variant: 'original' });
      const out = await seedTx(c, async (tx) => {
        await insertFixtureBudget(tx, data.budgetId);
        await createFixtureOwner(tx, ownerId);
        await createFixturePublisherPermission(tx, {
          permissionId: attachPermission.permissionId, ownerId, permissionKind: 'attach', purpose: 'world',
          collectionId: w.data.libraryId, releaseId: w.data.releaseId, reservedCollectionId: storyLibraryId,
        });
        return reserveOpeningFromData(tx, data as never);
      });
      return { ownerId, intentId: data.intentId, key: { originalId: data.intentId, expectedRequestDigest: out.request.digest } };
    } finally {
      await session.close();
    }
  }

  return {
    seedHistory: unimplemented('seedHistory'),
    seedOpening, seedReference,
    seedMixedSuccessor: unimplemented('seedMixedSuccessor'),
    substituteAuthorization: unimplemented('substituteAuthorization'),
  };
}

/** Authorization is checked before any injected factory is touched. */
export type NativeJourneyHost = NativeMutationHost & NativeAdoptionHost & NativeCapacityHost;
export function createNativeJourneyHost(deps: NativeJourneyHostDeps): NativeJourneyHost {
  assertAuthorized(deps.target);
  const ledger = deps.originLedger;
  if (ledger === undefined && deps.originCounts === undefined) throw new JourneySeedError('origin-ledger-required');
  const compose: NativeCaseHost['compose'] = ({ barrier, variant }) => {
    if (variant === 'swapped' && deps.namespaces.swapped.length < 2) throw new JourneySeedError('swapped-namespace-unavailable');
    const reg = ledger?.register();
    const composed = composeFixture({
      actor: deps.actor, database: deps.database, executor: deps.executor,
      namespaces: variant === 'swapped' ? deps.namespaces.swapped : deps.namespaces.original,
      barrierController: barrier,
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
  const mutationSeed: NativeMutationSeedPort = { seedMutationStage: unimplemented('seedMutationStage') };
  const adoptionSeed: NativeAdoptionSeedPort = { seedAdoptionStage: unimplemented('seedAdoptionStage') };
  const capacitySeed: NativeCapacitySeedPort = { seedCapacityStage: unimplemented('seedCapacityStage') };
  return {
    adoptionSeed, capacitySeed,
    target: deps.target,
    openSession: async (label) => { assertAuthorized(deps.target); return deps.openSql(label, deps.target); },
    compose,
    originCounts,
    seed: createSeedPort(deps, compose), mutationSeed,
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
}>;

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
  return { kind: 'case', id: one.id, mode: 'cases', cases: [one] };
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

const aggregate = (xs: readonly { status: 'PASS' | 'FAIL' | 'HOLD' }[]): 'PASS' | 'FAIL' | 'HOLD' =>
  xs.some((x) => x.status === 'FAIL') ? 'FAIL' : xs.length === 0 || xs.some((x) => x.status === 'HOLD') ? 'HOLD' : 'PASS';

export type NativeSelectionDeps = Readonly<{
  sourceSha: string;
  now: () => number;
  /** Required for mode cases. */
  host?: NativeJourneyHost;
  /** Required for mode stress; built by the runner from its own verified inputs. */
  planHost?: NativePlanHost;
}>;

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
      capacitySeed: guardFns(base.capacitySeed, onHold),
      originCounts: guardFns({ originCounts: base.originCounts }, onHold).originCounts,
    };
    const startedAtMs = deps.now();
    let r: Readonly<{ status: 'PASS' | 'FAIL' | 'HOLD'; reason: string; observed: NativeCaseOutcome['observed'] }>;
    try {
      switch (c.tier) {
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
    } catch (e) { resourceObservations.sqlCountsUnavailable = e instanceof Error ? e.name : 'unknown'; }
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
  | Readonly<{ type: 'journey-segment'; segment: JourneySegment; steps: readonly JourneyStepReceipt[]; restartRequired: boolean }>;

export type NativeWorkerInput = Readonly<{
  /** worker phase: run => journey pre-restart segment; resume => post-restart segment. */
  phase: 'run' | 'resume';
  selection: NativeSelection;
  sourceSha: string;
  now: () => number;
  send: (m: NativeWorkerMessage) => void;
  host?: NativeJourneyHost;
  planHost?: NativePlanHost;
  /** Journey step executors; none are implemented yet, so every journey step is HOLD no-executor. */
  journeySteps?: JourneyPorts['steps'];
}>;

/** Compiled worker entry used by the runner (`--worker`): executes exactly the selected case/group. */
export async function runNativeWorker(input: NativeWorkerInput): Promise<void> {
  const { selection } = input;
  if (selection.mode !== 'journey') {
    const deps: NativeSelectionDeps = { sourceSha: input.sourceSha, now: input.now, ...(input.host ? { host: input.host } : {}), ...(input.planHost ? { planHost: input.planHost } : {}) };
    input.send({ type: 'selection-receipt', receipt: await runNativeSelection(selection, deps) });
    return;
  }
  const host = input.host;
  if (host === undefined) throw new NativeSelectionError('host-missing');
  const segment: JourneySegment = input.phase === 'run' ? 'pre-restart' : 'post-restart';
  const ports: JourneyPorts = {
    steps: input.journeySteps ?? {},
    restart: () => { throw new NativeSelectionError('restart-is-supervisor-owned'); },
    now: input.now,
  };
  const steps = await runJourneySegment(host, input.sourceSha, ports, segment);
  const restartRequired = segment === 'pre-restart' && steps.length > 0 && steps.every((s) => s.status === 'PASS');
  input.send({ type: 'journey-segment', segment, steps, restartRequired });
}

// ------------------------------------------------------------------ real reservation builders

type OpeningData = Parameters<typeof originalOpening>[0];
type ReferenceData = Parameters<typeof originalReference>[0];

/** Canonical commitments + fixture reservation in lock order (allocation gate/owner inside helpers). */
export async function reserveOpeningFromData(tx: Transaction, data: OpeningData & Readonly<{ grants: OpeningGrants }>) {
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
type OpeningGrants = Parameters<typeof originalOperationReservation>[0]['base'] extends infer B
  ? B extends { kind: 'opening'; grants: infer G } ? G : never : never;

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
export type { UUID };
