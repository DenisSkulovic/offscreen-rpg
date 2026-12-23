import type { WorkerOptions } from '@temporalio/worker';

/** What a compiled role gives the queue it runs on and the host. */
export interface HostedRole {
  activities: NonNullable<WorkerOptions['activities']>;
  dataConverter: NonNullable<WorkerOptions['dataConverter']>;
  workflowsPath: string;
  start: () => Promise<void>;
  checkReady: () => Promise<void> | void;
  close: () => Promise<void>;
}
