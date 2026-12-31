import type { WorkerOptions } from '@temporalio/worker';

/** What a compiled role registers with its task queue. */
export interface TaskQueueWorkload {
  activities: NonNullable<WorkerOptions['activities']>;
  dataConverter: NonNullable<WorkerOptions['dataConverter']>;
  workflowsPath: string;
}
