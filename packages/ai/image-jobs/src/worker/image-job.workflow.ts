// The image job's Workflow (IMJ-68, IMJ-91). This file is bundled for the Workflow sandbox:
// beside types it imports only Temporal's Workflow library (IMJ-73).
import { proxyActivities, type ActivityOptions } from '@temporalio/workflow';
import type { ImageJobActivities } from './image-job.activities.js';

const HEARTBEAT_TIMEOUT = '30 seconds';
const RETRY: NonNullable<ActivityOptions['retry']> = {
  initialInterval: '5 seconds',
  nonRetryableErrorTypes: ['PayloadDecodeError', 'PayloadTooLargeError'],
};

// IMJ-68: what was ordered is waited for and finished before new work is begun.
const BEGUN_PRIORITY = { priorityKey: 2 };

// A try that is run again asks for the prompt again and, once its transition to `sending` is
// recorded, sends nothing (IMJ-15).
const { imageJobOrder } = proxyActivities<ImageJobActivities>({
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  startToCloseTimeout: '3 minutes',
  retry: { ...RETRY, maximumAttempts: 5 },
});
// Not ready is a failed try, and the steady pause between tries is the poll. Its end lies behind the
// job's deadline, at which the step itself answers.
const { imageJobWait } = proxyActivities<ImageJobActivities>({
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  priority: BEGUN_PRIORITY,
  startToCloseTimeout: '1 minute',
  scheduleToCloseTimeout: '15 minutes',
  retry: { ...RETRY, backoffCoefficient: 1 },
});
const { imageJobFinish } = proxyActivities<ImageJobActivities>({
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  priority: BEGUN_PRIORITY,
  startToCloseTimeout: '5 minutes',
  scheduleToCloseTimeout: '15 minutes',
  retry: { ...RETRY, maximumInterval: '1 minute' },
});

/**
 * The image job's steps in their order: order it, wait until the supplier is done, finish it. The
 * rules are the job's (IMJ-24) and this holds none.
 * @public A consumer exports it from its own Workflows file under its own name.
 */
export async function imageJobWorkflow({
  jobId,
}: {
  readonly jobId: string;
}): Promise<void> {
  const order = await imageJobOrder({ jobId });
  if (order.kind === 'ended') {
    return;
  }
  const end = await imageJobWait({ jobId });
  await imageJobFinish({ jobId, end });
}
