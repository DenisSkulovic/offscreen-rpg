// The Story Play Activities. Each derives its executor from its own `Info`, never from input,
// and fails with a fixed sanitized type.
import { createHash } from 'node:crypto';
import { Context } from '@temporalio/activity';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { eq, sql } from 'drizzle-orm';
import type { StepInvoker } from '@offscreen/models/execution';
import { AuthorityDenied } from '@offscreen/stories';
import {
  financeTransaction,
  type FinanceResult,
  type RunRef,
} from '@offscreen/usage/composition';
import { usageOperation } from '@offscreen/usage/db';
import type { Db } from '@offscreen/db';
import { admitOpeningInTransaction } from '../admission/opening.js';
import { bindAttempt, executorRefOf } from '../attempts/bind.js';
import { createFence } from '../attempts/fence.js';
import { closeAttempt, closeUnboundAttempt } from '../attempts/close.js';
import { publishAttempt } from '../attempts/publish.js';
import { recordNotInvoked } from '../attempts/tools.js';
import { startAttempt } from '../execution/start.js';
import type { PreviewPublisher } from '../progress/preview-publisher.js';
import { reconcile, type ReconcileDeps } from '../reconcile/reconcile.js';
import { recoverStep } from '../steps/recover.js';
import { releaseUnsentStep } from '../steps/release.js';
import { composeWriterMission, type WriterDeps } from '../writer/compose.js';
import { baseReader, loadWriterContext } from '../writer/context.js';
import type { WriterPurpose } from '../writer/policy.js';
import { submitProposalOperation } from '../writer/submit-tool.js';
import { generateStep, type StepCustody } from './generate-step.js';
import type {
  StoryPlayActivities,
  ToolActivityInput,
  ToolActivityResult,
} from './types.js';

export interface StoryPlayActivityDeps extends ReconcileDeps {
  readonly invoker: StepInvoker;
  /** Development previews; installed only by `installPreviewPublisher`. */
  readonly preview?: PreviewPublisher | undefined;
  /** Replaces the writer's stored-context and base reads. */
  readonly writer?: Partial<Pick<WriterDeps, 'loadContext' | 'readBase'>>;
  /** Replaced only by unit tests. */
  readonly runtime?: () => ActivityRuntime;
  readonly operations?: Partial<typeof OPERATIONS>;
  readonly custody?: Partial<StepCustody>;
}

export interface ActivityRuntime {
  readonly run: RunRef;
  readonly signal: AbortSignal;
  /** The Activity's own timeouts, as Temporal's `Info` reports them. */
  readonly startToCloseTimeoutMs: number;
  readonly scheduledTimestampMs: number;
  /** Zero or not finite when the Activity has none. */
  readonly scheduleToCloseTimeoutMs: number;
  heartbeat(): void;
}

const OPERATIONS = {
  bindAttempt,
  closeAttempt,
  closeUnboundAttempt,
  publishAttempt,
  recordNotInvoked,
  recoverStep,
  releaseUnsentStep,
  composeWriterMission,
  financeTransaction,
  admitOpeningInTransaction,
  startAttempt,
  reconcile,
};

const HEARTBEAT_MS = 5_000;
/** A seal stops itself this long after it starts, at the latest. */
const SEAL_CUTOFF_MS = 90_000;
/** Time left between a seal's cutoff and the Activity timeout, to acknowledge and clean up. */
const SEAL_CLEANUP_MS = 30_000;
/** Composed writers kept in this process. Only a cache: each tool call brings its read state. */
const MAX_MISSIONS = 64;

function currentRuntime(): ActivityRuntime {
  const context = Context.current();
  const { namespace, workflowExecution } = context.info;
  const {
    startToCloseTimeoutMs,
    scheduledTimestampMs,
    scheduleToCloseTimeoutMs,
  } = context.info;
  if (!namespace || !workflowExecution)
    throw new Error('activity has no workflow execution');
  return {
    run: {
      namespace,
      workflowId: workflowExecution.workflowId,
      runId: workflowExecution.runId,
    },
    signal: context.cancellationSignal,
    startToCloseTimeoutMs,
    scheduledTimestampMs,
    scheduleToCloseTimeoutMs,
    heartbeat: () => context.heartbeat(),
  };
}

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

function sanitized(error: unknown): Error {
  if (error instanceof CancelledFailure) return error;
  const type =
    error instanceof AuthorityDenied
      ? 'story_play_authority_denied'
      : 'story_play_activity_failed';
  return ApplicationFailure.create({ type, message: type });
}

/** A transaction that was not acknowledged: the idempotent Activity runs again. */
const committed = <T>(result: FinanceResult<T>): T => {
  if (result.status !== 'committed') throw new Error('not committed');
  return result.value;
};

/** The epoch time at which a seal that started at `startedAt` must stop. */
function sealCutoffAt(
  activity: ActivityRuntime,
  startedAt: number,
  attemptDeadline: Date,
): number {
  const { scheduledTimestampMs, scheduleToCloseTimeoutMs } = activity;
  const budget = Math.min(
    SEAL_CUTOFF_MS,
    activity.startToCloseTimeoutMs - SEAL_CLEANUP_MS,
  );
  const limits = [startedAt + budget, attemptDeadline.getTime()];
  if (scheduleToCloseTimeoutMs > 0 && Number.isFinite(scheduleToCloseTimeoutMs))
    limits.push(scheduledTimestampMs + scheduleToCloseTimeoutMs);
  return Math.min(...limits);
}

/** Runs `body` with a signal that aborts on `signal` or at `cutoffAt`, whichever is first. */
async function abortingAt<T>(
  cutoffAt: number,
  signal: AbortSignal,
  body: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const cutoff = new AbortController();
  const remaining = cutoffAt - Date.now();
  if (remaining <= 0) cutoff.abort();
  const timer = setTimeout(() => cutoff.abort(), Math.max(remaining, 0));
  try {
    return await body(AbortSignal.any([signal, cutoff.signal]));
  } finally {
    clearTimeout(timer);
  }
}

export function createActivities(
  deps: StoryPlayActivityDeps,
): StoryPlayActivities {
  const ops = { ...OPERATIONS, ...deps.operations };
  const runtime = deps.runtime ?? currentRuntime;
  const db: Db = deps.db;
  const missions = new Map<string, ReturnType<typeof composeWriterMission>>();

  const hint = async (storyId: string): Promise<void> => {
    try {
      await deps.hints?.storyChanged(storyId);
    } catch {
      // The change is committed.
    }
  };

  /** The attempt as stored, for the Run that is calling. */
  async function facts(attemptId: string) {
    const { run } = runtime();
    const executorRef = executorRefOf(run);
    const { rows } = await db.execute<{
      story_id: string;
      purpose: WriterPurpose;
      executor_ref: string | null;
      usage_operation_id: string | null;
      set_id: string | null;
      base_edition: number | null;
      collection_id: string | null;
      erasure_pending_at: string | null;
      deadline: string | null;
    }>(sql`
      select m.story_id, m.purpose, a.executor_ref, a.usage_operation_id,
             a.erasure_pending_at, a.deadline,
             w.id as set_id, w.base_edition, w.collection_id
      from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      left join working_set w on w.attempt_id = a.id
      where a.id = ${attemptId}`);
    const row = rows[0];
    if (row === undefined) throw new AuthorityDenied();
    return { ...row, run, executorRef, bound: row.executor_ref };
  }

  async function owned(attemptId: string) {
    const found = await facts(attemptId);
    const operationId = found.usage_operation_id;
    if (found.bound !== found.executorRef || operationId === null)
      throw new AuthorityDenied();
    const [operation] = await db
      .select({ userId: usageOperation.actorId })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId));
    if (!operation) throw new AuthorityDenied();
    return {
      ...found,
      storyId: found.story_id,
      operationId,
      userId: operation.userId,
    };
  }

  type Owned = Awaited<ReturnType<typeof owned>>;

  /**
   * The check before new writer work (compose, model call, tool call): no erasure pending and a
   * readable deadline. An early refusal only; the locked fences decide. Closing, settlement
   * and publication use `owned`, so an erasure never blocks them.
   */
  function forNewWork(attempt: Owned) {
    if (attempt.erasure_pending_at !== null) throw new AuthorityDenied();
    const deadline = new Date(attempt.deadline ?? Number.NaN);
    if (Number.isNaN(deadline.getTime())) throw new AuthorityDenied();
    return { ...attempt, deadline };
  }

  type Working = ReturnType<typeof forNewWork>;

  function mission(attemptId: string, attempt: Working) {
    const { set_id: setId, base_edition: baseEdition } = attempt;
    const collectionId = attempt.collection_id;
    if (setId === null || baseEdition === null || collectionId === null)
      throw new Error('attempt has no working set');
    const key = `${attempt.executorRef}|${attemptId}`;
    let composed = missions.get(key);
    if (composed === undefined) {
      composed = ops.composeWriterMission(
        db,
        { attemptId, executorRef: attempt.executorRef },
        {
          loadContext: loadWriterContext,
          readBase: baseReader({ collectionId, edition: baseEdition }),
          ...deps.writer,
          seal: submitProposalOperation({
            db,
            storyId: attempt.storyId,
            attemptId,
            setId,
            purpose: attempt.purpose,
            baseEdition,
            deadline: attempt.deadline,
            fence: createFence({
              storyId: attempt.storyId,
              userId: attempt.userId,
              attemptId,
              executorRef: attempt.executorRef,
            }),
          }),
        },
      );
      missions.set(key, composed);
      composed.catch(() => missions.delete(key));
      if (missions.size > MAX_MISSIONS)
        missions.delete(missions.keys().next().value!);
    }
    return composed;
  }

  /** Heartbeats while `body` runs, so a cancellation reaches the signal. */
  async function alive<T>(
    body: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const context = runtime();
    context.heartbeat();
    const timer = setInterval(() => context.heartbeat(), HEARTBEAT_MS);
    try {
      return await body(context.signal);
    } finally {
      clearInterval(timer);
    }
  }

  /** One tool call, starting from exactly what the Workflow says the writer has read. */
  async function callTool(
    attempt: Working,
    { attemptId, call, observations }: ToolActivityInput,
    signal: AbortSignal,
  ): Promise<ToolActivityResult> {
    const writer = await mission(attemptId, attempt);
    writer.tracker.restore(observations);
    const { outcome } = await writer.bindings.invoke(
      call.toolName,
      call.input,
      { effectKey: call.effectKey, signal },
    );
    return { outcome, observations: writer.tracker.snapshot() };
  }

  const activities: StoryPlayActivities = {
    async bind({ attemptId }) {
      const { run } = runtime();
      const bound = committed(
        await ops.bindAttempt(db, deps, { attemptId, run }),
      );
      if (bound.kind === 'refused') return bound;
      const attempt = await owned(attemptId);
      // Without a working set there is no mission, and retrying cannot make one.
      if (attempt.set_id === null)
        return { kind: 'refused', reason: 'working_set_missing' };
      // Erasure may have been marked since the attempt was bound.
      if (attempt.erasure_pending_at !== null)
        return { kind: 'refused', reason: 'content-erased' };
      const writer = await mission(attemptId, forNewWork(attempt));
      return {
        kind: 'bound',
        storyId: bound.storyId,
        turnId: attemptId,
        deadlineAt: Date.parse(bound.deadline),
        admissionId: bound.admissionId,
        purpose: bound.purpose,
        openingPolicy: bound.openingPolicy,
        definition: writer.definition,
        mission: writer.mission,
        direction: writer.direction,
      };
    },

    async abandon({ attemptId, failureCode }) {
      const found = await facts(attemptId);
      // Another Run's attempt is not this one's to end.
      if (found.bound !== null && found.bound !== found.executorRef) return;
      const input = { attemptId, outcome: { failureCode } };
      committed(
        found.bound === null
          ? await ops.closeUnboundAttempt(db, input)
          : await ops.closeAttempt(db, {
              ...input,
              executorRef: found.executorRef,
            }),
      );
      await hint(found.story_id);
    },

    generateStep: ({ attemptId, request, try: tryNumber }) =>
      alive(async (signal) => {
        const attempt = forNewWork(await owned(attemptId));
        const writer = await mission(attemptId, attempt);
        return generateStep(
          {
            db,
            invoker: deps.invoker,
            policy: deps.policy,
            funding: deps.funding,
            custody: deps.custody,
            preview: deps.preview,
          },
          {
            storyId: attempt.storyId,
            attemptId,
            userId: attempt.userId,
            executorRef: attempt.executorRef,
            run: attempt.run,
            operationId: attempt.operationId,
            request,
            try: tryNumber,
            tools: writer.bindings,
            signal,
          },
        );
      }),

    invokeTool: (input) =>
      alive(async (signal) => {
        const attempt = forNewWork(await owned(input.attemptId));
        return callTool(attempt, input, signal);
      }),

    async seal(input) {
      const activity = runtime();
      const startedAt = Date.now();
      const { storyId, result } = await alive(async (signal) => {
        const attempt = forNewWork(await owned(input.attemptId));
        const result = await abortingAt(
          sealCutoffAt(activity, startedAt, attempt.deadline),
          signal,
          (bounded) => callTool(attempt, input, bounded),
        );
        return { storyId: attempt.storyId, result };
      });
      if (result.outcome.kind === 'ok') await hint(storyId);
      return result;
    },

    async recoverStep({ storyId, attemptId, stepId }) {
      const { run } = runtime();
      return ops.recoverStep(db, {
        storyId,
        attemptId,
        stepId,
        executorRef: executorRefOf(run),
      });
    },

    async releaseStep(input) {
      const { run } = runtime();
      return committed(
        await ops.releaseUnsentStep(db, {
          ...input,
          run,
          executorRef: executorRefOf(run),
        }),
      );
    },

    async recordNotInvoked({ attemptId, calls }) {
      const { run } = runtime();
      await ops.recordNotInvoked(db, {
        attemptId,
        executorRef: executorRefOf(run),
        effects: calls.map(({ effectKey, toolName, toolVersion, input }) => {
          const digest = sha256(`${toolName}\n${JSON.stringify(input)}`);
          return {
            effectKey,
            toolName,
            toolVersion,
            inputDigest: digest,
            effectiveInputDigest: digest,
          };
        }),
      });
    },

    async closeFinance({ attemptId, outcome }) {
      const attempt = await owned(attemptId);
      const closed = committed(
        await ops.closeAttempt(db, {
          attemptId,
          executorRef: attempt.executorRef,
          outcome,
        }),
      );
      // A refused close wrote nothing: retry rather than leave the operation open.
      if (closed.kind === 'close_refused') throw new Error('close refused');
      missions.delete(`${attempt.executorRef}|${attemptId}`);
      await hint(attempt.storyId);
      return closed;
    },

    async publish({ attemptId }) {
      const attempt = await owned(attemptId);
      const published = await ops.publishAttempt(db, {
        attemptId,
        executorRef: attempt.executorRef,
      });
      if (
        published.kind === 'commit_unknown' ||
        published.kind === 'not_committed'
      )
        throw new Error('publication not committed');
      if (published.kind === 'published') await hint(attempt.storyId);
      return published;
    },

    async admitOpening({ initializationAdmissionId }) {
      const result = committed(
        await ops.financeTransaction(db, (tx, fin) =>
          ops.admitOpeningInTransaction(tx, fin, deps, {
            initializationAdmissionId,
          }),
        ),
      );
      if (result.status === 'admitted' || result.status === 'blocked')
        await hint(result.storyId);
      if (result.status === 'admitted' || result.status === 'exists') {
        try {
          await ops.startAttempt(deps, result.attemptId);
        } catch (error) {
          deps.log(
            'story play opening start failed; left to the reconciler',
            error,
          );
        }
      }
      return result;
    },

    async reconcile() {
      await ops.reconcile(deps);
    },
  };

  return Object.fromEntries(
    Object.entries(activities).map(
      ([name, run]: [string, (input: never) => Promise<unknown>]) => [
        name,
        async (input: never) => {
          try {
            return await run(input);
          } catch (error) {
            throw sanitized(error);
          }
        },
      ],
    ),
  ) as unknown as StoryPlayActivities;
}
