// The Story Play Activities. Each derives its executor from its own `Info`, never from input,
// and fails with a fixed sanitized type.
import { createHash } from 'node:crypto';
import { CancelledFailure } from '@temporalio/common';
import type {
  OpenRouterGenerationLookupInput,
  OpenRouterGenerationReceipt,
  StepInvoker,
} from '@offscreen/models/execution';
import { AuthorityDenied, readCaptureForAdmission } from '@offscreen/stories';
import {
  financeTransaction,
  type FinanceResult,
} from '@offscreen/usage/composition';
import type { Db } from '@offscreen/db';
import { admitOpeningInTransaction } from '../commands/continue-opening.js';
import { requirePolicyForMode } from '../execution/story-authority.js';
import type { ExecutionMode } from '../schemas/selection.js';
import { bindAttempt, executorRefOf } from '../writing/attempts/bind.js';
import {
  compositionMatches,
  type CompositionCapture,
  WRITER_RUNTIME,
} from '../writing/composition-digest.js';
import { createFence } from '../writing/attempts/fence.js';
import {
  closeAttempt,
  closeUnboundAttempt,
} from '../writing/attempts/close.js';
import { publishAttempt } from '../publication/publish-attempt.js';
import { recordNotInvoked } from '../writing/tool-effects/not-invoked.js';
import { startAttempt } from '../execution/start.js';
import {
  reconcile,
  type ReconcileDeps,
  type ReconcileReport,
} from '../execution/recovery/reconcile.js';
import { recoverStep } from '../writing/steps/recover.js';
import { releaseUnsentStep } from '../writing/steps/release.js';
import {
  composeWriterMission,
  type WriterDeps,
} from '../writing/compose-mission.js';
import { baseReader, loadWriterContext } from '../writing/context.js';
import type { PreviewPublisher } from '../writing/preview.js';
import {
  loadAttemptForRun,
  requireOwnedAttempt,
} from '../writing/attempts/execution-state.js';
import { submitProposalOperation } from '../writing/tools/submit.js';
import {
  generateStep,
  type StepCustody,
} from '../writing/steps/generate-step.js';
import {
  createStepFacts,
  type StepFacts,
} from '../writing/steps/step-facts.js';
import { activityTraceFrom, traceRecordOf, type TraceRecord } from './trace.js';
import type {
  ActivityReport,
  CompletedDetail,
  GenerateStepActivityInput,
  StoryPlayActivities,
  ToolActivityInput,
  ToolActivityResult,
} from './types.js';
import {
  abortingAt,
  alive,
  currentRuntime,
  sanitized,
  sealCutoffAt,
  type ActivityRuntime,
} from './runtime.js';

export interface StoryPlayActivityDeps extends ReconcileDeps {
  readonly invokers: Partial<Record<ExecutionMode, StepInvoker>>;
  readonly generationLookup?: (
    input: OpenRouterGenerationLookupInput,
  ) => Promise<OpenRouterGenerationReceipt>;
  /** Development previews; installed only by `installPreviewPublisher`. */
  readonly preview?: PreviewPublisher | undefined;
  /** Replaces the writer's stored-context and base reads. */
  readonly writer?: Partial<Pick<WriterDeps, 'loadContext' | 'readBase'>>;
  /** Told when each Activity starts and how it ends. */
  readonly reportActivity?: (report: ActivityReport) => void;
  /** Metadata-only span per Activity; must not throw back into the Activity. */
  readonly traceActivity?: (trace: TraceRecord) => void;
  /** Replaced only by unit tests. */
  readonly runtime?: () => ActivityRuntime;
  readonly operations?: Partial<typeof OPERATIONS>;
  readonly custody?: Partial<StepCustody>;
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
  /** The admitted configuration revision of a story, for composition verification. */
  readCapture: (
    db: Db,
    storyId: string,
    revision: number,
  ): Promise<CompositionCapture> =>
    db.transaction((tx) => readCaptureForAdmission(tx, storyId, revision)),
};

/** `reconcile` hands its report to the diagnostic below; the Workflow still receives nothing. */
type Implementations = Omit<
  StoryPlayActivities,
  'reconcile' | 'generateStep'
> & {
  reconcile: () => Promise<ReconcileReport>;
  generateStep: (
    input: GenerateStepActivityInput,
    stepFacts?: StepFacts,
  ) => Promise<Awaited<ReturnType<StoryPlayActivities['generateStep']>>>;
};

type Result<N extends keyof Implementations> = Awaited<
  ReturnType<Implementations[N]>
>;

/**
 * The only parts of a result that are reported. Each field is picked by name, so a result's
 * ids, free-text reasons and failure codes never reach a report.
 */
const COMPLETED_DETAIL: {
  readonly [N in keyof Implementations]?: (
    result: Result<N>,
  ) => CompletedDetail;
} = {
  bind: (bound) => ({ outcome: bound.kind }),
  closeFinance: (closed) => {
    // A refused close is thrown by the Activity and so never gets here.
    if (closed.kind === 'close_refused') {
      return {};
    }
    if (closed.kind === 'held') {
      return { outcome: closed.kind, reason: closed.reason };
    }
    return { outcome: closed.kind };
  },
  publish: (published) =>
    published.kind === 'not_committed' || published.kind === 'commit_unknown'
      ? {}
      : { outcome: published.kind },
  admitOpening: (admitted) => ({ outcome: admitted.status }),
  reconcile: (pass) => ({
    started: pass.started,
    openingsAdmitted: pass.openingsAdmitted,
    holdsResolved: pass.holdsResolved,
    attemptsClosed: pass.attemptsClosed,
    sealsPublished: pass.sealsPublished,
    executionsDeleted: pass.executionsDeleted,
    failed: pass.failed,
  }),
};

/** Composed writers kept in this process. Only a cache: each tool call brings its read state. */
const MAX_MISSIONS = 64;

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** A transaction that was not acknowledged: the idempotent Activity runs again. */
const committed = <T>(result: FinanceResult<T>): T => {
  if (result.status !== 'committed') {
    throw new Error('not committed');
  }
  return result.value;
};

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

  const loadAttempt = (attemptId: string) =>
    loadAttemptForRun(db, runtime().run, attemptId);
  const requireOwned = (attemptId: string) =>
    requireOwnedAttempt(db, runtime().run, attemptId);

  type Owned = Awaited<ReturnType<typeof requireOwnedAttempt>>;

  /**
   * The check before new writer work (compose, model call, tool call): no erasure pending and a
   * readable deadline. An early refusal only; the locked fences decide. Closing, settlement
   * and publication use `requireOwnedAttempt`, so an erasure never blocks them.
   */
  function forNewWork(attempt: Owned) {
    if (attempt.erasure_pending_at !== null) {
      throw new AuthorityDenied();
    }
    const deadline = new Date(attempt.deadline ?? Number.NaN);
    if (Number.isNaN(deadline.getTime())) {
      throw new AuthorityDenied();
    }
    return { ...attempt, deadline };
  }

  type Working = ReturnType<typeof forNewWork>;

  function composedWriter(attemptId: string, attempt: Working) {
    const { set_id: setId, base_edition: baseEdition } = attempt;
    const collectionId = attempt.collection_id;
    if (setId === null || baseEdition === null || collectionId === null) {
      throw new Error('attempt has no working set');
    }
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
      if (missions.size > MAX_MISSIONS) {
        for (const key of missions.keys()) {
          missions.delete(key);
          break;
        }
      }
    }
    return composed;
  }

  /**
   * The attempt's writer, cached or rebuilt, only if what it runs is what its admission was
   * granted. Otherwise `undefined`: the caller refuses before any model call or tool operation.
   */
  async function admittedWriter(attemptId: string, attempt: Working) {
    const writer = await composedWriter(attemptId, attempt);
    const capture = await ops.readCapture(
      db,
      attempt.storyId,
      attempt.configuration_revision,
    );
    if (
      !compositionMatches({
        stored: attempt.composition_digest,
        policy: requirePolicyForMode(deps.authority, attempt.transport),
        purpose: attempt.purpose,
        capture,
        tools: writer.definition,
        runtime: WRITER_RUNTIME,
      })
    ) {
      return undefined;
    }
    return writer;
  }

  /** A known refusal before anything ran: the admission no longer holds. */
  const compositionDenied = {
    kind: 'denied',
    code: 'composition-mismatch',
    effect: 'none',
  } as const;

  /** One tool call, starting from exactly what the Workflow says the writer has read. */
  async function callTool(
    attempt: Working,
    { attemptId, call, observations }: ToolActivityInput,
    signal: AbortSignal,
  ): Promise<ToolActivityResult> {
    const writer = await admittedWriter(attemptId, attempt);
    if (writer === undefined) {
      return { outcome: compositionDenied, observations };
    }
    writer.tracker.restore(observations);
    const { outcome } = await writer.bindings.invoke(
      call.toolName,
      call.input,
      { effectKey: call.effectKey, signal },
    );
    return { outcome, observations: writer.tracker.snapshot() };
  }

  const activities: Implementations = {
    async bind({ attemptId }) {
      const { run } = runtime();
      const bound = committed(
        await ops.bindAttempt(db, deps, { attemptId, run }),
      );
      if (bound.kind === 'refused') {
        return bound;
      }
      const attempt = await requireOwned(attemptId);
      // Without a working set there is no mission, and retrying cannot make one.
      if (attempt.set_id === null) {
        return { kind: 'refused', reason: 'working_set_missing' };
      }
      // Erasure may have been marked since the attempt was bound.
      if (attempt.erasure_pending_at !== null) {
        return { kind: 'refused', reason: 'content-erased' };
      }
      const writer = await admittedWriter(attemptId, forNewWork(attempt));
      if (writer === undefined) {
        return { kind: 'refused', reason: 'manifest_mismatch' };
      }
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
      const found = await loadAttempt(attemptId);
      // Another Run's attempt is not this one's to end.
      if (found.bound !== null && found.bound !== found.executorRef) {
        return;
      }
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

    generateStep: ({ attemptId, request, try: tryNumber }, stepFacts) =>
      alive(runtime, async (signal) => {
        const attempt = forNewWork(await requireOwned(attemptId));
        const policy = requirePolicyForMode(deps.authority, attempt.transport);
        const invoker = deps.invokers[attempt.transport];
        if (!invoker) {
          throw new AuthorityDenied();
        }
        const writer = await admittedWriter(attemptId, attempt);
        if (writer === undefined) {
          return { kind: 'refused', code: compositionDenied.code };
        }
        return generateStep(
          {
            db,
            invoker,
            policy,
            custody: deps.custody,
            preview: deps.preview,
            ...(attempt.transport === 'live' &&
              deps.generationLookup !== undefined && {
                generationLookup: deps.generationLookup,
              }),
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
          stepFacts,
        );
      }),

    invokeTool: (input) =>
      alive(runtime, async (signal) => {
        const attempt = forNewWork(await requireOwned(input.attemptId));
        return callTool(attempt, input, signal);
      }),

    async seal(input) {
      const activity = runtime();
      const startedAt = Date.now();
      const { storyId, result } = await alive(runtime, async (signal) => {
        const attempt = forNewWork(await requireOwned(input.attemptId));
        const result = await abortingAt(
          sealCutoffAt(activity, startedAt, attempt.deadline),
          signal,
          (bounded) => callTool(attempt, input, bounded),
        );
        return { storyId: attempt.storyId, result };
      });
      if (result.outcome.kind === 'ok') {
        await hint(storyId);
      }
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
      const attempt = await requireOwned(attemptId);
      const closed = committed(
        await ops.closeAttempt(db, {
          attemptId,
          executorRef: attempt.executorRef,
          outcome,
        }),
      );
      // A refused close wrote nothing: retry rather than leave the operation open.
      if (closed.kind === 'close_refused') {
        throw new Error('close refused');
      }
      missions.delete(`${attempt.executorRef}|${attemptId}`);
      await hint(attempt.storyId);
      return closed;
    },

    async publish({ attemptId }) {
      const attempt = await requireOwned(attemptId);
      const published = await ops.publishAttempt(db, {
        attemptId,
        executorRef: attempt.executorRef,
      });
      if (
        published.kind === 'commit_unknown' ||
        published.kind === 'not_committed'
      ) {
        throw new Error('publication not committed');
      }
      if (published.kind === 'published') {
        await hint(attempt.storyId);
      }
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
      if (result.status === 'admitted' || result.status === 'blocked') {
        await hint(result.storyId);
      }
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

    reconcile: () => ops.reconcile(deps),
  };

  const report = (entry: ActivityReport): void => {
    try {
      deps.reportActivity?.(entry);
    } catch {
      // Diagnostics never change what the Activity does.
    }
  };

  const trace = (
    activity: keyof StoryPlayActivities,
    input: unknown,
    ended: Parameters<typeof activityTraceFrom>[2],
    startedAtMs: number,
    stepFacts: StepFacts | undefined,
  ): void => {
    try {
      const record = activityTraceFrom(
        activity,
        input,
        ended,
        { startedAtMs, endedAtMs: Date.now() },
        stepFacts,
      );
      if (record !== undefined) {
        deps.traceActivity?.(traceRecordOf(record));
      }
    } catch {
      // Tracing never changes what the Activity does.
    }
  };

  /** Reports, traces and runs one Activity; a result that cannot be read reports no detail. */
  const instrument =
    <I, R>(
      activity: keyof StoryPlayActivities,
      run: (input: I, stepFacts?: StepFacts) => Promise<R>,
      detail: ((result: R) => CompletedDetail) | undefined,
    ) =>
    async (input: I): Promise<R> => {
      const startedAt = performance.now();
      const startedAtMs = Date.now();
      const durationMs = () => Math.round(performance.now() - startedAt);
      // Only `generateStep` takes it.
      const stepFacts =
        activity === 'generateStep' ? createStepFacts() : undefined;
      report({ activity, event: 'started' });
      try {
        const result = await run(input, stepFacts);
        report({
          activity,
          event: 'completed',
          durationMs: durationMs(),
          ...detailOf(detail, result),
        });
        trace(
          activity,
          input,
          { kind: 'returned', result },
          startedAtMs,
          stepFacts,
        );
        return result;
      } catch (error) {
        const failure = sanitized(error);
        report(
          failure instanceof CancelledFailure
            ? { activity, event: 'cancelled', durationMs: durationMs() }
            : {
                activity,
                event: 'failed',
                durationMs: durationMs(),
                failureCode: failure.type,
              },
        );
        trace(
          activity,
          input,
          { kind: 'thrown', error: failure },
          startedAtMs,
          stepFacts,
        );
        throw failure;
      }
    };

  const detailOf = <R>(
    detail: ((result: R) => CompletedDetail) | undefined,
    result: R,
  ): CompletedDetail => {
    try {
      return detail?.(result) ?? {};
    } catch {
      return {};
    }
  };

  const reconciled = instrument(
    'reconcile',
    activities.reconcile,
    COMPLETED_DETAIL.reconcile,
  );
  return {
    bind: instrument('bind', activities.bind, COMPLETED_DETAIL.bind),
    abandon: instrument('abandon', activities.abandon, undefined),
    generateStep: instrument(
      'generateStep',
      activities.generateStep,
      undefined,
    ),
    invokeTool: instrument('invokeTool', activities.invokeTool, undefined),
    seal: instrument('seal', activities.seal, undefined),
    recoverStep: instrument('recoverStep', activities.recoverStep, undefined),
    releaseStep: instrument('releaseStep', activities.releaseStep, undefined),
    recordNotInvoked: instrument(
      'recordNotInvoked',
      activities.recordNotInvoked,
      undefined,
    ),
    closeFinance: instrument(
      'closeFinance',
      activities.closeFinance,
      COMPLETED_DETAIL.closeFinance,
    ),
    publish: instrument(
      'publish',
      activities.publish,
      COMPLETED_DETAIL.publish,
    ),
    admitOpening: instrument(
      'admitOpening',
      activities.admitOpening,
      COMPLETED_DETAIL.admitOpening,
    ),
    reconcile: async () => {
      await reconciled(undefined);
    },
  };
}
