// The attempt's Workflow (SP-50, SP-80, SP-242): it prepares the attempt, conducts the
// Storyteller's turn over an Activity for each model call and tool call, and finishes it. The
// database says what happened, so a step that fails for good ends the execution as failed and
// leaves the attempt to recovery, and a cancelled execution takes no further step (SP-246, SP-247).
// This file is bundled for the Workflow sandbox: beside Temporal it imports only what loads there.
import { createTurnService } from '@offscreen/agents/turn';
import {
  ActivityCancellationType,
  CancellationScope,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import {
  DEFAULT_RECOVERY_LIMITS,
  LONGEST_STEP_TRY_MS,
} from '../writing/recovery/recovery.rules.js';
import { StorytellerTurnService } from '../writing/turn/storyteller-turn.service.js';
import type { AttemptActivities } from './attempt.activities.js';
import type { IllustrationActivities } from './illustration.activities.js';
import type { RecoveryActivities } from './recovery.activities.js';

const HEARTBEAT_TIMEOUT = '30 seconds';

/**
 * One step of an attempt: its longest try and its tries (SP-258, SP-259, SP-260). A cancelled
 * execution waits for it (SP-261), and a payload that is gone for good is not tried again (SP-263).
 */
function attemptStep(
  startToCloseTimeout: '2 minutes' | '5 minutes' | typeof LONGEST_STEP_TRY_MS,
  maximumAttempts: number,
  activityId?: string,
) {
  return proxyActivities<AttemptActivities>({
    ...(activityId !== undefined && { activityId }),
    startToCloseTimeout,
    heartbeatTimeout: HEARTBEAT_TIMEOUT,
    retry: {
      maximumAttempts,
      initialInterval: '5 seconds',
      backoffCoefficient: 2,
      nonRetryableErrorTypes: ['PayloadDecodeError', 'PayloadTooLargeError'],
    },
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  });
}

/** Runs one attempt: its beginning, its turn and its end. */
export async function storyAttemptWorkflow({
  attemptId,
}: {
  readonly attemptId: string;
}): Promise<void> {
  const prepared = await attemptStep('2 minutes', 5).attemptPrepare({
    attemptId,
  });
  if (prepared.kind === 'end') {
    return;
  }
  const { turn, scope, span } = prepared;
  const turns = new StorytellerTurnService(
    (ports) => createTurnService(ports),
    () => Date.now(),
  );
  // Each call is found in the history by its own identity (SP-264).
  const finished = await turns.conduct(turn, {
    generate: (request) =>
      attemptStep(LONGEST_STEP_TRY_MS, 3, request.stepId).attemptModelStep({
        attemptId,
        scope,
        span,
        request,
      }),
    invokeTool: (call, filesRead) =>
      attemptStep('2 minutes', 3, call.effectKey).attemptToolCall({
        attemptId,
        scope,
        span,
        call,
        filesRead,
      }),
    isCancelled: () => CancellationScope.current().consideredCancelled,
  });
  const { mode } = scope;
  await attemptStep('5 minutes', 5).attemptFinish({
    attemptId,
    mode,
    span,
    finished,
  });
}

const recovery = proxyActivities<RecoveryActivities>({
  startToCloseTimeout: DEFAULT_RECOVERY_LIMITS.runTimeoutMs,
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
