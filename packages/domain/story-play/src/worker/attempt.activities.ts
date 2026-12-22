import { Context } from '@temporalio/activity';
import type {
  AttemptEnd,
  WritePassageService,
} from '../writing-a-passage/write-passage.service.js';

const HEARTBEAT_MS = 5_000;

export interface AttemptActivities {
  /** One attempt: begin, the turn, its publication. A rerun publishes what an earlier run sealed. */
  attemptRun(input: { attemptId: string }): Promise<AttemptEnd>;
}

/** The execution an attempt is bound to: this Workflow run, the same on every retry of it. */
function executionRef(): string {
  const { workflowExecution } = Context.current().info;
  if (workflowExecution === undefined) {
    throw new Error('the activity has no workflow execution');
  }
  return `${workflowExecution.workflowId}/${workflowExecution.runId}`;
}

export function createAttemptActivities(
  passages: Pick<WritePassageService, 'write'>,
): AttemptActivities {
  return {
    async attemptRun({ attemptId }) {
      const context = Context.current();
      const ref = executionRef();
      // Heartbeats carry the Workflow's cancellation to the signal below.
      const beat = setInterval(() => {
        context.heartbeat();
      }, HEARTBEAT_MS);
      try {
        return await passages.write({
          attemptId,
          executionRef: ref,
          signal: context.cancellationSignal,
        });
      } finally {
        clearInterval(beat);
      }
    },
  };
}
