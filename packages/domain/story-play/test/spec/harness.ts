// Integration and durable harness for the Story Play specification tests
// (work/open/story-play-renewal/VERIFICATION.md#harness-testspecharnessts).
// Its signatures are the contract the tests use; construction writes the bodies.
// Until then every helper fails its test with the same not-built reason.
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Client } from 'pg';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  readStarterRelease,
  type StarterPin,
  type StarterRelease,
} from '@offscreen/content-packages';
import {
  createDatabase,
  readDatabaseConfig,
  type Db,
  type Tx,
} from '@offscreen/db';
import { applyBatch, createCollection } from '@offscreen/document-collections';
import { setFeature } from '@offscreen/entitlements';
import {
  createImageGenerator,
  type ImageGenerator,
  type ImageGeneratorConfig,
} from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { removeMember, saveConfiguration } from '@offscreen/stories';
import {
  builtinManifestSchema,
  createProfile,
  prepareSkill,
  type PreparedSkill,
  publishBuiltinProfile,
} from '@offscreen/storyteller';
import {
  createAccount,
  setAccountEnabled,
  setLimit,
} from '@offscreen/usage/testing';
import {
  bindExecution,
  closeOperation,
  financeTransaction,
  openOperation,
  readOperation,
  type FinanceLock,
} from '@offscreen/usage/composition';
import { provision as provisionDatabase } from '../fixtures/postgres.js';
import { REPO_ROOT } from '../fixtures/starter.js';
import { createDriver } from './attempt-driver.js';
import { seedLibrary, type SeededDocument } from './seed-library.js';
import type { AttemptDeps } from '../../src/attempt/index.js';
import type { StoryPlayConfig } from '../../src/commands/shared.js';
import {
  usageRouteOf,
  type WriterRoute,
} from '../../src/schemas/writer-routes.js';
import { deliverEvidence, holdClearance } from './usage-evidence.js';
import { loadInspection, loadStoryPlay } from './target.js';
import type {
  Actor,
  ExecutionPolicy,
  Inspection,
  Microusd,
  Mode,
  Option,
  Page,
  Proposal,
  StoryPlay,
  StorySummary,
  StorytellerTool,
} from './target.js';

type ScriptedImageScript = Extract<
  ImageGeneratorConfig,
  { kind: 'scripted' }
>['script'];

export interface Participant extends Actor {
  /** Grants or revokes Entitlements' `live_writing` for this user. */
  setLiveWriting(held: boolean): Promise<void>;
  /** Sets the remaining Usage allowance of the user's account. */
  setAllowance(amount: Microusd): Promise<void>;
  /** Completes `count` live operations of the user's account elsewhere, as earlier delivered steps. */
  completeLiveSteps(count: number): Promise<void>;
}

export interface ProfileRevision {
  readonly id: string;
  readonly revision: number;
  readonly instructions: string;
  readonly inventionPermission: string;
}

export interface ParticipantOptions {
  readonly allowance?: Microusd;
  readonly liveWriting?: boolean;
}

/** One scripted model step: the tool calls the model asks for, or a fault. */
export type ScriptedStep =
  | {
      readonly kind: 'tools';
      readonly calls: readonly {
        readonly name: StorytellerTool;
        readonly input: unknown;
      }[];
    }
  | { readonly kind: 'unknown_outcome' }
  | { readonly kind: 'failure' }
  | { readonly kind: 'lost_response' }
  | { readonly kind: 'conflicting_effect_ids' }
  /** The supplier's committed result differs from the one delivered (SP-66). */
  | { readonly kind: 'different_committed_result' }
  /** Advances the harness clock before this model step answers (deadlines, SP-46, SP-65). */
  | { readonly kind: 'advance_clock'; readonly ms: number };

export interface ScriptedStoryteller {
  readonly steps: readonly ScriptedStep[];
  /** Every model input the transport received, decoded, in order. */
  readonly requests: readonly ModelRequest[];
  /** How many times each request was sent on the wire, by request index. */
  readonly sends: readonly number[];
}

export interface ModelRequest {
  readonly system: string;
  readonly messages: readonly {
    readonly role: string;
    readonly content: string;
  }[];
  readonly tools: readonly string[];
}

export type Fault =
  | { readonly at: 'before_send'; readonly call: number }
  | { readonly at: 'after_send'; readonly call: number }
  | { readonly at: 'after_seal' }
  | { readonly at: 'before_publish_commit' }
  | { readonly at: 'cancel'; readonly afterCall: number }
  /** Models proves call N unsent (its send is not permitted), then the run stops before the next try (SP-58, SP-67). */
  | { readonly at: 'unsent'; readonly call: number }
  /** The tool call's effect is applied but its acknowledgement is lost (SP-57). */
  | { readonly at: 'tool_unknown'; readonly call: number }
  /** Recording the model call's exact input fails (SP-59). */
  | { readonly at: 'record_input_fails'; readonly call: number }
  /** `run` happens after the turn's refresh and before call N is authorized (dispatch revocation cutoff, SP-64, SP-207). */
  | {
      readonly at: 'before_authorize';
      readonly call: number;
      readonly run: () => Promise<void>;
    }
  /** `run` happens after call N was answered and before its settlement begins (late-work races, SP-204). */
  | {
      readonly at: 'after_answer';
      readonly call: number;
      readonly run: () => Promise<void>;
    };

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed'; readonly reason: string }
  | { readonly state: 'held' }
  | { readonly state: 'fenced' }
  | { readonly state: 'interrupted' };

/** One recovery pass's engine answers and limits. */
export interface RecoverOptions {
  readonly executionEnded?: boolean | 'unknown';
  /** The engine's answer per attempt; overrides `executionEnded`. A rejection is a failed lookup. */
  readonly lookup?: (
    attemptId: string,
  ) => Promise<'ended' | 'running' | 'unknown'>;
  /** Rows per pass (SP-199). */
  readonly rows?: number;
  readonly signal?: AbortSignal;
  /** Receives, in order, each attempt the pass looked up or started. */
  readonly examined?: string[];
}

/** What the durable harness needs of the in-process one: the product's config and attempt deps. */
export interface HarnessInternals {
  readonly config: StoryPlayConfig;
  attemptDeps(mode: Mode): AttemptDeps;
  bind(storyteller: ScriptedStoryteller): void;
}

export interface Harness {
  readonly internals: HarnessInternals;
  readonly play: StoryPlay;
  readonly db: Db;
  /** Attempt ids passed to `startAttempt`, in order. */
  readonly started: readonly string[];
  /** Illustration ids passed to `startIllustration`, in order. */
  readonly illustrationsStarted: readonly string[];
  /** Story ids passed to `notify`, in order. */
  readonly notices: readonly string[];
  /** Every live preview text the sink received, in order. */
  readonly previewed: readonly string[];
  /** Captured log lines of the whole run. */
  readonly logs: readonly string[];
  readonly clock: { now(): Date; advance(ms: number): void };
  readonly policy: ExecutionPolicy;
  participant(options?: ParticipantOptions): Promise<Participant>;
  /** Adds a member with the given capabilities through Stories. */
  addMember(
    storyId: string,
    owner: Actor,
    capabilities: readonly ('read' | 'play')[],
    /** A participant removed earlier, restored with these capabilities; otherwise a new one. */
    restored?: Participant,
  ): Promise<Participant>;
  removeMember(storyId: string, owner: Actor, member: Actor): Promise<void>;
  /**
   * A scripted Storyteller. An attempt that nothing binds a script to (one started by recovery)
   * runs on the most recently created one.
   */
  storyteller(steps: readonly ScriptedStep[]): ScriptedStoryteller;
  /** Runs one attempt to its end, or to the injected fault, as its execution would. */
  /**
   * Runs one attempt to its end, or to the injected fault, as its execution would. A fault's `call`
   * is 1-based; `before_send` call N leaves calls 1 to N-1 and their effects committed;
   * `after_seal` leaves the attempt sealed and unpublished, ending `interrupted`. Run again on
   * the same attempt after `interrupted`, it resumes that attempt. `execution` names another
   * execution reference than the attempt's own (SP-51).
   */
  runAttempt(
    attemptId: string,
    storyteller: ScriptedStoryteller,
    fault?: Fault,
    options?: { readonly execution?: string },
  ): Promise<AttemptEnd>;
  /** Runs one recovery pass. `executionEnded: true` is the engine affirming no execution runs. */
  recover(engine?: RecoverOptions): Promise<void>;
  /** A prompt story already at passage `passages`, made through the public commands. */
  startedStory(
    owner: Participant,
    passages?: number,
    mode?: Mode,
  ): Promise<{ readonly storyId: string }>;
  /** The actor's first page of stories; a refusal is a failure of the case. */
  storiesOf(actor: Actor): Promise<Page<StorySummary>>;
  /** Entitlements' state cannot be read by the runtime, as a failed dependency, until the returned restore runs. */
  failEntitlements(): Promise<() => Promise<void>>;
  /** Read-only SQL for statements about stored data. */
  rows<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<readonly T[]>;
  /** SQL that changes stored data, to put a record in a state the workflow would leave it in. */
  exec(sql: string, params?: readonly unknown[]): Promise<void>;
  /** The maximum the story view shows for the next step, or the mode's continuation maximum while a step is in flight. */
  maximumFor(actor: Actor, storyId: string): Promise<Microusd>;
  /** An exact prepared-experience pin from the harness release; `stale` names a superseded one. */
  preparedPin(options?: {
    readonly stale?: boolean;
    /** Invention locks of the experience (`invention.<domain>`); the customization may not change them (SP-13). */
    readonly locks?: readonly string[];
    /** The adjustments the experience exposes; the reviewed experience's own when absent (SP-13). */
    readonly adjustments?: readonly string[];
  }): string;
  /** Publishes a new revision of the story's profile instructions or route after admission (SP-52). */
  reviseProfile(storyId: string): Promise<void>;
  /** The development inspection surface with `developer` allowlisted, or null outside development. */
  inspection(developer: Actor): Inspection | null;
  /** The inspection audit records (`story_inspection_audit`), in order. */
  audits(): Promise<
    readonly {
      readonly developer: string;
      readonly storyId: string;
      readonly granted: boolean;
    }[]
  >;
  /** Usage's record of the attempt's operation: state, cap, the amount charged to the participant (zero for a failed operation, SP-45), releases and send permissions. */
  operationOf(attemptId: string): Promise<{
    readonly state: 'open' | 'delivered' | 'failed';
    readonly cap: Microusd;
    readonly charged: Microusd;
    readonly releases: number;
    readonly sendPermits: number;
  } | null>;
  /** Publishes a new `novelist` revision, which becomes the default. */
  reviseNovelist(): Promise<void>;
  /** The current `novelist` revision, or a selectable profile revision owned by `actor`. */
  novelist(): Promise<ProfileRevision>;
  profile(actor: Actor): Promise<ProfileRevision>;
  /** A Library the actor may name as a reference; `publish` adds a document to it later. */
  referenceLibrary(actor: Actor): Promise<{
    readonly libraryId: string;
    publish(path: string, text: string): Promise<void>;
  }>;
  /** Adds documents to a story's Library as a publication would, without running attempts. */
  seedLibrary(
    owner: Participant,
    storyId: string,
    documents: readonly SeededDocument[],
  ): Promise<void>;
  /** Publishes a new release of the experience behind `pin` (SP-14). */
  reviseExperience(pin: string): Promise<void>;
  /** Changes the policy cap for future admissions (SP-16, SP-22, SP-31). */
  setCap(kind: 'opening' | 'continuation', mode: Mode, cap: Microusd): void;
  /** Sets the platform spending limit for a mode; null restores it (SP-36). */
  setPlatformLimit(mode: Mode, remaining: Microusd | null): Promise<void>;
  /** Holds an authorized live operation of another story under USG-50 until released (SP-37). */
  holdLiveWriter(): Promise<{ release(): Promise<void> }>;
  /**
   * Closes every live operation a case left open, through Usage's `closeOperation`, so the next
   * case does not meet `writer_busy` (SP-37, USG-50). Each file calls it before every case.
   */
  endOpenLiveOperations(): Promise<void>;
  /** Delivers the supplier's late evidence for one model call (1-based) of a held attempt (SP-110, SP-115). */
  deliverEvidence(
    attemptId: string,
    call: number,
    outcome: 'settled' | 'released',
  ): Promise<void>;
  /** The document id behind a Library path, including a withheld spoiler-sensitive one. */
  documentId(storyId: string, path: string): Promise<string>;
  /**
   * Erases the story, then removes the cancellation request erasure recorded on its attempts: the
   * work that meets the erased story was not told (an attempt not running at erasure, SP-204).
   */
  eraseWithoutRequest(storyId: string): Promise<void>;
  /** Overwrites the stored content of a passage so that it fails its integrity check (SP-164). */
  corrupt(storyId: string, passage: number): Promise<void>;
  /** Activity diagnostics reported to the host (SP-182). */
  readonly diagnostics: readonly {
    readonly activity: string;
    readonly phase: 'start' | 'end';
    readonly attemptId: string;
  }[];
  /** Keeps Usage's clearance of the attempt pending until released (SP-80, SP-82). */
  holdClearance(attemptId: string): Promise<{ release(): Promise<void> }>;
  cleanup(): Promise<void>;
}

/** A scripted illustration generator that counts its submissions; `script` overrides the successful default. */
export function illustrationGenerator(
  script: Partial<ScriptedImageScript> = {},
): ImageGenerator & {
  readonly submits: number;
  readonly cancelled: readonly string[];
  readonly disposed: readonly string[];
} {
  const inner = createImageGenerator({
    kind: 'scripted',
    model: 'e2e/image',
    unitPriceMicrousd: ILLUSTRATION_UNIT_PRICE_MICROUSD,
    script: {
      submit: 'accept',
      delayMs: 1000,
      result: 'success',
      image: 'valid',
      costUsd: '0.04',
      ...script,
    },
  });
  let submits = 0;
  const cancelled: string[] = [];
  const disposed: string[] = [];
  return {
    supplier: inner.supplier,
    model: inner.model,
    prepare: (request) => inner.prepare(request),
    submit(job, options) {
      submits += 1;
      return inner.submit(job, options);
    },
    status: (id, options) => inner.status(id, options),
    result: (id, options) => inner.result(id, options),
    cancel(id, options) {
      cancelled.push(id);
      return inner.cancel(id, options);
    },
    dispose(id, options) {
      disposed.push(id);
      return inner.dispose(id, options);
    },
    acquire: (image, expected, options) =>
      inner.acquire(image, expected, options),
    cancelled,
    disposed,
    get submits() {
      return submits;
    },
  };
}

/** The scripted generator's price per megapixel; an illustration is one megapixel at most (MEX-29). */
export const ILLUSTRATION_UNIT_PRICE_MICROUSD = 40_000;

export interface ProvisionOptions {
  readonly modes?: readonly Mode[];
  readonly deployment?: 'development' | 'release';
  readonly policy?: Partial<ExecutionPolicy>;
  /** Makes `startAttempt` throw after the command commits. */
  readonly startFails?: boolean;
  /** The durable harness's real start: runs after the attempt id is recorded in `started`. */
  readonly startWith?: (attemptId: string) => Promise<void>;
  /** Configures a scripted illustration generator (unit price {@link ILLUSTRATION_UNIT_PRICE_MICROUSD}) for the scripted mode, or this one; the storage is a real in-memory one. */
  readonly illustrations?: boolean | { readonly generator: ImageGenerator };
  /** Makes `notify` throw. */
  readonly notifyFails?: boolean;
  /** Removes the built-in `novelist` profile's current revision. */
  readonly withoutNovelist?: boolean;
  /** Makes the inspection audit write fail. */
  readonly auditFails?: boolean;
  /** Fails the start's transaction at that point (SP-15, SP-30). */
  readonly failAt?: 'after_story_insert' | 'before_operation_open';
  /** Makes the live preview sink, or the diagnostics sink, throw (SP-181, SP-182). */
  readonly previewFails?: boolean;
  readonly diagnosticsFail?: boolean;
  /** Makes Entitlements reads fail. */
  readonly entitlementsFail?: boolean;
  /** Fields of the Worker's routes that differ from the API's admission routes (SP-203). */
  readonly workerRoute?: {
    readonly supplier?: string;
    readonly providerId?: string;
    readonly modelId?: string;
  };
}

/** The real workflows on the Temporal test server (VERIFICATION.md, Durable). */
export interface DurableHarness extends Harness {
  /** Starts the attempt's real workflow. */
  execute(attemptId: string, storyteller: ScriptedStoryteller): Promise<void>;
  awaitEnd(attemptId: string): Promise<AttemptEnd>;
  /** Runs the real recovery workflow once. */
  runRecovery(): Promise<void>;
  killWorker(): Promise<void>;
  restartWorker(): Promise<void>;
  /** Makes execution lookups fail (SP-111). */
  failLookups(fail: boolean): void;
  /** Makes the recovery pass stall past its run timeout (SP-114). */
  stallRecovery(stall: boolean): void;
  readonly recoveryRunTimeoutMs: number;
  /** Starts the illustration's real workflow; the same call twice is a duplicate start. */
  startIllustration(illustrationId: string): Promise<void>;
  /** Waits until the illustration is no longer pending and returns its record. */
  awaitIllustration(illustrationId: string): Promise<{
    readonly state: string;
    readonly failure: string | null;
    readonly submission: string;
    readonly requestId: string | null;
    readonly objectKey: string | null;
    readonly width: number | null;
  }>;
}

const NOT_BUILT =
  'not built: the Story Play specification harness is written with the construction';

const MODES: readonly Mode[] = ['live', 'scripted'];
const PLATFORM_LIMIT = 1_000_000_000_000n;
const DEFAULT_ALLOWANCE = '50000000';

function stepPolicy(cap: Microusd) {
  return {
    cap,
    steps: 8,
    toolCalls: 40,
    tokens: 20_000,
    deadlineMs: 600_000,
  };
}

/** The default execution policy; each step policy is its own mutable object (`setCap`). */
function defaultPolicy(over: Partial<ExecutionPolicy> = {}): ExecutionPolicy {
  return {
    opening: over.opening ?? {
      live: stepPolicy('4000000'),
      scripted: stepPolicy('1000000'),
    },
    continuation: over.continuation ?? {
      live: stepPolicy('2000000'),
      scripted: stepPolicy('500000'),
    },
  };
}

interface HarnessRoutes {
  readonly live: WriterRoute;
  readonly scripted: WriterRoute;
}

/** The harness's writer routes: one per mode, each naming its billing supplier (SP-202). */
function harnessRoutes(policy: ExecutionPolicy): HarnessRoutes {
  const route = (
    mode: Mode,
    names: Pick<WriterRoute, 'supplier' | 'providerId' | 'modelId'>,
  ): WriterRoute => ({
    ...names,
    endpoint: 'https://harness.invalid/v1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '1000000',
      outputMicrousdPerMillionTokens: '1000000',
    },
    maxOutputTokensPerStep: 65_536,
    capMicrousd: {
      opening: policy.opening[mode].cap,
      continuation: policy.continuation[mode].cap,
    },
  });
  return {
    live: route('live', {
      supplier: 'openrouter',
      providerId: 'openai',
      modelId: 'openai/gpt-4o-mini',
    }),
    scripted: route('scripted', {
      supplier: 'scripted',
      providerId: 'e2e-provider',
      modelId: 'e2e/scripted',
    }),
  };
}

/** A route with the fields a drift case changes (SP-203). */
function workerRouteOf(
  route: WriterRoute,
  over: ProvisionOptions['workerRoute'],
): WriterRoute {
  return {
    ...route,
    supplier: over?.supplier ?? route.supplier,
    providerId: over?.providerId ?? route.providerId,
    modelId: over?.modelId ?? route.modelId,
  };
}

/** The Usage route of the harness's live writer route, for operations opened outside a story. */
const HARNESS_LIVE_ROUTE = usageRouteOf(
  harnessRoutes(defaultPolicy()).live,
).usageRoute;

interface Money {
  runtime: Db;
  owner: Db;
  sql<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<readonly T[]>;
}

async function run<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(db, body);
  if (result.status !== 'committed') {
    throw new Error(`harness Usage call: ${JSON.stringify(result)}`);
  }
  return result.value;
}

/** Sets a Usage limit (the platform's when `accountId` is null), whatever its version. */
async function setUsageLimit(
  money: Money,
  mode: Mode,
  window: 'lifetime' | 'day',
  accountId: string | null,
  amount: bigint,
): Promise<void> {
  const rows = await money.sql<{ version: number }>(
    accountId === null
      ? 'select version from usage_limit where mode = $1 and account_id is null and "window" = $2'
      : 'select version from usage_limit where mode = $1 and account_id = $3 and "window" = $2',
    accountId === null ? [mode, window] : [mode, window, accountId],
  );
  const result = await run(money.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode,
      accountId,
      window,
      amountMicrousd: amount,
      expectedVersion: rows[0]?.version ?? null,
      operatorId: 'harness',
      reason: 'harness',
    }),
  );
  if (result.status !== 'set') {
    throw new Error(`harness limit: ${JSON.stringify(result)}`);
  }
}

/** Sets a user's `live_writing` state through Entitlements' operator change. */
async function setLiveWritingState(
  money: Money,
  userId: string,
  held: boolean,
): Promise<void> {
  const [current] = await money.sql<{ version: number }>(
    `select version from entitlement_feature where user_id = $1 and feature = 'live_writing'`,
    [userId],
  );
  const result = await money.owner.transaction((tx) =>
    setFeature(tx, {
      changeId: randomUUID(),
      userId,
      feature: 'live_writing',
      held,
      expectedVersion: current?.version ?? null,
      operator: 'harness',
      reason: 'harness',
    }),
  );
  if (result.status !== 'updated') {
    throw new Error(`harness feature: ${JSON.stringify(result)}`);
  }
}

/** Closes every open live operation as failed, through Usage's `closeOperation` (USG-33, USG-50). */
async function endOpenLiveOperations(money: Money): Promise<void> {
  const open = await money.sql<{ id: string; execution: string | null }>(
    `select id, execution from usage_operation where mode = 'live' and closed_at is null`,
  );
  for (const { id: operationId, execution: bound } of open) {
    const execution = bound ?? operationId;
    await run(money.runtime, async (tx, fin) => {
      await bindExecution(tx, fin, { operationId, execution });
      return closeOperation(tx, fin, {
        operationId,
        execution,
        outcome: 'failed',
      });
    });
  }
}

async function newParticipant(
  money: Money,
  options: ParticipantOptions = {},
): Promise<Participant> {
  const userId = `user-${randomUUID()}`;
  const account = await run(money.runtime, (tx, fin) =>
    createAccount(tx, fin, userId),
  );
  if (account.status !== 'account') {
    throw new Error(`harness account: ${JSON.stringify(account)}`);
  }
  const { accountId } = account;
  await run(money.runtime, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: true }),
  );
  const setAllowance = async (amount: Microusd) => {
    for (const mode of MODES) {
      await setUsageLimit(money, mode, 'lifetime', accountId, BigInt(amount));
    }
  };
  await setAllowance(options.allowance ?? DEFAULT_ALLOWANCE);
  if (options.liveWriting !== undefined) {
    await setLiveWritingState(money, userId, options.liveWriting);
  }
  return {
    userId,
    setAllowance,
    setLiveWriting: (held) => setLiveWritingState(money, userId, held),
    async completeLiveSteps(count) {
      // A step opens only when no live operation is open (USG-50) and the allowance has room.
      await endOpenLiveOperations(money);
      // Opening a step needs room under the account's allowance; give it room, then restore.
      const [allowance] = await money.sql<{ amount_microusd: string }>(
        `select amount_microusd from usage_limit where mode = 'live' and account_id = $1 and "window" = 'lifetime'`,
        [accountId],
      );
      const before = BigInt(allowance?.amount_microusd ?? '0');
      await setUsageLimit(money, 'live', 'lifetime', accountId, PLATFORM_LIMIT);
      for (let i = 0; i < count; i += 1) {
        const opened = await run(money.runtime, (tx, fin) =>
          openOperation(tx, fin, {
            taskKey: `task/${randomUUID()}`,
            mode: 'live',
            accountId,
            allocations: [{ ...HARNESS_LIVE_ROUTE, maxMicrousd: 1000n }],
            maxAttempts: 1,
            deadline: new Date(Date.now() + 86_400_000).toISOString(),
            actorId: 'harness',
            purpose: 'step',
            storyId: null,
          }),
        );
        if (opened.status !== 'opened') {
          throw new Error(`harness live step: ${JSON.stringify(opened)}`);
        }
        const { operationId } = opened;
        await run(money.runtime, async (tx, fin) => {
          await bindExecution(tx, fin, { operationId, execution: 'harness' });
          return closeOperation(tx, fin, {
            operationId,
            execution: 'harness',
            outcome: 'delivered',
          });
        });
      }
      await setUsageLimit(money, 'live', 'lifetime', accountId, before);
    },
  };
}

/** A starter release whose experience can be revised and whose locks are set by `preparedPin`. */
function harnessRelease(base: StarterRelease, unpublishedNovelist: boolean) {
  const state = {
    revision: 0,
    locks: [] as readonly string[],
    adjustments: undefined as readonly string[] | undefined,
  };
  const [summary] = base.listExperiences();
  if (summary === undefined) {
    throw new Error('the starter release lists no experience');
  }
  const current = (): StarterPin =>
    state.revision === 0
      ? { key: summary.key, version: summary.version, digest: summary.digest }
      : {
          key: summary.key,
          version: summary.version + state.revision,
          digest: createHash('sha256')
            .update(`${summary.digest}:${String(state.revision)}`)
            .digest('hex'),
        };
  const release: StarterRelease = {
    ...base,
    resolveExperience(pin) {
      const now = current();
      if (
        pin.key !== now.key ||
        pin.version !== now.version ||
        pin.digest !== now.digest
      ) {
        return { status: 'stale' };
      }
      const found = base.resolveExperience({
        key: summary.key,
        version: summary.version,
        digest: summary.digest,
      });
      if (found.status !== 'ok') {
        return found;
      }
      const held = found.value;
      const value = {
        ...held,
        version: now.version,
        digest: now.digest,
        opening:
          state.revision === 0
            ? held.opening
            : {
                ...held.opening,
                passage: `${held.opening.passage} (revised ${String(state.revision)})`,
              },
        locks: state.locks,
        adjustments: state.adjustments ?? held.adjustments,
        // `withoutNovelist` names a digest nothing published.
        recommendedProfile: unpublishedNovelist
          ? { ...held.recommendedProfile, digest: '0'.repeat(64) }
          : held.recommendedProfile,
      };
      return { status: 'ok', value };
    },
  };
  return { release, state, current };
}

async function publishNovelist(db: Db, revised = false): Promise<void> {
  const content = join(REPO_ROOT, 'content/storyteller');
  const dir = join(content, 'profiles/novelist');
  const { readFile } = await import('node:fs/promises');
  const declared = builtinManifestSchema.parse(
    JSON.parse(await readFile(join(dir, 'profile.json'), 'utf8')),
  );
  const body =
    (await readFile(join(dir, declared.profileFile), 'utf8')) +
    (revised ? '\nA later revision of the default.\n' : '');
  const source = new LocalSkillSource({ basePath: join(content, 'skills') });
  const skills: PreparedSkill[] = [];
  for (const entry of declared.skills) {
    const prepared = await prepareSkill(source, entry.name);
    if (prepared.status !== 'prepared') {
      throw new Error(`skill ${entry.name}: ${prepared.status}`);
    }
    skills.push(prepared.skill);
  }
  const manifest = revised
    ? {
        ...declared,
        sourceSequence: declared.sourceSequence + 1,
        profileByteLength: Buffer.byteLength(body, 'utf8'),
        profileBodySha256: createHash('sha256').update(body).digest('hex'),
      }
    : declared;
  const result = await publishBuiltinProfile(
    db,
    { operator: 'harness', sourceRef: null },
    { manifest, body, skills },
  );
  if (result.status !== 'published') {
    throw new Error(`novelist: ${JSON.stringify(result)}`);
  }
}

const GUIDANCE = 'Harness narrative-initiative guidance.';

export async function provision(
  options: ProvisionOptions = {},
): Promise<Harness> {
  // Fails first, without a database, until the package provides `createStoryPlay`.
  const { createStoryPlay } = await loadStoryPlay();
  const fixture = await provisionDatabase();
  const admin = new Client({ connectionString: fixture.migratorUrl });
  const ownerDatabase = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: fixture.migratorUrl,
      DB_POOL_MAX: '2',
    }),
    () => undefined,
  );
  let adminConnected = false;
  const saved = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const cleanup = async () => {
    Object.assign(console, saved);
    await ownerDatabase.close().catch(() => undefined);
    if (adminConnected) {
      await admin.end().catch(() => undefined);
    }
    await fixture.cleanup();
  };
  try {
    await admin.connect();
    adminConnected = true;
    const sql = async <
      T extends Record<string, unknown> = Record<string, unknown>,
    >(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<readonly T[]> => (await admin.query<T>(text, [...params])).rows;
    const money: Money = {
      runtime: fixture.runtime,
      owner: ownerDatabase.db,
      sql,
    };

    const started: string[] = [];
    const illustrationsStarted: string[] = [];
    const notices: string[] = [];
    const logs: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      console[level] = (...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      };
    }
    let offset = 0;
    const clock = {
      now: () => new Date(Date.now() + offset),
      advance(ms: number) {
        offset += ms;
      },
    };
    const policy = defaultPolicy(options.policy);

    // The platform's Usage limits.
    for (const mode of MODES) {
      for (const window of ['lifetime', 'day'] as const) {
        await setUsageLimit(money, mode, window, null, PLATFORM_LIMIT);
      }
    }
    if (options.withoutNovelist !== true) {
      await publishNovelist(fixture.runtime);
    }
    const starter = harnessRelease(
      await readStarterRelease(join(REPO_ROOT, 'content/starter')),
      options.withoutNovelist === true,
    );

    // Faults are injected in the disposable database.
    if (options.failAt !== undefined) {
      await sql(
        `create function harness_injected_failure() returns trigger language plpgsql as
           $$ begin raise exception 'injected failure'; end $$`,
      );
      await sql(
        options.failAt === 'after_story_insert'
          ? 'create trigger harness_failure after insert on story for each row execute function harness_injected_failure()'
          : 'create trigger harness_failure before insert on usage_operation for each row execute function harness_injected_failure()',
      );
    }
    if (options.entitlementsFail === true) {
      await sql('revoke select on entitlement_feature from game_runtime');
    }

    const routes = harnessRoutes(policy);
    const config: Parameters<typeof createStoryPlay>[0] = {
      db: fixture.runtime,
      release: starter.release,
      policy,
      routes,
      modes: options.modes ?? MODES,
      deployment: options.deployment ?? 'development',
      startAttempt(attemptId) {
        started.push(attemptId);
        return options.startFails === true
          ? Promise.reject(new Error('injected startAttempt failure'))
          : (options.startWith?.(attemptId) ?? Promise.resolve());
      },
      notify(storyId) {
        notices.push(storyId);
        if (options.notifyFails === true) {
          throw new Error('injected notify failure');
        }
      },
      ...(options.illustrations !== undefined &&
        options.illustrations !== false && {
          illustrations: {
            generators: {
              scripted:
                options.illustrations === true
                  ? illustrationGenerator()
                  : options.illustrations.generator,
            },
            storage: new MemoryObjectStorage(),
            startIllustration({ illustrationId }: { illustrationId: string }) {
              illustrationsStarted.push(illustrationId);
              return Promise.resolve();
            },
          },
        }),
      clock: () => clock.now(),
    };
    const play = createStoryPlay(config);

    const revisionOf = async (profileId: string, revisionId: string) => {
      const [row] = await sql<{
        revision: number;
        body: string;
        creative_defaults: {
          narrativeInitiative?: { guidance?: string };
        } | null;
      }>(
        'select revision, body, creative_defaults from storyteller_profile_revision where profile_id = $1 and id = $2',
        [profileId, revisionId],
      );
      if (row === undefined) {
        throw new Error('the profile revision is missing');
      }
      return {
        id: profileId,
        revision: row.revision,
        instructions: row.body,
        inventionPermission:
          row.creative_defaults?.narrativeInitiative?.guidance ?? '',
      } satisfies ProfileRevision;
    };
    const customProfile = async (actor: Actor, body: string) => {
      const created = await createProfile(fixture.runtime, {
        actorId: actor.userId,
        requestKey: randomUUID(),
        content: {
          name: 'Harness profile',
          description: 'A harness profile',
          body,
          presentation: {},
          skillVersionIds: [],
          creativeDefaults: {
            narrativeInitiative: { policy: 'respond', guidance: GUIDANCE },
          },
        },
      });
      if (created.status !== 'applied') {
        throw new Error(`harness profile: ${JSON.stringify(created)}`);
      }
      if (created.revisionId === null) {
        throw new Error('harness profile: no revision');
      }
      return revisionOf(created.profileId, created.revisionId);
    };
    const adminOf = async (storyId: string): Promise<Actor> => {
      const [row] = await sql<{ user_id: string }>(
        'select user_id from story_member where story_id = $1 and can_admin limit 1',
        [storyId],
      );
      if (row === undefined) {
        throw new Error('the story has no administrator');
      }
      return { userId: row.user_id };
    };

    if (options.auditFails === true) {
      await sql(
        `create function harness_audit_fails() returns trigger language plpgsql as
           $$ begin raise exception 'injected audit failure'; end $$`,
      );
      await sql(
        `create trigger harness_audit before insert on story_inspection_audit
           for each row execute function harness_audit_fails()`,
      );
    }
    const inspectionEntry = await loadInspection().catch(() => undefined);
    const previews = inspectionEntry?.createPreviewHub();
    const previewCounts = new Map<string, number>();
    const previewed: string[] = [];
    const diagnostics: {
      activity: string;
      phase: 'start' | 'end';
      attemptId: string;
    }[] = [];
    const driver = createDriver({
      db: fixture.runtime,
      config: { ...config, release: starter.release },
      workerRoutes: {
        live: workerRouteOf(routes.live, options.workerRoute),
        scripted: workerRouteOf(routes.scripted, options.workerRoute),
      },
      play,
      started,
      clock,
      maximumCap: (mode) => policy.opening[mode].cap,
      maximumFor: async (actor, storyId) => {
        const view = await play.readStory(actor, storyId);
        if ('refused' in view) {
          throw new Error('the story view is refused');
        }
        // A story with a step in flight shows no control (SP-91); a repeated or
        // refused command then echoes the step's maximum for its mode (SP-32).
        return view.next?.maximum ?? policy.continuation[view.mode].cap;
      },
      startAttempt: (attemptId) => {
        started.push(attemptId);
        return Promise.resolve();
      },
      diagnostics(diagnostic) {
        if (options.diagnosticsFail === true) {
          throw new Error('injected diagnostics failure');
        }
        diagnostics.push(diagnostic);
      },
      preview(attemptId, text) {
        if (options.previewFails === true) {
          throw new Error('injected preview failure');
        }
        previewed.push(text);
        const number = (previewCounts.get(attemptId) ?? 0) + 1;
        previewCounts.set(attemptId, number);
        previews?.receive(attemptId, { from: number, to: number, text });
      },
      sql,
    });
    const harness: Harness = {
      internals: {
        config: { ...config, release: starter.release },
        attemptDeps: (mode) => driver.attemptDeps(mode),
        bind: (storyteller) => {
          driver.bind(storyteller);
        },
      },
      play,
      db: fixture.runtime,
      started,
      illustrationsStarted,
      notices,
      logs,
      previewed,
      clock,
      policy,
      participant: (participantOptions) =>
        newParticipant(money, participantOptions),
      async addMember(storyId, _owner, capabilities, restored) {
        const member = restored ?? (await newParticipant(money));
        await sql(
          'insert into story_member (id, story_id, user_id, can_admin, can_read, can_play) values ($1, $2, $3, false, $4, $5)',
          [
            randomUUID(),
            storyId,
            member.userId,
            capabilities.includes('read'),
            capabilities.includes('play'),
          ],
        );
        return member;
      },
      async storiesOf(actor) {
        const page = await play.listStories(actor);
        if ('refused' in page) {
          throw new Error(`harness storiesOf: ${page.refused}`);
        }
        return page;
      },
      async failEntitlements() {
        await sql('revoke select on entitlement_feature from game_runtime');
        return async () => {
          await sql('grant select on entitlement_feature to game_runtime');
        };
      },
      async removeMember(storyId, owner, member) {
        const result = await removeMember(
          fixture.runtime,
          { userId: owner.userId },
          {
            storyId,
            userId: member.userId,
          },
        );
        if (result.kind !== 'removed') {
          throw new Error(`harness removeMember: ${JSON.stringify(result)}`);
        }
      },
      async exec(text, params = []) {
        await sql(text, params);
      },
      async rows<T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        params: readonly unknown[] = [],
      ) {
        const reader = new Client({ connectionString: fixture.migratorUrl });
        await reader.connect();
        try {
          await reader.query('begin read only');
          const result = await reader.query<T>(text, [...params]);
          await reader.query('rollback');
          return result.rows;
        } finally {
          await reader.end();
        }
      },
      async maximumFor(actor, storyId) {
        const view = await play.readStory(actor, storyId);
        if ('refused' in view) {
          throw new Error('the story view is refused');
        }
        // A story with a step in flight shows no control (SP-91); a repeated or
        // refused command then echoes the step's maximum for its mode (SP-32).
        return view.next?.maximum ?? policy.continuation[view.mode].cap;
      },
      preparedPin(pinOptions) {
        starter.state.locks = pinOptions?.locks ?? [];
        starter.state.adjustments = pinOptions?.adjustments;
        const pin = starter.current();
        return JSON.stringify(
          pinOptions?.stale === true ? { ...pin, digest: '0'.repeat(64) } : pin,
        );
      },
      reviseExperience(_pin) {
        starter.state.revision += 1;
        return Promise.resolve();
      },
      async reviseProfile(storyId) {
        const owner = await adminOf(storyId);
        const [config] = await sql<{
          revision: number;
          direction: string;
          creative_settings: {
            overrides: unknown;
            invention: unknown;
            inventionPreset: string;
          };
        }>(
          `select c.revision, c.direction, c.creative_settings from story s
             join story_configuration c on c.story_id = s.id and c.revision = s.current_configuration_revision
            where s.id = $1`,
          [storyId],
        );
        const references = await sql<{
          collection_id: string;
          edition: number;
        }>(
          `select r.collection_id, r.edition from story s
             join story_configuration_reference r on r.story_id = s.id
              and r.configuration_revision = s.current_configuration_revision
            where s.id = $1`,
          [storyId],
        );
        if (config === undefined) {
          throw new Error('the story has no configuration');
        }
        const revised = await customProfile(owner, 'Revised instructions.');
        const [row] = await sql<{ id: string }>(
          'select id from storyteller_profile_revision where profile_id = $1 and revision = $2',
          [revised.id, revised.revision],
        );
        const result = await saveConfiguration(
          fixture.runtime,
          { userId: owner.userId },
          {
            storyId,
            expectedRevision: config.revision,
            key: randomUUID(),
            profilePin: { profileId: revised.id, revisionId: row?.id },
            direction: config.direction,
            references: references.map((r) => ({
              collectionId: r.collection_id,
              edition: r.edition,
            })),
            creativeSettings: {
              overrides: config.creative_settings.overrides,
              invention: config.creative_settings.invention,
              inventionPreset: config.creative_settings.inventionPreset,
            },
          },
        );
        if (result.kind !== 'saved') {
          throw new Error(`harness reviseProfile: ${JSON.stringify(result)}`);
        }
      },
      async operationOf(attemptId) {
        const [link] = await sql<{ operation_id: string }>(
          'select operation_id from story_attempt where id = $1',
          [attemptId],
        );
        const row =
          link === undefined
            ? undefined
            : await readOperation(fixture.runtime, {
                operationId: link.operation_id,
              });
        if (row === undefined) {
          return null;
        }
        const [counts] = await sql<{ releases: number; permits: number }>(
          `select count(*) filter (where state = 'released')::int as releases,
                  count(*) filter (where authorized_at is not null)::int as permits
             from usage_attempt where operation_id = $1`,
          [row.operationId],
        );
        return {
          state: row.closedAt === null ? 'open' : (row.outcome ?? 'open'),
          cap: String(row.capMicrousd),
          charged: row.outcome === 'failed' ? '0' : String(row.settledMicrousd),
          releases: counts?.releases ?? 0,
          sendPermits: counts?.permits ?? 0,
        };
      },
      async reviseNovelist() {
        await publishNovelist(fixture.runtime, true);
      },
      async novelist() {
        const [row] = await sql<{ profile_id: string; id: string }>(
          `select r.profile_id, r.id from storyteller_profile p
             join storyteller_profile_revision r on r.profile_id = p.id
            where p.builtin_key = 'novelist' order by r.revision desc limit 1`,
        );
        if (row === undefined) {
          throw new Error('the novelist is not published');
        }
        return revisionOf(row.profile_id, row.id);
      },
      profile: (actor) => customProfile(actor, 'Narrate with a dry wit.'),
      async referenceLibrary(actor) {
        const created = await createCollection(
          fixture.runtime,
          { userId: actor.userId },
          { operationId: randomUUID(), title: 'Reference' },
        );
        if (created.kind !== 'created') {
          throw new Error(`harness library: ${JSON.stringify(created)}`);
        }
        const { collectionId } = created;
        let edition = 0;
        return {
          libraryId: collectionId,
          async publish(path, text) {
            const result = await applyBatch(
              fixture.runtime,
              { userId: actor.userId },
              {
                collectionId,
                operationId: randomUUID(),
                baseEdition: edition,
                changes: [
                  {
                    kind: 'create' as const,
                    path,
                    title: path,
                    mediaType: 'text/markdown',
                    body: text,
                  },
                ],
              },
            );
            if (result.kind !== 'committed') {
              throw new Error(`harness publish: ${JSON.stringify(result)}`);
            }
            edition = result.edition;
          },
        };
      },
      seedLibrary: (owner, storyId, documents) =>
        seedLibrary(fixture.runtime, owner, storyId, documents),
      setCap(kind, mode, cap) {
        (policy[kind][mode] as { cap: Microusd }).cap = cap;
      },
      async setPlatformLimit(mode, remaining) {
        const amount = remaining === null ? PLATFORM_LIMIT : BigInt(remaining);
        for (const window of ['lifetime', 'day'] as const) {
          await setUsageLimit(money, mode, window, null, amount);
        }
      },
      endOpenLiveOperations: () => endOpenLiveOperations(money),
      async holdLiveWriter() {
        const holder = await newParticipant(money);
        const [account] = await sql<{ id: string }>(
          'select id from usage_account where user_id = $1',
          [holder.userId],
        );
        const accountId = account?.id ?? '';
        const opened = await run(money.runtime, (tx, fin) =>
          openOperation(tx, fin, {
            taskKey: `task/${randomUUID()}`,
            mode: 'live',
            accountId,
            allocations: [{ ...HARNESS_LIVE_ROUTE, maxMicrousd: 1000n }],
            maxAttempts: 1,
            deadline: new Date(Date.now() + 86_400_000).toISOString(),
            actorId: holder.userId,
            purpose: 'step',
            storyId: null,
          }),
        );
        if (opened.status !== 'opened') {
          throw new Error(`harness live writer: ${JSON.stringify(opened)}`);
        }
        const { operationId } = opened;
        await run(money.runtime, (tx, fin) =>
          bindExecution(tx, fin, { operationId, execution: 'harness-hold' }),
        );
        return {
          async release() {
            await run(money.runtime, (tx, fin) =>
              closeOperation(tx, fin, {
                operationId,
                execution: 'harness-hold',
                outcome: 'failed',
              }),
            );
          },
        };
      },
      async documentId(storyId, path) {
        const [row] = await sql<{ document_id: string }>(
          `select v.document_id from story s
             join collection_document_version v on v.collection_id = s.managed_collection_id
            where s.id = $1 and v.path = $2 limit 1`,
          [storyId, path],
        );
        if (row === undefined) {
          throw new Error(`no document at ${path}`);
        }
        return row.document_id;
      },
      async eraseWithoutRequest(storyId) {
        await play.eraseStory(storyId);
        await sql(
          `update story_attempt set cancel_requested_at = null
            where step_id in (select id from story_step where story_id = $1)`,
          [storyId],
        );
      },
      async corrupt(storyId, passage) {
        // The store's guard admits only erasure; the damage is done with the guard off.
        await sql(
          'alter table stored_text disable trigger stored_text_guard_update',
        );
        try {
          await sql(
            `update stored_text t set payload = decode(repeat('7a', t.byte_length), 'hex')
               from story_passage p
              where p.story_id = $1 and p.number = $2
                and t.scope_id = p.story_id and t.id = p.text_id`,
            [storyId, passage],
          );
        } finally {
          await sql(
            'alter table stored_text enable trigger stored_text_guard_update',
          );
        }
      },
      cleanup,
      storyteller: (steps) => driver.storyteller(steps),
      runAttempt: (attemptId, storyteller, fault, runOptions) =>
        driver.runAttempt(attemptId, storyteller, fault, runOptions),
      recover: (engine) => driver.recover(engine),
      startedStory: (owner, passages, mode) =>
        driver.startedStory(owner, passages, mode),
      inspection(developer) {
        if (options.deployment === 'release') {
          return null;
        }
        if (inspectionEntry === undefined || previews === undefined) {
          return notBuilt();
        }
        return inspectionEntry.createInspection({
          db: fixture.runtime,
          deployment: options.deployment ?? 'development',
          allowlist: [developer.userId],
          previews,
          changes: inspectionEntry.createChangeHub(),
        });
      },
      audits: async () =>
        (
          await sql<{
            developer_id: string;
            story_id: string;
            granted: boolean;
          }>(
            'select developer_id, story_id, granted from story_inspection_audit order by occurred_at, id',
          )
        ).map((row) => ({
          developer: row.developer_id,
          storyId: row.story_id,
          granted: row.granted,
        })),
      deliverEvidence: (attemptId, callNumber, outcome) =>
        deliverEvidence(money.owner, sql, attemptId, callNumber, outcome),
      holdClearance: (attemptId) => holdClearance(sql, attemptId),
      diagnostics,
    };
    return harness;
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function notBuilt(): never {
  throw new Error(NOT_BUILT);
}

/** A model step calling tools. */
export function tools(
  ...calls: { readonly name: StorytellerTool; readonly input: unknown }[]
): ScriptedStep {
  return { kind: 'tools', calls };
}

export function call(name: StorytellerTool, input: unknown) {
  return { name, input };
}

/** A model step that writes the passage file and submits. */
export function submitting(
  proposal: Partial<Proposal> & { readonly text?: string },
): ScriptedStep[] {
  const text = proposal.text ?? 'The lamp gutters.';
  const options: readonly Option[] = proposal.options ?? [
    { label: 'Wait' },
    { label: 'Go' },
  ];
  return [
    tools(call('write_file', { path: 'passage.md', content: text })),
    tools(
      call('submit', {
        passage: proposal.passage ?? { file: 'passage.md' },
        ...(proposal.title === undefined ? {} : { title: proposal.title }),
        options,
        publish: proposal.publish ?? [],
        remove: proposal.remove ?? [],
        atHand: proposal.atHand ?? [],
      }),
    ),
  ];
}

export const UNKNOWN_OUTCOME: ScriptedStep = { kind: 'unknown_outcome' };
export const MODEL_FAILURE: ScriptedStep = { kind: 'failure' };
export const LOST_RESPONSE: ScriptedStep = { kind: 'lost_response' };
export const DIFFERENT_COMMITTED_RESULT: ScriptedStep = {
  kind: 'different_committed_result',
};
export const CONFLICTING_EFFECT_IDS: ScriptedStep = {
  kind: 'conflicting_effect_ids',
};
