import { Context } from '@temporalio/activity';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { AuthorityDenied } from '@offscreen/stories';
import type { RunRef } from '@offscreen/usage/composition';
import type { ActivityFailureCode } from './types.js';

export interface ActivityRuntime {
  readonly run: RunRef;
  /** Temporal's own id of this Activity within the Run. */
  readonly activityId?: string;
  readonly signal: AbortSignal;
  /** The Activity's own timeouts, as Temporal's `Info` reports them. */
  readonly startToCloseTimeoutMs: number;
  readonly scheduledTimestampMs: number;
  /** Zero or not finite when the Activity has none. */
  readonly scheduleToCloseTimeoutMs: number;
  heartbeat(): void;
}

const HEARTBEAT_MS = 5_000;
/** A seal stops itself this long after it starts, at the latest. */
const SEAL_CUTOFF_MS = 90_000;
/** Time left between a seal's cutoff and the Activity timeout, to acknowledge and clean up. */
const SEAL_CLEANUP_MS = 30_000;

export function currentRuntime(): ActivityRuntime {
  const context = Context.current();
  const { namespace, workflowExecution } = context.info;
  const {
    startToCloseTimeoutMs,
    scheduledTimestampMs,
    scheduleToCloseTimeoutMs,
  } = context.info;
  if (!namespace || !workflowExecution)
    throw new Error('activity has no workflow execution');
  return {
    run: {
      namespace,
      workflowId: workflowExecution.workflowId,
      runId: workflowExecution.runId,
    },
    activityId: context.info.activityId,
    signal: context.cancellationSignal,
    startToCloseTimeoutMs,
    scheduledTimestampMs,
    scheduleToCloseTimeoutMs,
    heartbeat: () => context.heartbeat(),
  };
}

export function sanitized(
  error: unknown,
): CancelledFailure | (ApplicationFailure & { type: ActivityFailureCode }) {
  if (error instanceof CancelledFailure) return error;
  const type: ActivityFailureCode =
    error instanceof AuthorityDenied
      ? 'story_play_authority_denied'
      : 'story_play_activity_failed';
  return ApplicationFailure.create({
    type,
    message: type,
  }) as ApplicationFailure & { type: ActivityFailureCode };
}

/** The epoch time at which a seal that started at `startedAt` must stop. */
export function sealCutoffAt(
  activity: ActivityRuntime,
  startedAt: number,
  attemptDeadline: Date,
): number {
  const { scheduledTimestampMs, scheduleToCloseTimeoutMs } = activity;
  const budget = Math.min(
    SEAL_CUTOFF_MS,
    activity.startToCloseTimeoutMs - SEAL_CLEANUP_MS,
  );
  const limits = [startedAt + budget, attemptDeadline.getTime()];
  if (scheduleToCloseTimeoutMs > 0 && Number.isFinite(scheduleToCloseTimeoutMs))
    limits.push(scheduledTimestampMs + scheduleToCloseTimeoutMs);
  return Math.min(...limits);
}

/** Runs `body` with a signal that aborts on `signal` or at `cutoffAt`, whichever is first. */
export async function abortingAt<T>(
  cutoffAt: number,
  signal: AbortSignal,
  body: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const cutoff = new AbortController();
  const remaining = cutoffAt - Date.now();
  if (remaining <= 0) cutoff.abort();
  const timer = setTimeout(() => cutoff.abort(), Math.max(remaining, 0));
  try {
    return await body(AbortSignal.any([signal, cutoff.signal]));
  } finally {
    clearTimeout(timer);
  }
}

/** Heartbeats while `body` runs, so a cancellation reaches the signal. */
export async function alive<T>(
  runtime: () => ActivityRuntime,
  body: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const context = runtime();
  context.heartbeat();
  const timer = setInterval(() => context.heartbeat(), HEARTBEAT_MS);
  try {
    return await body(context.signal);
  } finally {
    clearInterval(timer);
  }
}
