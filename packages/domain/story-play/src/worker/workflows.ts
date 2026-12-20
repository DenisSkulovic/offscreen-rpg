// The attempt's Workflow (SP-50, SP-80). It holds no state of its own: the database says what
// happened, so every end other than a cancellation simply returns and leaves the rest to
// recovery. This file is bundled for the Workflow sandbox: it imports Temporal and types only.
import {
  ActivityCancellationType,
  isCancellation,
  patched,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import type { AttemptActivities } from './activities.js';
import type { IllustrationActivities } from '../illustrations/activities.js';
import type { IllustrationEnd } from '../illustrations/job.js';
import type { RecoveryActivities } from './recovery.js';

/** The ceiling of one paid activity; the turn stops itself at its own deadline well before. */
const RUN_TIMEOUT = '30 minutes';
const HEARTBEAT_TIMEOUT = '30 seconds';

/** SP-80: a pending publication is tried again with backoff until this run timeout. */
const PUBLISH_FIRST_DELAY_MS = 1_000;
const PUBLISH_MAX_DELAY_MS = 30_000;
const PUBLISH_RUN_TIMEOUT_MS = 10 * 60_000;

// One try: a rerun replays from the recorded calls and tool rows, and recovery decides what
// an unknown outcome was. Cancelling the Workflow reaches the activity's signal.
const paid = proxyActivities<AttemptActivities>({
  startToCloseTimeout: RUN_TIMEOUT,
  heartbeatTimeout: HEARTBEAT_TIMEOUT,
  // SP-50: a lost Worker is retried in the same run, which replays from the recorded calls and
  // tool rows under the same execution; a send is never repeated without proven release (SP-67).
  retry: { maximumAttempts: 3, initialInterval: '5 seconds' },
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});
const publication = proxyActivities<AttemptActivities>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 1 },
});

/** Runs one attempt: begin, the turn and a first publication, then publication with backoff. */
export async function storyAttemptWorkflow({
  attemptId,
}: {
  readonly attemptId: string;
}): Promise<void> {
  try {
    const end = await paid.attemptRun({ attemptId });
    if (end.state !== 'left') {
      return;
    }
    const until = Date.now() + PUBLISH_RUN_TIMEOUT_MS;
    let delay = PUBLISH_FIRST_DELAY_MS;
    while (Date.now() < until) {
      await sleep(delay);
      delay = Math.min(delay * 2, PUBLISH_MAX_DELAY_MS);
      const outcome = await publication
        .attemptPublish({ attemptId })
        .catch((error: unknown) => {
          if (isCancellation(error)) {
            throw error;
          }
          return { state: 'pending' } as const;
        });
      if (outcome.state !== 'pending') {
        return;
      }
    }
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

/** SP-214, SP-215: authorize, submit once, poll on durable timers, then settle, store and publish. */
export async function storyIllustrationWorkflow({
  illustrationId,
}: {
  readonly illustrationId: string;
}): Promise<void> {
  const authorized = await authorizing.illustrationAuthorize({
    illustrationId,
  });
  const submitted =
    authorized.next === 'submit'
      ? await submitting.illustrationSubmit({ illustrationId })
      : authorized;
  if (submitted.next !== 'poll') {
    return;
  }
  // SP-220: the job's time is up when its record says; each status read checks it, and this
  // bound only stops a loop whose reads keep failing.
  let end: IllustrationEnd = { kind: 'timeout' };
  while (Date.now() < submitted.untilMs) {
    await sleep(submitted.pollMs);
    const status = await polling.illustrationStatus({ illustrationId });
    if (status.kind !== 'waiting') {
      end = status;
      break;
    }
  }
  if (end.kind === 'timeout' && patched('illustration-deadline-cancel')) {
    // SP-220: a queued job is not left to run and bill; the hold stays whatever this answers.
    await cancelling
      .illustrationCancel({ illustrationId })
      .catch((error: unknown) => {
        if (isCancellation(error)) {
          throw error;
        }
      });
  }
  await finishing.illustrationFinish({ illustrationId, end });
}
