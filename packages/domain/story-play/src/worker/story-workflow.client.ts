// Temporal for Story Play: what starts the Workflows, looks an execution up and keeps the recovery
// schedule.
import {
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
  WorkflowNotFoundError,
  type Client,
} from '@temporalio/client';
import { IMAGE_JOB_LIFETIME_MS } from '@offscreen/model-execution';
import type {
  IllustrationStart,
  StoryHost,
} from '../story/story-host.types.js';
import {
  ATTEMPT_RUN_TIMEOUT_MS,
  DEFAULT_RECOVERY_LIMITS,
} from '../writing/recovery/recovery.rules.js';
import type { RecoveryLimits } from '../writing/recovery/recovery.types.js';

const RECOVERY_WORKFLOW_TYPE = 'storyRecoveryWorkflow';
export const STORY_RECOVERY_SCHEDULE_ID = 'story-play-recovery';

/** The Workflow's type and id: one Workflow per attempt, started at most once. */
const WORKFLOW_TYPE = 'storyAttemptWorkflow';
export const storyAttemptWorkflowId = (attemptId: string): string =>
  `story-attempt-${attemptId}`;

/**
 * `StoryHost.startAttempt` over Temporal. The committed attempt row is the start intent;
 * a repeated start is harmless, and a lost one is found by recovery.
 */
export function startAttemptWith(
  client: Pick<Client, 'workflow'>,
  taskQueue: string,
): (attemptId: string) => Promise<void> {
  return async (attemptId) => {
    try {
      await client.workflow.start(WORKFLOW_TYPE, {
        workflowId: storyAttemptWorkflowId(attemptId),
        taskQueue,
        args: [{ attemptId }],
        workflowRunTimeout: ATTEMPT_RUN_TIMEOUT_MS,
        // A closed execution may start again (one that ended before it began the attempt, SP-110); the
        // attempt's own state decides what a run does, and a live execution is never started twice.
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  };
}

const ILLUSTRATION_WORKFLOW_TYPE = 'storyIllustrationWorkflow';

/**
 * `StoryHost.startIllustration` over Temporal. The committed job row is the
 * start intent; a repeated start finds the job's own submission guard and sends nothing twice
 * (SP-215).
 */
export function startIllustrationWith(
  client: Pick<Client, 'workflow'>,
  taskQueue: string,
): (job: IllustrationStart) => Promise<void> {
  return async ({ illustrationId, jobId }) => {
    try {
      await client.workflow.start(ILLUSTRATION_WORKFLOW_TYPE, {
        workflowId: `illustration/${illustrationId}`,
        taskQueue,
        args: [{ jobId }],
        workflowRunTimeout: IMAGE_JOB_LIFETIME_MS,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  };
}

/** The Workflow id and run id an execution reference names; a reference without a run names no run. */
function parts(
  attemptId: string,
  executionRef: string | null,
): readonly [string, string | undefined] {
  if (executionRef === null) {
    return [storyAttemptWorkflowId(attemptId), undefined];
  }
  const slash = executionRef.indexOf('/');
  return slash < 0
    ? [executionRef, undefined]
    : [executionRef.slice(0, slash), executionRef.slice(slash + 1)];
}

/**
 * SP-111: the engine's answer about an attempt's execution (`<workflowId>/<runId>`). A run that
 * is closed has ended; one the engine does not know is `unknown`. For an attempt never bound, the
 * answer is about its Workflow id: none, or a closed one, means no execution will run it.
 * A failed lookup throws.
 */
export function lookupExecutionWith(
  client: Pick<Client, 'workflow'>,
): NonNullable<StoryHost['lookupExecution']> {
  return async ({ attemptId, executionRef }) => {
    const [workflowId, runId] = parts(attemptId, executionRef);
    try {
      const { status } = await client.workflow
        .getHandle(workflowId, runId)
        .describe();
      return status.name === 'RUNNING' ? 'running' : 'ended';
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) {
        return executionRef === null ? 'ended' : 'unknown';
      }
      throw error;
    }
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
