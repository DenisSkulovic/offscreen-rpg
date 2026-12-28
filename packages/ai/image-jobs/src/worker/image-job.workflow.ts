// The image job's Workflow (IMJ-68, IMJ-91). This file is bundled for the Workflow sandbox:
// beside types it imports only Temporal's Workflow library (IMJ-73).
import { proxyActivities, sleep } from '@temporalio/workflow';
import type { ImageJobActivities } from './image-job.activities.js';

// Each Activity is one step of a job. A submit that is tried again asks for the prompt again and,
// once its transition to `sending` is recorded, sends nothing (IMJ-15).
const authorizing = proxyActivities<ImageJobActivities>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 5, initialInterval: '2 seconds' },
});
const submitting = proxyActivities<ImageJobActivities>({
  startToCloseTimeout: '3 minutes',
  retry: { maximumAttempts: 3, initialInterval: '5 seconds' },
});
const polling = proxyActivities<ImageJobActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 3, initialInterval: '1 second' },
});
const cancelling = proxyActivities<ImageJobActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 1 },
});
const finishing = proxyActivities<ImageJobActivities>({
  startToCloseTimeout: '5 minutes',
  retry: { maximumAttempts: 3, initialInterval: '2 seconds' },
});

/**
 * The image job's Activities in the order their answers name: authorize, submit once, poll on
 * durable timers, cancel past the deadline, then finish. Every answer says what comes next; the
 * rules are the job's (IMJ-24) and this holds none.
 * @public A consumer exports it from its own Workflows file under its own name.
 */
export async function imageJobWorkflow({
  jobId,
}: {
  readonly jobId: string;
}): Promise<void> {
  let step = await authorizing.imageJobAuthorize({ jobId });
  if (step.next === 'submit') {
    step = await submitting.imageJobSubmit({ jobId });
  }
  while (step.next === 'poll') {
    await sleep(step.pollMs);
    step = await polling.imageJobStatus({ jobId });
  }
  if (step.next === 'cancel') {
    step = await cancelling.imageJobCancel({ jobId });
  }
  if (step.next === 'finish') {
    await finishing.imageJobFinish({ jobId, end: step.end });
  }
}
