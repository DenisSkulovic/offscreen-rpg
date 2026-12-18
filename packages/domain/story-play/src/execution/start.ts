import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import type { Duration } from '@temporalio/common';
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import type { CommandResult } from '../commands/run-command.js';
import type { LaunchResult } from '../commands/launch.js';

/*
 * Starting the attempt Workflow (DUR §6). The committed attempt row is the start intent;
 * `bind` records that it started. Workflows are named by type, so nothing here loads them.
 */

export const ATTEMPT_WORKFLOW_TYPE = 'attemptWorkflow';
export const attemptWorkflowId = (attemptId: string): string =>
  `story-play-attempt-${attemptId}`;

/** How long a request waits for Temporal before it leaves the start to the reconciler. */
const REQUEST_START_DEADLINE_MS = 5_000;

/** What story play uses of the Temporal Client; the real `Client` satisfies it. */
export interface TemporalClient {
  readonly options: { readonly namespace: string };
  withDeadline<T>(deadline: number, run: () => Promise<T>): Promise<T>;
  readonly workflow: {
    start(
      workflowType: string,
      options: {
        readonly workflowId: string;
        readonly taskQueue: string;
        readonly args: [{ readonly attemptId: string }];
        readonly workflowRunTimeout: Duration;
        readonly workflowIdReusePolicy: 'REJECT_DUPLICATE';
      },
    ): Promise<unknown>;
    getHandle(
      workflowId: string,
      runId?: string,
    ): {
      describe(): Promise<{
        readonly type: string;
        readonly workflowId: string;
        readonly status: { readonly name: string };
      }>;
      cancel(): Promise<unknown>;
    };
  };
  readonly workflowService: {
    deleteWorkflowExecution(request: {
      readonly namespace: string;
      readonly workflowExecution: { readonly workflowId: string };
    }): Promise<unknown>;
  };
}

export interface AttemptStartDeps {
  /** Carries the namespace and the payload data converter. */
  readonly client: TemporalClient;
  readonly db: Db;
  readonly taskQueue: string;
}

export type StartOutcome =
  | 'started'
  | 'already_started'
  /** Not a running, funded, unstarted attempt; nothing was asked of Temporal. */
  | 'not_pending';

/**
 * Starts one pending attempt. Repeating it is safe: the workflow id is the attempt's and
 * duplicates are rejected, open or closed. It writes nothing.
 */
export async function startAttempt(
  deps: AttemptStartDeps,
  attemptId: string,
): Promise<StartOutcome> {
  // A closed execution leaves Temporal after retention, so the row is checked first.
  const { rows } = await deps.db.execute(sql`
    select 1 from story_play_attempt
    where id = ${attemptId} and status = 'running' and start_state = 'pending'
      and usage_operation_id is not null`);
  if (rows.length === 0) {
    return 'not_pending';
  }

  const workflowId = attemptWorkflowId(attemptId);
  try {
    await deps.client.workflow.start(ATTEMPT_WORKFLOW_TYPE, {
      workflowId,
      taskQueue: deps.taskQueue,
      args: [{ attemptId }],
      workflowRunTimeout: '24 hours',
      workflowIdReusePolicy: 'REJECT_DUPLICATE',
    });
    return 'started';
  } catch (error) {
    if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
      throw error;
    }
    const existing = await deps.client.workflow
      .getHandle(workflowId)
      .describe();
    if (
      existing.type !== ATTEMPT_WORKFLOW_TYPE ||
      existing.workflowId !== workflowId
    ) {
      throw error;
    }
    return 'already_started';
  }
}

export interface StartAdmittedDeps extends AttemptStartDeps {
  /** Receives the failure that was swallowed. Must not throw. */
  readonly log: (message: string, error: unknown) => void;
}

/**
 * The one call a controller makes after an admission. For an `admitted` or `replayed`
 * receipt whose attempt is still pending it starts the Workflow once; every other receipt
 * does nothing. It never rejects: the reconciler starts what stayed pending.
 */
export async function startAdmitted(
  receipt: LaunchResult | CommandResult,
  deps: StartAdmittedDeps,
): Promise<void> {
  if (receipt.status !== 'admitted' && receipt.status !== 'replayed') {
    return;
  }
  try {
    // Null for a prepared opening, which has nothing to run.
    const { attemptId } = receipt;
    if (attemptId === null) {
      return;
    }
    await deps.client.withDeadline(Date.now() + REQUEST_START_DEADLINE_MS, () =>
      startAttempt(deps, attemptId),
    );
  } catch (error) {
    deps.log('story play attempt start failed; left to the reconciler', error);
  }
}
