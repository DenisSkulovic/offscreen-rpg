// Integration and durable harness for the Story Play specification tests.
// Its signatures are the contract the tests use; construction writes the bodies.
// Until then every helper fails its test with the same not-built reason.
import { quietLogger } from './illustration-config.js';
import { createAccountClosures } from '@offscreen/authn';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  createSkillService,
  type PreparedSkill,
} from '@offscreen/agents/skills';
import type { Db, Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  createImageGenerator,
  type ImageGenerator,
  type ImageGeneratorConfig,
} from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createStoryServices } from '@offscreen/stories';
import {
  builtinManifestSchema,
  createStorytellerServices,
} from '@offscreen/storyteller';
import { createSeedingServices } from '@offscreen/usage/testing';
import {
  createUsageServices,
  type FinanceLock,
} from '@offscreen/usage/composition';
import { REPO_ROOT } from './repo-root.js';
import { createDriver, type LostProcess } from './attempt-driver.js';
import {
  seedLibrary,
  seedRevisions,
  type SeededDocument,
} from './seed-library.js';
import type { StoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import type { AttemptRecord } from '../../src/story/attempt-end.types.js';
import { type WriterRoute } from '../../src/schemas/writer-routes.schema.js';
import { holdClearance } from './usage-evidence.js';
import {
  asStoryPlay,
  loadStoryPlay,
  type Built,
  type AttemptEndReport,
  type Actor,
  type ExecutionPolicy,
  type Inspection,
  type Microusd,
  type Mode,
  type Option,
  type Page,
  type Proposal,
  type StoryPlay,
  type StorySummary,
  type StorytellerTool,
} from './target.js';

const usage = createUsageServices();
const seeding = createSeedingServices();

type ScriptedImageScript = Extract<
  ImageGeneratorConfig,
  { kind: 'scripted' }
>['script'];

export interface Participant extends Actor {
  /** Sets the remaining Usage allowance of the user's account. */
  setAllowance(amount: Microusd): Promise<void>;
  /** Retires the account's live allowance, leaving it none. */
  retireAllowance(): Promise<void>;
  /** The operator's freeze of this account's spending (USG-70). */
  freeze(frozen: boolean): Promise<void>;
}

export interface ProfileRevision {
  readonly id: string;
  readonly revision: number;
  readonly instructions: string;
}

export interface ParticipantOptions {
  readonly allowance?: Microusd;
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
  /** Usage refuses the settlement of the reply once, so the call is left open (MEX-73). */
  | { readonly kind: 'unknown_outcome' }
  | { readonly kind: 'failure' }
  | { readonly kind: 'conflicting_effect_ids' };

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
  /** Call N is recorded, and the run stops before it is reserved or sent. */
  | { readonly at: 'before_send'; readonly call: number }
  | { readonly at: 'after_send'; readonly call: number }
  | { readonly at: 'after_seal' }
  /** The seal commits and its acknowledgement is lost (SP-82). */
  | { readonly at: 'seal_unacknowledged' }
  | { readonly at: 'before_publish_commit' }
  | { readonly at: 'cancel'; readonly afterCall: number }
  /** Models proves call N unsent (its send is not permitted), then the run stops before the next try (SP-58). */
  | { readonly at: 'unsent'; readonly call: number }
  /** The tool call's effect is applied but its acknowledgement is lost (SP-57). */
  | { readonly at: 'tool_unknown'; readonly call: number }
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
  | { readonly state: 'published'; readonly setup: number }
  | { readonly state: 'failed'; readonly reason: string }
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
  workerServices(): StoryPlayWorkerServices;
  bind(storyteller: ScriptedStoryteller, losing?: LostProcess): void;
}

export interface Harness {
  readonly internals: HarnessInternals;
  readonly play: StoryPlay;
  /** The same services as an app receives them. */
  readonly services: Built;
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
  /** The person's account reads as closed from now on, until it is reopened. */
  closeAccount(actor: Actor): Promise<void>;
  reopenAccount(actor: Actor): Promise<void>;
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
  /** Read-only SQL for statements about stored data. */
  rows<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<readonly T[]>;
  /** SQL that changes stored data, to put a record in a state the workflow would leave it in. */
  exec(sql: string, params?: readonly unknown[]): Promise<void>;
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
  /** Usage's record of the attempt's operation: state, cap, the amount charged to the participant (SP-45), releases and send permissions. */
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
  referenceLibrary(
    actor: Actor,
    title?: string,
  ): Promise<{
    readonly libraryId: string;
    publish(path: string, text: string): Promise<void>;
  }>;
  /** Adds documents to a story's Library as a publication would, without running attempts. */
  seedLibrary(
    owner: Participant,
    storyId: string,
    documents: readonly SeededDocument[],
  ): Promise<void>;
  /** Revises one document of a story's Library once for each text, without running attempts. */
  seedRevisions(
    owner: Participant,
    storyId: string,
    path: string,
    texts: readonly string[],
  ): Promise<void>;
  /** Changes the policy cap for future admissions (SP-16, SP-22, SP-31). */
  setCap(
    kind: 'setup' | 'opening' | 'continuation',
    mode: Mode,
    cap: Microusd,
  ): void;
  /** The document id behind a Library path. */
  documentId(storyId: string, path: string): Promise<string>;
  /**
   * Erases the story, then removes the cancellation request erasure recorded on its attempts: the
   * work that meets the erased story was not told (an attempt not running at erasure, SP-204).
   */
  eraseWithoutRequest(storyId: string): Promise<void>;
  /** The attempt-end reports given to the host, in order (SP-224). */
  readonly attemptEnds: readonly AttemptEndReport[];
  /** The records of ended attempts given to the host, in order (SP-481). */
  readonly attemptRecords: readonly AttemptRecord[];
  /** Keeps Usage's clearance of the attempt pending until released (SP-80, SP-82). */
  holdClearance(attemptId: string): Promise<{ release(): Promise<void> }>;
  /** Resolves once `sessions` sessions (one, unless given) of this harness's database wait for a lock. */
  waitUntilBlocked(sessions?: number): Promise<void>;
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

/** The scripted generator's price per megapixel; an illustration is one megapixel at most (IMJ-86). */
export const ILLUSTRATION_UNIT_PRICE_MICROUSD = 40_000;

export interface ProvisionOptions {
  readonly modes?: readonly Mode[];
  readonly deployment?: 'development' | 'release';
  readonly policy?: Partial<ExecutionPolicy>;
  /** Makes `startAttempt` throw after the command commits. */
  readonly startFails?: boolean;
  /** The durable harness's real start: runs after the attempt id is recorded in `started`. */
  readonly startWith?: (attemptId: string, actorId: string) => Promise<void>;
  /** Configures a scripted illustration generator (unit price {@link ILLUSTRATION_UNIT_PRICE_MICROUSD}) for the scripted mode, or this one; the storage is a real in-memory one. */
  readonly illustrations?: boolean | { readonly generator: ImageGenerator };
  /** SP-443: the starters that the host hands over. */
  readonly starters?: StoryPlayConfig['starters'];
  /** Makes the inspection audit write fail. */
  readonly auditFails?: boolean;
  /** Fails the start's transaction at that point (SP-15, SP-30). */
  readonly failAt?: 'before_operation_open';
  /** Fields of the Worker's routes that differ from the API's admission routes (SP-202). */
  readonly workerRoute?: {
    readonly supplier?: string;
    readonly providerId?: string;
    readonly modelId?: string;
  };
}

/**
 * A step of an attempt, counted from 1 within its kind as the Workers come to it, and whether
 * before it does anything or once it has done its work and before it reports.
 */
export interface StepAt {
  readonly part: 'modelStep' | 'toolCall' | 'finish';
  /** Absent, every step of the kind. */
  readonly nth?: number;
  readonly when: 'before' | 'after';
}

/** Where a Worker is lost: before a model call (its number), with one sent, or at a step. */
export type LostAt = number | { readonly sentCall: number } | StepAt;

export interface RanActivity {
  readonly type: string;
  readonly workflowId: string;
}

/** The real workflows on the Temporal test server (VERIFICATION.md, Durable). */
export interface DurableHarness extends Harness {
  /** The task queue of this harness's Workers. */
  readonly taskQueue: string;
  /** Each Activity its Workers took, in the order they took them. */
  readonly ran: readonly RanActivity[];
  /** Starts the attempt's real workflow. */
  execute(attemptId: string, storyteller: ScriptedStoryteller): Promise<void>;
  awaitEnd(attemptId: string): Promise<AttemptEnd>;
  /** Runs the real recovery workflow once. */
  runRecovery(): Promise<void>;
  /**
   * Starts the attempt's real workflow and resolves once its Worker is lost at `at`: that Worker
   * polls, heartbeats and works no more. The file's
   * Temporal server is started with `shortWaits`.
   */
  executeUntilLost(
    attemptId: string,
    storyteller: ScriptedStoryteller,
    at: LostAt,
  ): Promise<void>;
  /**
   * Loses the running Workers while they are held in a step: they poll, heartbeat and work no more.
   * `over` lets the held step end, once the case is over. Needs `shortWaits`, as above.
   */
  loseWorkers(over: () => void): void;
  /** Runs `run` around a step of the next executions; what it throws is the step's error. */
  atStep(at: StepAt, run: () => Promise<void>): void;
  /** Shuts the running Workers down, as a deployment does, and resolves once they have ended. */
  shutDownWorkers(): Promise<void>;
  /** Starts a Worker in the place of a lost one. */
  replaceWorker(): Promise<void>;
  /** Starts a Worker of another build beside what runs, and sends new executions to it. */
  deploy(buildId: string): Promise<void>;
  /** Starts the illustration's real workflow; the same call twice is a duplicate start. */
  startIllustration(illustrationId: string): Promise<void>;
  /** Waits until the illustration's latest workflow run is closed, however it ended. */
  awaitIllustrationClosed(illustrationId: string): Promise<void>;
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
    setup: over.setup ?? {
      live: stepPolicy('3000000'),
      scripted: stepPolicy('900000'),
    },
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
    endpoint: 'https://harness.invalid/v1/chat/completions',
    unitPrices: {
      inputMicrousdPerMillionTokens: '1000000',
      outputMicrousdPerMillionTokens: '1000000',
    },
    maxOutputTokensPerStep: 65_536,
    capMicrousd: {
      setup: policy.setup[mode].cap,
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

/** A route with the fields a drift case changes (SP-202). */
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
  const result = await usage.finance.financeTransaction(db, 'nobody', body);
  if (result.kind !== 'committed') {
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
    seeding.limits.setLimit(tx, fin, {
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
  if (result.kind !== 'set') {
    throw new Error(`harness limit: ${JSON.stringify(result)}`);
  }
}

async function newParticipant(
  money: Money,
  options: ParticipantOptions = {},
): Promise<Participant> {
  const userId = `user-${randomUUID()}`;
  const account = await run(money.runtime, (tx, fin) =>
    seeding.accounts.createAccount(tx, fin, userId),
  );
  if (account.kind !== 'account') {
    throw new Error(`harness account: ${JSON.stringify(account)}`);
  }
  const { accountId } = account;
  const setAllowance = async (amount: Microusd) => {
    for (const mode of MODES) {
      await setUsageLimit(money, mode, 'lifetime', accountId, BigInt(amount));
    }
  };
  await setAllowance(options.allowance ?? DEFAULT_ALLOWANCE);
  return {
    userId,
    setAllowance,
    async freeze(frozen) {
      const [current] = await money.sql<{ version: number | null }>(
        'select max(version) as version from usage_freeze_change where account_id = $1',
        [accountId],
      );
      const result = await run(money.owner, (tx, fin) =>
        seeding.accounts.setFreeze(tx, fin, {
          changeId: randomUUID(),
          accountId,
          frozen,
          expectedVersion: current?.version ?? null,
          operatorId: 'harness',
          reason: 'harness',
        }),
      );
      if (result.kind !== 'set') {
        throw new Error(`harness freeze: ${JSON.stringify(result)}`);
      }
    },
    async retireAllowance() {
      const [current] = await money.sql<{ version: number }>(
        `select version from usage_limit where mode = 'live' and account_id = $1 and "window" = 'lifetime'`,
        [accountId],
      );
      const result = await run(money.owner, (tx, fin) =>
        seeding.limits.retireLimit(tx, fin, {
          changeId: randomUUID(),
          mode: 'live',
          accountId,
          window: 'lifetime',
          expectedVersion: current?.version ?? 0,
          operatorId: 'harness',
          reason: 'harness',
        }),
      );
      if (result.kind !== 'retired') {
        throw new Error(`harness retire: ${JSON.stringify(result)}`);
      }
    },
  };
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
    const prepared = await createSkillService().prepare(source, entry.name);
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
  const result = await createStorytellerServices().builtins.publish(
    db,
    { operator: 'harness', sourceRef: null },
    { manifest, body, skills },
  );
  if (result.status !== 'published') {
    throw new Error(`novelist: ${JSON.stringify(result)}`);
  }
}

export async function provision(
  options: ProvisionOptions = {},
): Promise<Harness> {
  // Fails first, without a database, until the package provides `createStoryPlay`.
  const { createStoryPlay, createInspecting } = await loadStoryPlay();
  const fixture = await createTestDatabase();
  const saved = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const cleanup = async () => {
    Object.assign(console, saved);
    await fixture.close();
  };
  try {
    const admin = await fixture.openClient('owner');
    const reader = await fixture.openClient('owner');
    await reader.query('set default_transaction_read_only = on');
    const sql = async <
      T extends Record<string, unknown> = Record<string, unknown>,
    >(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<readonly T[]> => (await admin.query<T>(text, [...params])).rows;
    const money: Money = {
      runtime: fixture.db,
      owner: fixture.owner,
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
    await publishNovelist(fixture.db);

    // Faults are injected in the disposable database.
    if (options.failAt !== undefined) {
      await sql(
        `create function harness_injected_failure() returns trigger language plpgsql as
           $$ begin raise exception 'injected failure'; end $$`,
      );
      await sql(
        'create trigger harness_failure before insert on usage_operation for each row execute function harness_injected_failure()',
      );
    }

    const routes = harnessRoutes(policy);
    const config: Parameters<typeof createStoryPlay>[0] = {
      db: fixture.db,
      // Authn's own reader, as both apps give it.
      closures: createAccountClosures(fixture.db),
      usage,
      policy,
      routes,
      modes: options.modes ?? MODES,
      ...(options.starters && { starters: options.starters }),
      cacheBuiltinStorytellers: true,
      logger: quietLogger,
      deployment: options.deployment ?? 'development',
      startAttempt(attemptId, actorId) {
        started.push(attemptId);
        return options.startFails === true
          ? Promise.reject(new Error('injected startAttempt failure'))
          : (options.startWith?.(attemptId, actorId) ?? Promise.resolve());
      },
      notify(storyId) {
        notices.push(storyId);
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
      attemptEnded(report: AttemptEndReport) {
        attemptEnds.push({ ...report });
      },
      recordAttempt(record: AttemptRecord) {
        attemptRecords.push(record);
      },
      clock: () => clock.now(),
    };
    const attemptEnds: AttemptEndReport[] = [];
    const attemptRecords: AttemptRecord[] = [];
    const services = createStoryPlay(config);
    const play = asStoryPlay(services);

    const revisionOf = async (profileId: string, revisionId: string) => {
      const [row] = await sql<{ revision: number; body: string }>(
        'select revision, body from storyteller_profile_revision where profile_id = $1 and id = $2',
        [profileId, revisionId],
      );
      if (row === undefined) {
        throw new Error('the profile revision is missing');
      }
      return {
        id: profileId,
        revision: row.revision,
        instructions: row.body,
      } satisfies ProfileRevision;
    };
    const customProfile = async (actor: Actor, body: string) => {
      const created = await createStorytellerServices().creation.create(
        fixture.db,
        {
          actorId: actor.userId,
          requestKey: randomUUID(),
          content: {
            name: 'Harness profile',
            description: 'A harness profile',
            body,
            presentation: {},
            skillVersionIds: [],
          },
        },
      );
      if (created.status !== 'applied') {
        throw new Error(`harness profile: ${JSON.stringify(created)}`);
      }
      if (created.revisionId === null) {
        throw new Error('harness profile: no revision');
      }
      return revisionOf(created.profileId, created.revisionId);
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
    /** The preview channel between the writer and every inspection made below. */
    const previewFeeds = new Set<
      (message: string | undefined, channel: string | undefined) => void
    >();
    const previewed: string[] = [];
    const driver = createDriver({
      db: fixture.db,
      config,
      workerRoutes: {
        live: workerRouteOf(routes.live, options.workerRoute),
        scripted: workerRouteOf(routes.scripted, options.workerRoute),
      },
      play,
      started,
      clock,
      startAttempt: (attemptId) => {
        started.push(attemptId);
        return Promise.resolve();
      },
      preview(attemptId: string, step: number) {
        let number = 0;
        return (text: string) => {
          previewed.push(text);
          number += 1;
          const batch = JSON.stringify({
            step,
            from: number,
            to: number,
            text,
          });
          for (const feed of previewFeeds) {
            feed(batch, `preview:${attemptId}`);
          }
        };
      },
      sql,
    });
    const harness: Harness = {
      internals: {
        config,
        workerServices: () => driver.workerServices(),
        bind: (storyteller, losing) => {
          driver.bind(storyteller, losing);
        },
      },
      services,
      play,
      db: fixture.db,
      started,
      illustrationsStarted,
      notices,
      logs,
      previewed,
      clock,
      policy,
      participant: (participantOptions) =>
        newParticipant(money, participantOptions),
      // No operation closes an account yet (AN-95): the rows are inserted as Authn keeps them.
      async closeAccount({ userId }) {
        await sql(
          `insert into "user" (id, name, email) values ($1::text, 'Closed', $1::text || '@example.test')
             on conflict (id) do nothing`,
          [userId],
        );
        await sql('insert into account_closure (user_id) values ($1)', [
          userId,
        ]);
      },
      async reopenAccount({ userId }) {
        await sql('delete from account_closure where user_id = $1', [userId]);
      },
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
      async removeMember(storyId, owner, member) {
        const result = await createStoryServices().members.remove(
          fixture.db,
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
        return (await reader.query<T>(text, [...params])).rows;
      },
      async operationOf(attemptId) {
        const [link] = await sql<{ operation_id: string }>(
          'select operation_id from story_attempt where id = $1',
          [attemptId],
        );
        const row =
          link === undefined
            ? undefined
            : await usage.reports.findOperation(fixture.db, {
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
          charged: String(row.settledMicrousd),
          releases: counts?.releases ?? 0,
          sendPermits: counts?.permits ?? 0,
        };
      },
      async reviseNovelist() {
        await publishNovelist(fixture.db, true);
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
      async referenceLibrary(actor, title = 'Reference') {
        const created =
          await createDocumentCollectionServices().collections.createCollection(
            fixture.db,
            { userId: actor.userId },
            { operationId: randomUUID(), title },
          );
        if (created.kind !== 'created') {
          throw new Error(`harness library: ${JSON.stringify(created)}`);
        }
        const { collectionId } = created;
        let edition = 0;
        return {
          libraryId: collectionId,
          async publish(path, text) {
            const result =
              await createDocumentCollectionServices().writing.applyBatch(
                fixture.db,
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
        seedLibrary(fixture.db, owner, storyId, documents),
      seedRevisions: (owner, storyId, path, texts) =>
        seedRevisions(fixture.db, owner, storyId, path, texts),
      setCap(kind, mode, cap) {
        (policy[kind][mode] as { cap: Microusd }).cap = cap;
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
      waitUntilBlocked: (sessions) => fixture.waitUntilBlocked(sessions),
      cleanup,
      storyteller: (steps) => driver.storyteller(steps),
      runAttempt: (attemptId, storyteller, fault, runOptions) =>
        driver.runAttempt(attemptId, storyteller, fault, runOptions),
      recover: (engine) => driver.recover(engine),
      startedStory: (owner, passages, mode) =>
        driver.startedStory(owner, passages, mode),
      inspection(developer) {
        const inspection = createInspecting({
          ...config,
          inspectors: [developer.userId],
        });
        inspection
          ?.receivePreviews({
            subscribePattern: (_pattern, listener) => {
              previewFeeds.add(listener);
              return Promise.resolve(() => Promise.resolve());
            },
          })
          .catch((error: unknown) => {
            throw error;
          });
        return inspection;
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
      holdClearance: (attemptId) => holdClearance(sql, attemptId),
      attemptEnds,
      attemptRecords,
    };
    return harness;
  } catch (error) {
    await cleanup();
    throw error;
  }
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
export const CONFLICTING_EFFECT_IDS: ScriptedStep = {
  kind: 'conflicting_effect_ids',
};

/** The script of a setup: the documents written as files, then submitted. */
export function settingUp(
  documents: Readonly<Record<string, string>>,
  atHand: readonly string[] = [],
): ScriptedStep[] {
  const paths = Object.keys(documents);
  return [
    tools(
      ...paths.map((path) =>
        call('write_file', { path, content: documents[path] }),
      ),
    ),
    tools(
      call('submit', {
        publish: paths.map((path) => ({ file: path, path })),
        atHand,
      }),
    ),
  ];
}
