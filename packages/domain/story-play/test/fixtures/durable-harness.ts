// The durable harness: the in-process harness plus the real Workflows on the Temporal test
// server (VERIFICATION.md, Durable). The Temporal CLI path is `TEMPORAL_CLI`.
//
// The release's Worker is composed by `apps/worker`, which no package may import. Its converter is
// the shared one; its build and versioning options are repeated here (`pinnedTo`), and its
// heartbeats in `sign-of-life.interceptor.ts`.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  createStoryPlayWorkerServices,
  type StoryPlayWorkerServices,
} from '../../src/story-play-worker.module.js';
import type { ObjectStorage } from '@offscreen/object-storage';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import type { DataConverter } from '@temporalio/common';
import { sql } from 'drizzle-orm';
import { trace } from '@opentelemetry/api';
import type { Context } from '@temporalio/activity';
import { createImageJobActivities } from '@offscreen/image-jobs/worker';
import { WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import {
  bundleWorkflowCode,
  Worker,
  type WorkerOptions,
  type WorkflowBundleWithSourceMap,
} from '@temporalio/worker';
import { vi } from 'vitest';
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createRecoveryActivities,
  createStoryWorkflowClient,
} from '../../src/worker/index.js';
import { deferred } from './deferred.js';
import {
  provision,
  type AttemptEnd,
  type DurableHarness,
  type RanActivity,
  type ProvisionOptions,
  type ScriptedStoryteller,
  type StepAt,
} from './harness.js';
import { signOfLife } from './sign-of-life.interceptor.js';

// The Workflow's source beside the constant's compiled file: Temporal bundles it for each run of a
// file, so a case never runs an earlier build.
const WORKFLOWS = attemptWorkflowsPath.replace(/\.js$/u, '.ts');
const SHORT_HEARTBEAT = join(
  import.meta.dirname,
  'short-heartbeat.interceptor.ts',
);
const END_TIMEOUT_MS = 60_000;
const CURRENT_TIMEOUT_MS = 5_000;
/** The build of a harness's Workers, until a case deploys another. */
export const FIRST_BUILD = 'build-1';

function cliPath(): string {
  const cli = process.env.TEMPORAL_CLI;
  if (cli?.startsWith('/') !== true) {
    assert.fail('TEMPORAL_CLI is required (an absolute path)');
  }
  return cli;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** What the durable cases of one file share, since starting it takes longer than most cases. */
export interface TemporalHost {
  readonly env: TestWorkflowEnvironment;
  readonly workflowBundle: WorkflowBundleWithSourceMap;
  /** The converter of `env.client` and of every Worker. */
  readonly dataConverter: DataConverter;
  /** From now on every large payload but the first one stored is gone. */
  loseLaterPayloads(): void;
  close(): Promise<void>;
}

/**
 * As `TaskQueueService.workerOptions` of `apps/worker/src/host/queue/task-queue.service.ts` sets
 * it (WRK-45, WRK-46).
 */
function pinnedTo(
  deploymentName: string,
  buildId: string,
): NonNullable<WorkerOptions['workerDeploymentOptions']> {
  return {
    useWorkerVersioning: true,
    version: { deploymentName, buildId },
    defaultVersioningBehavior: 'PINNED',
  };
}

/** The store of the large payloads, which can lose what was stored after the first of them. */
function losingStorage() {
  const memory = new MemoryObjectStorage();
  let first: string | undefined;
  let losing = false;
  const storage: ObjectStorage = {
    putIfAbsent: async (key, bytes, contentType) => {
      first ??= key;
      return await memory.putIfAbsent(key, bytes, contentType);
    },
    get: async (key, maximumBytes) =>
      await memory.get(
        losing && key !== first ? `${key}-gone` : key,
        maximumBytes,
      ),
    delete: (key) => memory.delete(key),
  };
  return {
    storage,
    loseLaterPayloads: () => {
      first = undefined;
      losing = true;
    },
  };
}

/**
 * Starts a Temporal test server and bundles the Workflows. `shortWaits` shortens how long a lost
 * Worker goes unnoticed, and the pause before an Activity is tried again.
 */
export async function startTemporal({
  shortWaits = false,
  onePartition = false,
} = {}): Promise<TemporalHost> {
  // As `apps/worker/src/roles/story-play.module.ts` builds it, under a key of the run.
  const payloads = losingStorage();
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'test', key: randomBytes(32) } }),
    claimCheck: { storage: payloads.storage, namespace: 'default' },
  });
  const env = await TestWorkflowEnvironment.createLocal({
    client: { dataConverter },
    server: {
      executable: { type: 'existing-path', path: cliPath() },
      ip: '127.0.0.1',
      ui: false,
      // A Worker killed while it holds a Workflow Task is replaced after this time, by default 10 s.
      // Fairness is on as in every environment (TMP-9).
      extraArgs: [
        '--dynamic-config-value',
        'history.defaultWorkflowTaskTimeout="1s"',
        '--dynamic-config-value',
        'matching.enableFairness=true',
        // The order holds within a part of the queue; a case that asserts it asks for one part.
        ...(onePartition
          ? ['Read', 'Write'].flatMap((side) => [
              '--dynamic-config-value',
              `matching.numTaskqueue${side}Partitions=1`,
            ])
          : []),
      ],
    },
  });
  const close = () => env.teardown().catch(() => undefined);
  try {
    const workflowBundle = await bundleWorkflowCode({
      workflowsPath: WORKFLOWS,
      ...(dataConverter.failureConverterPath !== undefined && {
        failureConverterPath: dataConverter.failureConverterPath,
      }),
      workflowInterceptorModules: shortWaits ? [SHORT_HEARTBEAT] : [],
    });
    const { loseLaterPayloads } = payloads;
    return {
      env,
      workflowBundle,
      dataConverter,
      loseLaterPayloads,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** A harness of its own database and task queue on the file's Temporal server. */
export async function provisionDurable(
  { env, workflowBundle, dataConverter }: TemporalHost,
  options: ProvisionOptions & {
    readonly activitySlots?: number;
    /** How long each Activity takes at least, as a model call takes its time. */
    readonly activityMs?: number;
  } = {},
): Promise<DurableHarness> {
  const ran: RanActivity[] = [];
  const taskQueue = `story-play-spec-${randomUUID()}`;
  // A command's start does nothing here (the case starts its attempt with `execute`, or leaves
  // it to recovery); a start made during a recovery pass is the real one.
  let recovering = false;
  let realStart: (attemptId: string, actorId: string) => Promise<void> = () =>
    Promise.resolve();
  const h = await provision({
    ...options,
    startFails: false,
    startWith(attemptId, actorId) {
      if (recovering) {
        return realStart(attemptId, actorId);
      }
      return options.startFails === true
        ? Promise.reject(new Error('injected startAttempt failure'))
        : Promise.resolve();
    },
  });
  const namespace: string = env.namespace ?? 'default';
  const { config } = h.internals;
  const workflows = createStoryWorkflowClient(env.client, taskQueue);
  realStart = (attemptId, actorId) =>
    workflows.startAttempt(attemptId, actorId);
  /** Who asked for an attempt, as its start is told. */
  const askerOf = async (attemptId: string) => {
    const { rows } = await h.db.execute<{ actor_id: string }>(
      sql`select actor_id from story_attempt where id = ${attemptId}`,
    );
    return rows[0]?.actor_id ?? '';
  };
  const { illustrations } = config;
  // Recovery starts illustrations for real, where the in-process config only records the start.
  const recovery = createRecoveryActivities(
    createStoryPlayWorkerServices(
      {
        ...config,
        ...(illustrations && {
          illustrations: {
            ...illustrations,
            startIllustration: (job) => workflows.startIllustration(job),
          },
        }),
        lookupExecution: (attempt) => workflows.lookupExecution(attempt),
      },
      {},
    ).recovery,
  );
  const { imageJobs } = createStoryPlayWorkerServices(config, {});
  const counted = { modelStep: 0, toolCall: 0, finish: 0 };
  let hooks: { at: StepAt; run: () => Promise<void> }[] = [];
  /** The step, with what the case runs before and after it. */
  const around = async <T>(
    part: StepAt['part'],
    step: () => Promise<T>,
  ): Promise<T> => {
    counted[part] += 1;
    const nth = counted[part];
    const run = async (when: StepAt['when']) => {
      for (const hook of hooks) {
        const { at } = hook;
        const counts = at.nth === undefined || at.nth === nth;
        if (at.part === part && counts && at.when === when) {
          await hook.run();
        }
      }
    };
    await run('before');
    const answer = await step();
    await run('after');
    return answer;
  };
  const hooked = ({
    writePassage,
    modelStep,
    toolCalls,
  }: StoryPlayWorkerServices): Parameters<
    typeof createAttemptActivities
  >[0] => ({
    writePassage: {
      // Inside a span, as the Worker's host runs every Activity (WRK-37).
      prepare: (execution, signal) =>
        trace
          .getTracer('story-play-spec')
          .startActiveSpan('attemptPrepare', (span) =>
            writePassage.prepare(execution, signal).finally(() => {
              span.end();
            }),
          ),
      finish: (input) => around('finish', () => writePassage.finish(input)),
    },
    modelStep: {
      generate: (input, signal) =>
        around('modelStep', () => modelStep.generate(input, signal)),
    },
    toolCalls: {
      answerCall: (input, signal) =>
        around('toolCall', () => toolCalls.answerCall(input, signal)),
    },
  });
  const atStep = (at: StepAt, run: () => Promise<void>) => {
    counted.modelStep = 0;
    counted.toolCall = 0;
    counted.finish = 0;
    hooks = [{ at, run }];
  };
  const activities = {
    ...(imageJobs && createImageJobActivities(imageJobs)),
    ...createAttemptActivities(hooked(h.internals.workerServices())),
    ...recovery,
  };

  let workers: {
    worker: Worker;
    running: Promise<void>;
    /** Silences the Activities it runs: a lost Worker gives no sign of life. */
    readonly silence: () => void;
  }[] = [];
  /** A polling Worker of the build. */
  const startWorker = async (buildId: string) => {
    const run = new Set<Context>();
    const worker = await Worker.create({
      connection: env.nativeConnection,
      namespace,
      taskQueue,
      workflowBundle,
      activities,
      dataConverter,
      // As the release's Worker (WRK-93).
      maxEagerActivityReservationsPerWorkflowTask: 0,
      ...(options.activitySlots !== undefined && {
        maxConcurrentActivityTaskExecutions: options.activitySlots,
      }),
      workerDeploymentOptions: pinnedTo(taskQueue, buildId),
      interceptors: {
        activity: [
          (context) => {
            run.add(context);
            const { activityType, workflowExecution } = context.info;
            ran.push({
              type: activityType,
              workflowId: workflowExecution?.workflowId ?? '',
            });
            const { activityMs } = options;
            return activityMs === undefined
              ? {}
              : {
                  inbound: {
                    execute: async (input, next) => {
                      await sleep(activityMs);
                      return await next(input);
                    },
                  },
                };
          },
          signOfLife,
        ],
      },
    });
    workers.push({
      worker,
      running: worker.run(),
      silence: () => {
        for (const context of run) {
          vi.spyOn(context, 'heartbeat').mockImplementation(() => undefined);
        }
      },
    });
  };
  /** New executions go to this build, once the server has heard from one of its Workers. */
  const makeCurrent = async (buildId: string) => {
    // Short enough that the server's refusal shows before the case or its hook times out.
    const until = Date.now() + CURRENT_TIMEOUT_MS;
    for (;;) {
      try {
        await env.client.workflowService.setWorkerDeploymentCurrentVersion({
          namespace,
          deploymentName: taskQueue,
          buildId,
        });
        return;
      } catch (error) {
        if (Date.now() > until) {
          throw error;
        }
        await sleep(50);
      }
    }
  };
  const stopWorker = async () => {
    const stopping = workers;
    workers = [];
    for (const { worker } of stopping) {
      worker.shutdown();
    }
    await Promise.all(
      stopping.map(({ running }) => running.catch(() => undefined)),
    );
  };
  await startWorker(FIRST_BUILD);
  await makeCurrent(FIRST_BUILD);
  /** Lets the Worker that was lost end, once its case is over. */
  let endLost: (() => Promise<void>) | undefined;

  const durable: DurableHarness = {
    ...h,
    taskQueue,
    ran,
    async deploy(buildId) {
      await startWorker(buildId);
      await makeCurrent(buildId);
    },
    async execute(attemptId: string, storyteller: ScriptedStoryteller) {
      h.internals.bind(storyteller);
      await realStart(attemptId, await askerOf(attemptId));
    },
    atStep,
    async executeUntilLost(attemptId, storyteller, at) {
      const reached = deferred();
      const gone = deferred<never>();
      gone.promise.catch(() => undefined);
      const here = {
        reached: () => {
          reached.resolve(undefined);
        },
        gone: gone.promise,
      };
      if (typeof at === 'number') {
        h.internals.bind(storyteller, {
          ...here,
          call: at,
          when: 'before_send',
        });
      } else if ('sentCall' in at) {
        h.internals.bind(storyteller, {
          ...here,
          call: at.sentCall,
          when: 'after_send',
        });
      } else {
        h.internals.bind(storyteller);
        let lostOnce = false;
        atStep(at, async () => {
          // The next Worker counts on, so only the first comer is lost.
          if (!lostOnce) {
            lostOnce = true;
            here.reached();
            await here.gone;
          }
        });
      }
      await realStart(attemptId, await askerOf(attemptId));
      await reached.promise;
      // Its attempt never returns, so the Worker stops polling now and does not end.
      const lost = workers;
      workers = [];
      for (const { worker, silence } of lost) {
        silence();
        worker.shutdown();
      }
      endLost = async () => {
        gone.reject(new Error('the case of the lost Worker is over'));
        await Promise.all(
          lost.map(({ running }) => running.catch(() => undefined)),
        );
      };
    },
    async awaitEnd(attemptId: string): Promise<AttemptEnd> {
      const until = Date.now() + END_TIMEOUT_MS;
      while (Date.now() < until) {
        const { rows } = await h.db.execute<{
          state: string;
          failure_reason: string | null;
          passage: number | null;
        }>(
          sql`select a.state, a.failure_reason, s.published_passage as passage
                from story_attempt a join story_step s on s.id = a.step_id
               where a.id = ${attemptId}`,
        );
        const row = rows[0];
        if (row?.state === 'published' && row.passage !== null) {
          return { state: 'published', passage: row.passage };
        }
        if (row?.state === 'failed') {
          return { state: 'failed', reason: String(row.failure_reason) };
        }
        if (row?.state === 'fenced') {
          return { state: 'fenced' };
        }
        await sleep(50);
      }
      return { state: 'interrupted' };
    },
    async startIllustration(illustrationId: string) {
      const { rows } = await h.db.execute<{
        job_id: string;
        actor_id: string;
      }>(
        sql`select job_id, actor_id from story_illustration where id = ${illustrationId}`,
      );
      await workflows.startIllustration({
        illustrationId,
        jobId: rows[0]?.job_id ?? '',
        actorId: rows[0]?.actor_id,
      });
    },
    async awaitIllustrationClosed(illustrationId: string) {
      await env.client.workflow
        .getHandle(`illustration/${illustrationId}`)
        .result()
        .catch((error: unknown) => {
          // A run that failed has closed as well.
          if (!(error instanceof WorkflowFailedError)) {
            throw error;
          }
        });
    },
    async awaitIllustration(illustrationId: string) {
      const until = Date.now() + END_TIMEOUT_MS;
      for (;;) {
        const { rows } = await h.db.execute<{
          state: string;
          failure: string | null;
          submission: string;
          request_id: string | null;
          object_key: string | null;
          width: number | null;
        }>(
          sql`select i.state, i.failure, j.submission, j.request_id,
                     case when j.state = 'delivered' then 'image-jobs/' || j.id end as object_key, j.width
                from story_illustration i join model_image_job j on j.id = i.job_id
               where i.id = ${illustrationId}`,
        );
        const row = rows[0];
        if (row !== undefined && row.state !== 'pending') {
          return {
            state: row.state,
            failure: row.failure,
            submission: row.submission,
            requestId: row.request_id,
            objectKey: row.object_key,
            width: row.width,
          };
        }
        if (Date.now() > until) {
          assert.fail('the illustration did not end in time');
        }
        await sleep(50);
      }
    },
    async runRecovery() {
      recovering = true;
      try {
        await env.client.workflow.execute('storyRecoveryWorkflow', {
          workflowId: `story-recovery-${crypto.randomUUID()}`,
          taskQueue,
        });
      } finally {
        recovering = false;
      }
    },
    shutDownWorkers: stopWorker,
    replaceWorker: () => startWorker(FIRST_BUILD),
    async cleanup() {
      await endLost?.();
      await stopWorker();
      await h.cleanup();
    },
  };
  return durable;
}
