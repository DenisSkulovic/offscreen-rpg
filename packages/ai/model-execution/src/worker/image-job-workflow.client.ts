import {
  WorkflowExecutionAlreadyStartedError,
  type Client,
} from '@temporalio/client';
import { IMAGE_JOB_LIFETIME_MS } from '../images/image-job-policy.rules.js';

/** Temporal for an image job: the start of its Workflow, as one consumer's Worker registers it. */
export class ImageJobWorkflowClient {
  constructor(
    private readonly temporal: Pick<Client, 'workflow'>,
    private readonly taskQueue: string,
    private readonly workflowType: string,
  ) {}

  /**
   * MEX-202, MEX-203: the committed job row is the start intent. A Workflow running under the id
   * is the one wanted, and the job's own record guards a second submission (MEX-35).
   */
  async start({
    workflowId,
    jobId,
  }: {
    readonly workflowId: string;
    readonly jobId: string;
  }): Promise<void> {
    try {
      await this.temporal.workflow.start(this.workflowType, {
        workflowId,
        args: [{ jobId }],
        workflowRunTimeout: IMAGE_JOB_LIFETIME_MS,
        taskQueue: this.taskQueue,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  }
}
