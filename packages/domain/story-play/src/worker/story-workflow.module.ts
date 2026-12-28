import type { Client } from '@temporalio/client';
import { ImageJobWorkflowClient } from '@offscreen/image-jobs/worker';
import { StoryWorkflowClient } from './story-workflow.client.js';

const ILLUSTRATION_WORKFLOW_TYPE = 'storyIllustrationWorkflow';

/** The Workflow client with the image job client of Image Jobs, both on the one task queue. */
export function createStoryWorkflowClient(
  temporal: Pick<Client, 'workflow' | 'schedule'>,
  taskQueue: string,
): StoryWorkflowClient {
  return new StoryWorkflowClient(
    temporal,
    taskQueue,
    new ImageJobWorkflowClient(temporal, taskQueue, ILLUSTRATION_WORKFLOW_TYPE),
  );
}
