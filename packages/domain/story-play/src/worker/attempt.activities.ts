import { Context } from '@temporalio/activity';
import type {
  AttemptEnd,
  WritePassageService,
} from '../writing/write-passage.service.js';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';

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
      return new ActivityHeartbeat(context).keepDuring(() =>
        passages.write({
          attemptId,
          executionRef: ref,
          signal: context.cancellationSignal,
        }),
      );
    },
  };
}
