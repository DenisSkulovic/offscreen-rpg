import type { Client } from '@temporalio/client';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { ATTEMPT_RUN_TIMEOUT_MS } from '../attempt/index.js';
import { ILLUSTRATION_DEADLINE_MS } from '../illustration.js';

/** The Workflow's type and id: one Workflow per attempt, started at most once. */
const WORKFLOW_TYPE = 'storyAttemptWorkflow';
export const storyAttemptWorkflowId = (attemptId: string): string =>
  `story-attempt-${attemptId}`;

/**
 * `StoryPlayConfig.startAttempt` over Temporal. The committed attempt row is the start intent;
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
        // A closed execution may start again (a held attempt resumes, SP-110); the attempt's own state
        // decides what a run does, and a live execution is never started twice.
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
export const storyIllustrationWorkflowId = (illustrationId: string): string =>
  `illustration/${illustrationId}`;

/**
 * `StoryPlayConfig.illustrations.startIllustration` over Temporal. The committed illustration
 * row is the start intent; a repeated start finds the record's own submission guard and sends
 * nothing twice (SP-213).
 */
export function startIllustrationWith(
  client: Pick<Client, 'workflow'>,
  taskQueue: string,
): (illustrationId: string) => Promise<void> {
  return async (illustrationId) => {
    try {
      await client.workflow.start(ILLUSTRATION_WORKFLOW_TYPE, {
        workflowId: storyIllustrationWorkflowId(illustrationId),
        taskQueue,
        args: [{ illustrationId }],
        workflowRunTimeout: 2 * ILLUSTRATION_DEADLINE_MS,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  };
}
