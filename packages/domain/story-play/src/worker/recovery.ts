import { Context } from '@temporalio/activity';
import { ScheduleAlreadyRunning, type Client } from '@temporalio/client';
import {
  DEFAULT_RECOVERY_LIMITS,
  recoverAttempts,
  type RecoveryLimits,
  type RecoveryRun,
} from '../attempt/index.js';
import type { StoryPlayConfig } from '../commands/shared.js';

const HEARTBEAT_MS = 5_000;
const RECOVERY_WORKFLOW_TYPE = 'storyRecoveryWorkflow';
export const STORY_RECOVERY_SCHEDULE_ID = 'story-play-recovery';

export interface RecoveryActivityDeps {
  readonly config: StoryPlayConfig;
  readonly lookupExecution: RecoveryRun['lookupExecution'];
  readonly limits?: Partial<RecoveryLimits>;
}

export interface RecoveryActivities {
  /** One bounded pass (SP-110); the Workflow's timeout ends a pass that stalls (SP-114). */
  recoveryPass(): Promise<void>;
}

export function createRecoveryActivities(
  deps: RecoveryActivityDeps,
): RecoveryActivities {
  return {
    async recoveryPass() {
      const context = Context.current();
      const beat = setInterval(() => {
        context.heartbeat();
      }, HEARTBEAT_MS);
      try {
        await recoverAttempts({
          config: deps.config,
          lookupExecution: deps.lookupExecution,
          startAttempt: (attemptId) => deps.config.startAttempt(attemptId),
          ...(deps.limits === undefined ? {} : { limits: deps.limits }),
          signal: context.cancellationSignal,
        });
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
