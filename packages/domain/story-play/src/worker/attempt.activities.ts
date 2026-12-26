import { Context } from '@temporalio/activity';
import type {
  AttemptEnd,
  WritePassageService,
} from '../writing/write-passage.service.js';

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
      // Heartbeats carry the Workflow's cancellation to the signal below. Six to the limit that
      // the Workflow set (SP-260); without a limit, Temporal wants none.
      const { heartbeatTimeoutMs } = context.info;
      const beat =
        heartbeatTimeoutMs === undefined
          ? undefined
          : setInterval(() => {
              context.heartbeat();
            }, heartbeatTimeoutMs / 6);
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
