import {
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
  WorkflowNotFoundError,
  type Client,
} from '@temporalio/client';
import type { ImageJobWorkflowClient } from '@offscreen/image-jobs/worker';
import type {
  IllustrationStart,
  StoryHost,
} from '../story/story-host.types.js';
import {
  ATTEMPT_RUN_TIMEOUT_MS,
  DEFAULT_RECOVERY_LIMITS,
} from '../writing/recovery/recovery.rules.js';
import type { RecoveryLimits } from '../writing/recovery/recovery.types.js';

import { storyAttemptWorkflowId } from './story-workflow.rules.js';

const RECOVERY_WORKFLOW_TYPE = 'storyRecoveryWorkflow';
export const STORY_RECOVERY_SCHEDULE_ID = 'story-play-recovery';

/** The Workflow's type and id: one Workflow per attempt, started at most once. */
const WORKFLOW_TYPE = 'storyAttemptWorkflow';

/** SP-466: the recovery pass is taken first, and a new attempt after every begun one. */
const RECOVERY_PRIORITY = { priorityKey: 1 };
const NEW_WORK_PRIORITY_KEY = 3;

type LookupExecution = NonNullable<StoryHost['lookupExecution']>;

/** Temporal for Story Play: starts its Workflows, looks an execution up and keeps the recovery schedule. */
export class StoryWorkflowClient {
  constructor(
    private readonly temporal: Pick<Client, 'workflow' | 'schedule'>,
    private readonly taskQueue: string,
    private readonly imageJobs: Pick<ImageJobWorkflowClient, 'start'>,
  ) {}

  /**
   * `StoryHost.startAttempt`. The committed attempt row is the start intent; a repeated start is
   * harmless, and a lost one is found by recovery.
   */
  async startAttempt(attemptId: string, actorId: string): Promise<void> {
    // A closed execution may start again (one that ended before it began the attempt, SP-110); the
    // attempt's own state decides what a run does, and a live execution is never started twice.
    await this.startOnce(WORKFLOW_TYPE, {
      workflowId: storyAttemptWorkflowId(attemptId),
      args: [{ attemptId }],
      workflowRunTimeout: ATTEMPT_RUN_TIMEOUT_MS,
      // Its Activities inherit the key (SP-467).
      priority: { priorityKey: NEW_WORK_PRIORITY_KEY, fairnessKey: actorId },
    });
  }

  /** `StoryHost.startIllustration`: the job's Workflow under the illustration's id (SP-338). */
  async startIllustration({
    illustrationId,
    jobId,
    actorId,
  }: IllustrationStart): Promise<void> {
    await this.imageJobs.start({
      workflowId: `illustration/${illustrationId}`,
      jobId,
      fairnessKey: actorId,
    });
  }

  /**
   * SP-111: the engine's answer about an attempt's execution (`<workflowId>/<runId>`). A run that
   * is closed has ended; one the engine does not know is `unknown`. For an attempt never bound, the
   * answer is about its Workflow id: none, or a closed one, means no execution will run it.
   * A failed lookup throws.
   */
  async lookupExecution({
    attemptId,
    executionRef,
  }: Parameters<LookupExecution>[0]): ReturnType<LookupExecution> {
    const [workflowId, runId] = this.splitReference(attemptId, executionRef);
    try {
      const { status } = await this.temporal.workflow
        .getHandle(workflowId, runId)
        .describe();
      return status.name === 'RUNNING' ? 'running' : 'ended';
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) {
        return executionRef === null ? 'ended' : 'unknown';
      }
      throw error;
    }
  }

  /**
   * Creates the recovery schedule, or brings an existing one to the wanted interval and run
   * timeout. A pass still running skips the next (overlap SKIP). Safe from every worker at start.
   */
  async keepRecoverySchedule(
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
        taskQueue: this.taskQueue,
        workflowRunTimeout: runTimeoutMs,
        args: [] as [],
        priority: RECOVERY_PRIORITY,
      },
      policies: { overlap: 'SKIP' as const },
    };
    const { schedule } = this.temporal;
    try {
      await schedule.create({
        scheduleId: STORY_RECOVERY_SCHEDULE_ID,
        ...wanted,
      });
    } catch (error) {
      if (!(error instanceof ScheduleAlreadyRunning)) {
        throw error;
      }
      await schedule
        .getHandle(STORY_RECOVERY_SCHEDULE_ID)
        .update((previous) => ({ ...previous, ...wanted }));
    }
  }

  /** An execution already running under the id is the one wanted. */
  private async startOnce(
    workflowType: string,
    options: {
      readonly workflowId: string;
      readonly args: unknown[];
      readonly workflowRunTimeout: number;
      readonly priority: {
        readonly priorityKey: number;
        readonly fairnessKey: string;
      };
    },
  ): Promise<void> {
    try {
      await this.temporal.workflow.start(workflowType, {
        ...options,
        taskQueue: this.taskQueue,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  }

  /** The Workflow id and run id an execution reference names; a reference without a run names no run. */
  private splitReference(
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
}
