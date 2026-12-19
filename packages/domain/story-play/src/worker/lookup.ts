import type { Client } from '@temporalio/client';
import { WorkflowNotFoundError } from '@temporalio/client';
import type { RecoveryRun } from '../attempt/index.js';
import { storyAttemptWorkflowId } from './start.js';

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
): RecoveryRun['lookupExecution'] {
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
