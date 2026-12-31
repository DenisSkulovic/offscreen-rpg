import {
  WorkflowExecutionAlreadyStartedError,
  type Client,
} from '@temporalio/client';
import { IMAGE_JOB_LIFETIME_MS } from '../image-job-policy.rules.js';

/** IMJ-71: a new job is taken after every step of what has begun. */
const NEW_WORK_PRIORITY_KEY = 3;

/** Temporal for an image job: the start of its Workflow, as one consumer's Worker registers it. */
export class ImageJobWorkflowClient {
  constructor(
    private readonly temporal: Pick<Client, 'workflow'>,
    private readonly taskQueue: string,
    private readonly workflowType: string,
  ) {}

  /**
   * IMJ-71, IMJ-72: the committed job row is the start intent. A Workflow running under the id
   * is the one wanted, and the job's own record guards a second submission (IMJ-15).
   */
  async start({
    workflowId,
    jobId,
    fairnessKey,
  }: {
    readonly workflowId: string;
    readonly jobId: string;
    /** Whose share of the task queue the job takes. */
    readonly fairnessKey?: string | undefined;
  }): Promise<void> {
    try {
      await this.temporal.workflow.start(this.workflowType, {
        workflowId,
        args: [{ jobId }],
        workflowRunTimeout: IMAGE_JOB_LIFETIME_MS,
        taskQueue: this.taskQueue,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        priority: {
          priorityKey: NEW_WORK_PRIORITY_KEY,
          ...(fairnessKey !== undefined && { fairnessKey }),
        },
      });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
    }
  }
}
