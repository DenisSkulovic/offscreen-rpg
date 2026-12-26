// The attempt's Workflow (SP-50, SP-80). It holds no state of its own: the database says what
// happened, so every end other than a cancellation simply returns and leaves the rest to
// recovery. This file is bundled for the Workflow sandbox: it imports Temporal and types only.
import {
  ActivityCancellationType,
  isCancellation,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import type { AttemptActivities } from './attempt.activities.js';
import type { IllustrationActivities } from './illustration.activities.js';
import type { RecoveryActivities } from './recovery.activities.js';

/**
 * The longest try of the paid activity. The execution's own limit is lower (SP-262) and ends a try
 * first; the turn stops itself at its deadline well before both.
 */
const RUN_TIMEOUT = '30 minutes';
const HEARTBEAT_TIMEOUT = '30 seconds';

// A rerun replays from the recorded calls and tool rows, and publishes what an earlier try sealed
// (SP-82). Cancelling the Workflow reaches the activity's signal.
const paid = proxyActivities<AttemptActivities>({
  startToCloseTimeout: RUN_TIMEOUT,
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  // SP-50: a lost Worker is retried in the same run, which replays from the recorded calls and
  // tool rows under the same execution; a send is never repeated without proven release (SP-67).
  retry: { maximumAttempts: 3, initialInterval: '5 seconds' },
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});

/** Runs one attempt: begin, the turn and its publication, in one Activity. */
export async function storyAttemptWorkflow({
  attemptId,
}: {
  readonly attemptId: string;
}): Promise<void> {
  try {
    await paid.attemptRun({ attemptId });
  } catch (error) {
    // Any other end is left to recovery, which reads the database.
    if (isCancellation(error)) {
      throw error;
    }
  }
}

const recovery = proxyActivities<RecoveryActivities>({
  startToCloseTimeout: '10 minutes',
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  retry: { maximumAttempts: 1 },
});

/**
 * One recovery pass (SP-110). The schedule's run timeout ends a pass that stalls (SP-114); a
 * failed pass is simply followed by the next, because the database decides what is left to do.
 */
export async function storyRecoveryWorkflow(): Promise<void> {
  await recovery.recoveryPass();
}

// Each Activity is one transaction or one provider call. A submit is never retried: a rerun
// finds its recorded transition and sends nothing (SP-215).
const authorizing = proxyActivities<IllustrationActivities>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 5, initialInterval: '2 seconds' },
});
const submitting = proxyActivities<IllustrationActivities>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 1 },
});
const polling = proxyActivities<IllustrationActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 3, initialInterval: '1 second' },
});
const cancelling = proxyActivities<IllustrationActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 1 },
});
const finishing = proxyActivities<IllustrationActivities>({
  startToCloseTimeout: '5 minutes',
  retry: { maximumAttempts: 3, initialInterval: '2 seconds' },
});

/**
 * SP-214: the image job's Activities in the order their answers name: authorize, submit once,
 * poll on durable timers, cancel past the deadline, then finish. Every answer says what comes
 * next; the rules are the job's (MEX-38) and this holds none.
 */
export async function storyIllustrationWorkflow({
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
