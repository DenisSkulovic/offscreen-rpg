// How a failed Activity ends (WRK-13, WRK-39). The caller passes the time.
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';
import type { UnitEnd } from '../observation/unit.types.js';

type ActivityContext = Parameters<ActivityInterceptorsFactory>[0];
type ActivityInfo = ActivityContext['info'];
type CancellationDetails = ActivityContext['cancellationDetails'];

/**
 * The failure type Temporal records for the error, as a retry policy names it. The SDK reports a
 * reset, a pause or a drain as retryable failures of fixed types.
 */
function failureType(
  error: unknown,
  details: CancellationDetails,
): string | undefined {
  if (details?.reset) {
    return 'ActivityReset';
  }
  if (details?.paused) {
    return 'ActivityPause';
  }
  if (details?.workerShutdown) {
    return 'WorkerShutdown';
  }
  if (error instanceof ApplicationFailure) {
    return error.type ?? undefined;
  }
  return error instanceof Error ? error.name : undefined;
}

/** Milliseconds, as the SDK decodes the policy's durations; the server's default otherwise. */
const msOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && value > 0 ? value : fallback;

/**
 * Whether the next attempt could not start before the schedule-to-close deadline, which ends the
 * retries as the server computes it: the backoff grows by the coefficient up to its maximum.
 */
function pastDeadline(info: ActivityInfo, now: number): boolean {
  if (info.scheduleToCloseTimeoutMs <= 0) {
    return false;
  }
  const policy = info.retryPolicy;
  const initial = msOr(policy?.initialInterval, 1_000);
  const backoff = Math.min(
    initial * (policy?.backoffCoefficient ?? 2) ** (info.attempt - 1),
    msOr(policy?.maximumInterval, 100 * initial),
  );
  return (
    now + backoff > info.scheduledTimestampMs + info.scheduleToCloseTimeoutMs
  );
}

/** The last attempt the policy allows, or no time left for another before the deadline. */
function retriesExhausted(info: ActivityInfo, now: number): boolean {
  const maximum = info.retryPolicy?.maximumAttempts ?? 0;
  return (maximum > 0 && info.attempt >= maximum) || pastDeadline(info, now);
}

/**
 * Whether Temporal will not offer a failed Activity again: a non-retryable failure, a failure type
 * the retry policy lists, the last attempt the policy allows, or a next attempt that could not
 * start before the schedule-to-close deadline.
 */
function isTerminal(
  error: unknown,
  details: CancellationDetails,
  info: ActivityInfo,
  now: number,
): boolean {
  if (error instanceof ApplicationFailure && error.nonRetryable) {
    return true;
  }
  const type = failureType(error, details);
  const policy = info.retryPolicy;
  if (type !== undefined && policy?.nonRetryableErrorTypes?.includes(type)) {
    return true;
  }
  return retriesExhausted(info, now);
}

/** As the SDK decides: only a requested cancellation that the Activity honoured ends it cancelled. */
function isCancelled(error: unknown, details: CancellationDetails): boolean {
  const honoured =
    error instanceof CancelledFailure ||
    (error instanceof Error && error.name === 'AbortError');
  return (
    honoured &&
    details?.cancelRequested === true &&
    !details.reset &&
    !details.paused
  );
}

/** WRK-92: a failure that says itself that nothing is wrong, and that will be offered again. */
function isDeferred(error: unknown): boolean {
  return error instanceof ApplicationFailure && error.category === 'BENIGN';
}

export function decideActivityEnd(
  error: unknown,
  { info, cancellationDetails: details }: ActivityContext,
  now: number,
): UnitEnd {
  if (isCancelled(error, details)) {
    return { outcome: 'cancelled', drainStopped: false };
  }
  const offeredAgain = isDeferred(error) ? 'deferred' : 'retried';
  return {
    outcome: isTerminal(error, details, info, now)
      ? 'dead_lettered'
      : offeredAgain,
    drainStopped: details?.workerShutdown === true,
  };
}
