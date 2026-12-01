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
import type { Database, Transaction } from '@offscreen/db';
import type { AccountId, UUID } from '@offscreen/library/contracts';
import type { ExecutorContext, NamespaceConfig } from '@offscreen/library/server';
import { createFixtureOwner, reserveOpeningIntent, reserveReferenceIntent } from './admission.js';
import { composeFixture } from './composition.js';
import type { NativeCaseHost, NativeOriginCounts, NativeSeedPort, NativeSql } from './native-history.js';
import type { NativeMutationHost, NativeMutationSeedPort } from './native-mutations.js';
import type { AuthorizedTarget } from './native-target.js';
import { assertAuthorized } from './native-target.js';
import {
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

export async function runJourney(host: NativeCaseHost, sourceSha: string, ports: JourneyPorts): Promise<JourneyReceipt> {
  assertAuthorized(host.target);
  const m = host.target.manifest;
  const targetIds = { nonce: m.nonce, manifestDigest: m.manifestDigest, authorizationId: m.authorizationId };
  const out: JourneyStepReceipt[] = [];
  let stop = false;
  for (const def of JOURNEY_STEPS) {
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
  return evaluateJourney(out);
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
  /** Actual loopback handler counts per scope (runner-owned). */
  originCounts: () => Promise<Readonly<Record<string, NativeOriginCounts>>>;
}>;

/** Authorization is checked before any injected factory is touched. */
export function createNativeJourneyHost(deps: NativeJourneyHostDeps): NativeMutationHost {
  assertAuthorized(deps.target);
  const seed: NativeSeedPort = {
    seedHistory: unimplemented('seedHistory'), seedOpening: unimplemented('seedOpening'),
    seedReference: unimplemented('seedReference'), seedMixedSuccessor: unimplemented('seedMixedSuccessor'),
    substituteAuthorization: unimplemented('substituteAuthorization'),
  };
  const mutationSeed: NativeMutationSeedPort = { seedMutationStage: unimplemented('seedMutationStage') };
  return {
    target: deps.target,
    openSession: async (label) => { assertAuthorized(deps.target); return deps.openSql(label, deps.target); },
    compose: ({ barrier, variant }) => composeFixture({
      actor: deps.actor, database: deps.database, executor: deps.executor,
      namespaces: variant === 'swapped' ? deps.namespaces.swapped : deps.namespaces.original,
      barrierController: barrier,
    }),
    originCounts: deps.originCounts,
    seed, mutationSeed,
  };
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
