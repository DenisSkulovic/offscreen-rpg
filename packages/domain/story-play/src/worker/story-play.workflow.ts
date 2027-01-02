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
} from '@temporalio/workflow';
import {
  DEFAULT_RECOVERY_LIMITS,
  LONGEST_STEP_TRY_MS,
} from '../writing/recovery/recovery.rules.js';
import { StorytellerTurnService } from '../writing/turn/storyteller-turn.service.js';
import type { AttemptActivities } from './attempt.activities.js';
import type { RecoveryActivities } from './recovery.activities.js';

const HEARTBEAT_TIMEOUT = '30 seconds';
/** SP-466: a further step of a begun attempt goes before the first step of a new one. */
const BEGUN_PRIORITY = { priorityKey: 2 };

/**
 * One step of an attempt: its longest try, and its tries, whose waits of 75 seconds together span a
 * database away for a minute (SP-258, SP-259, SP-260, SP-348). A cancelled
 * execution waits for it (SP-261), and a payload that is gone for good is not tried again (SP-263).
 */
function attemptStep(
  startToCloseTimeout: '2 minutes' | '5 minutes' | typeof LONGEST_STEP_TRY_MS,
  {
    activityId,
    begun = true,
  }: { readonly activityId?: string; readonly begun?: boolean } = {},
) {
  return proxyActivities<AttemptActivities>({
    ...(activityId !== undefined && { activityId }),
    // The preparation takes the priority of the start; the key is inherited in every step.
    ...(begun && { priority: BEGUN_PRIORITY }),
    startToCloseTimeout,
    heartbeatTimeout: HEARTBEAT_TIMEOUT,
    retry: {
      maximumAttempts: 5,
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
  const prepared = await attemptStep('2 minutes', {
    begun: false,
  }).attemptPrepare({ attemptId });
  if (prepared.kind === 'end') {
    return;
  }
  const { turn, instructionIds, scope, span } = prepared;
  const turns = new StorytellerTurnService(
    (ports) => createTurnService(ports),
    () => Date.now(),
  );
  // Each call is found in the history by its own identity (SP-264).
  const finished = await turns.conduct(turn, {
    generate: (request) =>
      attemptStep(LONGEST_STEP_TRY_MS, {
        activityId: request.stepId,
      }).attemptModelStep({
        attemptId,
        instructionIds,
        scope,
        span,
        request,
      }),
    invokeTool: (call, filesRead) =>
      attemptStep('2 minutes', {
        activityId: call.effectKey,
      }).attemptToolCall({
        attemptId,
        scope,
        span,
        call,
        filesRead,
      }),
    isCancelled: () => CancellationScope.current().consideredCancelled,
  });
  const { mode } = scope;
  await attemptStep('5 minutes').attemptFinish({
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

/**
 * SP-338: the image job's Workflow is that of image jobs, exported under the name that pending
 * jobs were started with, because a Worker role loads one file.
 */
export { imageJobWorkflow as storyIllustrationWorkflow } from '@offscreen/image-jobs/workflows';
