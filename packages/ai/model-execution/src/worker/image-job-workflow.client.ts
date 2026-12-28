// Declared for its specification tests; nothing is built.
import type { Client } from '@temporalio/client';

export class ImageJobWorkflowClient {
  constructor(
    readonly temporal: Pick<Client, 'workflow'>,
    readonly taskQueue: string,
    readonly workflowType: string,
  ) {}

  start(_job: {
    readonly workflowId: string;
    readonly jobId: string;
  }): Promise<void> {
    return Promise.reject(new Error('not built'));
  }
}
