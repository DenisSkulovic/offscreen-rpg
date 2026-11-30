/**
 * Fixed Activity coordinates and retry bounds for the story-execution fixture Workflow.
 * Workflow-safe: erased type imports only; no Node, DB or server runtime code.
 * The method signatures are the shared ABI (`Activities`); nothing is redeclared here.
 */
import type {
  ActivityName,
  Activities,
} from '@offscreen/story-execution/server';
import type { Duration } from '@temporalio/common';

export type ActivityContract = Activities;

/** Fixed Activity IDs; the registered Activity type equals the method name. */
export const ACTIVITY_IDS = Object.freeze({
  gate: 'fixture.gate.v1',
  prepare: 'fixture.prepare.v1',
  read: 'fixture.read.v1',
  stage: 'fixture.stage.v1',
  freezeTerminal: 'fixture.freezeTerminal.v1',
  buildBody: 'fixture.buildBody.v1',
  seal: 'fixture.seal.v1',
  saveResult: 'fixture.saveResult.v1',
  publish: 'fixture.publish.v1',
} as const satisfies Readonly<Record<ActivityName, string>>);

export type ActivityBounds = Readonly<{
  startToCloseTimeout: Duration;
  scheduleToCloseTimeout: Duration;
  retry: Readonly<{
    initialInterval: Duration;
    maximumInterval: Duration;
    maximumAttempts: number;
  }>;
}>;

/** RECOVERY: gate 5s start-to-close, 120s schedule-to-close, 1s..5s, at most 30 attempts. */
export const GATE_BOUNDS: ActivityBounds = Object.freeze({
  startToCloseTimeout: '5s',
  scheduleToCloseTimeout: '120s',
  retry: Object.freeze({
    initialInterval: '1s',
    maximumInterval: '5s',
    maximumAttempts: 30,
  }),
});

/** CONTRACT section 4: 10s start-to-close, 45s schedule-to-close, 3 attempts, 1s..5s. */
export const STEP_BOUNDS: ActivityBounds = Object.freeze({
  startToCloseTimeout: '10s',
  scheduleToCloseTimeout: '45s',
  retry: Object.freeze({
    initialInterval: '1s',
    maximumInterval: '5s',
    maximumAttempts: 3,
  }),
});

export function boundsFor(name: ActivityName): ActivityBounds {
  return name === 'gate' ? GATE_BOUNDS : STEP_BOUNDS;
}

/** Prefix of the application-failure type written by the Activity wrapper (`D6:<reason>`). */
export const FAILURE_TYPE_PREFIX = 'D6:';

/** The only classified refusals that may freeze a non-success terminal, with their status. */
export const CLASSIFIED_TERMINAL = Object.freeze({
  'D6:denied': 'denied',
  'D6:invalid-result': 'failed',
  'D6:limit-reached': 'limit-reached',
  'D6:owner-uncertain': 'uncertain',
} as const);
