// Specification: the Workflow client as an application builds it (SP-338).
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import {
  Client,
  Connection,
  WorkflowExecutionAlreadyStartedError,
} from '@temporalio/client';
import { z } from 'zod';
import { createStoryWorkflowClient } from './story-workflow.module.js';

const startOptions = z.object({
  workflowId: z.string(),
  taskQueue: z.string(),
  args: z.array(z.unknown()),
});

/** Over a Temporal client that never connects; the starts it is asked for are recorded. */
function clientOver(refusal?: Error) {
  const starts: unknown[][] = [];
  const client = new Client({ connection: Connection.lazy() });
  const handleOf = client.workflow.getHandle.bind(client.workflow);
  vi.spyOn(client.workflow, 'start').mockImplementation((type, options) => {
    starts.push([type, options]);
    return refusal === undefined
      ? Promise.resolve({
          ...handleOf(options.workflowId),
          firstExecutionRunId: 'run-1',
          eagerlyStarted: false,
        })
      : Promise.reject(refusal);
  });
  return { starts, workflows: createStoryWorkflowClient(client, 'queue') };
}

const illustration = {
  illustrationId: 'i1',
  jobId: 'j1',
  actorId: 'actor-1',
};

it('SP-338 an illustration is one Workflow under its own id, given its job', async () => {
  const { starts, workflows } = clientOver();
  await workflows.startIllustration(illustration);
  const [[type, options] = []] = starts;
  assert.equal(type, 'storyIllustrationWorkflow');
  assert.deepEqual(startOptions.parse(options), {
    workflowId: 'illustration/i1',
    taskQueue: 'queue',
    args: [{ jobId: 'j1' }],
  });
});

it('SP-338 a repeated start of an illustration is harmless', async () => {
  const running = new WorkflowExecutionAlreadyStartedError(
    'started',
    'id',
    'type',
  );
  await clientOver(running).workflows.startIllustration(illustration);
});
