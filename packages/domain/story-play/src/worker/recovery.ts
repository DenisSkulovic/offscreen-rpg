import { Context } from '@temporalio/activity';
import { ScheduleAlreadyRunning, type Client } from '@temporalio/client';
import {
  createStoredImageServices,
  DISPOSAL_BUDGET_MS,
  type StoredImageServices,
  RECONCILIATION_BUDGET_MS,
} from '@offscreen/model-execution';
import { ILLUSTRATION_CONSUMER } from '../illustrations/hooks.js';
import {
  DEFAULT_RECOVERY_LIMITS,
  recoverAttempts,
  type RecoveryLimits,
  type RecoveryRun,
} from '../attempt/index.js';
import type { AttemptEndServices } from '../story-play.module.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';

const HEARTBEAT_MS = 5_000;
const RECOVERY_WORKFLOW_TYPE = 'storyRecoveryWorkflow';
export const STORY_RECOVERY_SCHEDULE_ID = 'story-play-recovery';

export interface RecoveryActivityDeps {
  readonly config: StoryPlayConfig;
  readonly attemptEnds: AttemptEndServices;
  readonly lookupExecution: RecoveryRun['lookupExecution'];
  readonly limits?: Partial<RecoveryLimits>;
}

export interface RecoveryActivities {
  /** One bounded pass (SP-110); the Workflow's timeout ends a pass that stalls (SP-114). */
  recoveryPass(): Promise<void>;
}

/**
 * SP-221: the jobs still pending are started again, oldest first up to the row limit. A running
 * Workflow is left alone and a lost start is made good; a restart sends nothing a second time
 * because the job's record guards the submission (SP-215).
 */
async function recoverIllustrations(
  deps: RecoveryActivityDeps,
  signal: AbortSignal,
): Promise<void> {
  const { illustrations } = deps.config;
  if (illustrations === undefined) {
    return;
  }
  const { imageJobs } = deps.attemptEnds.modelExecution;
  const pending = await imageJobs.listPending(
    ILLUSTRATION_CONSUMER,
    deps.limits?.rows ?? DEFAULT_RECOVERY_LIMITS.rows,
  );
  const errors: unknown[] = [];
  for (const { jobId, subject } of pending) {
    if (signal.aborted) {
      break;
    }
    try {
      await illustrations.startIllustration({
        illustrationId: subject,
        jobId,
      });
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, 'recovery of some illustrations failed');
  }
}

/** SP-218: disposed jobs' stored images and provider jobs are deleted, oldest first up to the row limit. */
async function disposeIllustrations(
  disposals: StoredImageServices['disposals'] | undefined,
  rows: number | undefined,
  signal: AbortSignal,
): Promise<void> {
  await disposals?.drain(
    {
      rows: rows ?? DEFAULT_RECOVERY_LIMITS.rows,
      budgetMs: DISPOSAL_BUDGET_MS,
    },
    signal,
  );
}

/** SP-221: estimated costs are corrected from the records of the suppliers the host gives. */
function correctCosts(
  { attemptEnds, limits }: RecoveryActivityDeps,
  signal: AbortSignal,
): Promise<void> {
  return attemptEnds.modelExecution.reconciliation.reconcileCosts(
    {
      rows: limits?.rows ?? DEFAULT_RECOVERY_LIMITS.rows,
      budgetMs: RECONCILIATION_BUDGET_MS,
    },
    signal,
  );
}

export function createRecoveryActivities(
  deps: RecoveryActivityDeps,
): RecoveryActivities {
  const { db, illustrations } = deps.config;
  const stored =
    illustrations && createStoredImageServices({ db, ...illustrations });
  return {
    async recoveryPass() {
      const context = Context.current();
      const beat = setInterval(() => {
        context.heartbeat();
      }, HEARTBEAT_MS);
      try {
        const signal = context.cancellationSignal;
        const passes = await Promise.allSettled([
          recoverAttempts({
            config: deps.config,
            attemptEnds: deps.attemptEnds,
            lookupExecution: deps.lookupExecution,
            startAttempt: (attemptId) => deps.config.startAttempt(attemptId),
            ...(deps.limits === undefined ? {} : { limits: deps.limits }),
            signal,
          }),
          recoverIllustrations(deps, signal),
          disposeIllustrations(stored?.disposals, deps.limits?.rows, signal),
          correctCosts(deps, signal),
        ]);
        const failed = passes.flatMap((pass) =>
          pass.status === 'rejected' ? [pass.reason as unknown] : [],
        );
        if (failed.length > 0) {
          throw new AggregateError(failed, 'a recovery pass failed in part');
        }
      } finally {
        clearInterval(beat);
      }
    },
  };
}

/**
 * Creates the recovery schedule, or brings an existing one to the wanted interval and run
 * timeout. A pass still running skips the next (overlap SKIP). Safe from every worker at start.
 */
export async function ensureRecoverySchedule(
  client: Pick<Client, 'schedule'>,
  taskQueue: string,
  limits: Partial<RecoveryLimits> = {},
): Promise<void> {
  const { intervalMs, runTimeoutMs } = {
    ...DEFAULT_RECOVERY_LIMITS,
    ...limits,
  };
  const wanted = {
    spec: { intervals: [{ every: intervalMs }] },
    action: {
      type: 'startWorkflow' as const,
      workflowType: RECOVERY_WORKFLOW_TYPE,
      workflowId: STORY_RECOVERY_SCHEDULE_ID,
      taskQueue,
      workflowRunTimeout: runTimeoutMs,
      args: [] as [],
    },
    policies: { overlap: 'SKIP' as const },
  };
  try {
    await client.schedule.create({
      scheduleId: STORY_RECOVERY_SCHEDULE_ID,
      ...wanted,
    });
  } catch (error) {
    if (!(error instanceof ScheduleAlreadyRunning)) {
      throw error;
    }
    await client.schedule
      .getHandle(STORY_RECOVERY_SCHEDULE_ID)
      .update((previous) => ({ ...previous, ...wanted }));
  }
}
