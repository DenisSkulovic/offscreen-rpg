// A Temporal Activity as a unit of the host: its identity, the trace it carries and how its
// failure ends (WRK-13, WRK-38, WRK-39, WRK-42).
import { propagation, ROOT_CONTEXT, type Context } from '@opentelemetry/api';
import {
  ApplicationFailure,
  CancelledFailure,
  defaultPayloadConverter,
  type Headers,
} from '@temporalio/common';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';
import { unitObserver, type ReportUnit, type UnitEnd } from '../units.js';

type ActivityContext = Parameters<ActivityInterceptorsFactory>[0];
type ActivityInfo = ActivityContext['info'];

// The header Temporal's OpenTelemetry interceptors carry trace context in.
const TRACE_HEADER = '_tracer-data';

/** The trace an Activity carries, or the root context, so that it starts a new trace. */
function parentOf(headers: Headers): Context {
  const payload = headers[TRACE_HEADER];
  if (payload === undefined) {
    return ROOT_CONTEXT;
  }
  try {
    const carrier =
      defaultPayloadConverter.fromPayload<Record<string, string>>(payload);
    return propagation.extract(ROOT_CONTEXT, carrier);
  } catch {
    // Unreadable context is ignored, like an absent one.
    return ROOT_CONTEXT;
  }
}

/** Unique per attempt series: an Activity ID is unique only within its Workflow run. */
function unitIdOf(info: ActivityInfo): string {
  const run = info.workflowExecution;
  return run === undefined
    ? [info.activityId, info.activityRunId].filter(Boolean).join('/')
    : `${run.workflowId}/${run.runId}/${info.activityId}`;
}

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
function pastDeadline(info: ActivityInfo): boolean {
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
    Date.now() + backoff >
    info.scheduledTimestampMs + info.scheduleToCloseTimeoutMs
  );
}

/**
 * Whether Temporal will not offer a failed Activity again: a non-retryable failure, a failure type
 * the retry policy lists, the last attempt the policy allows, or a next attempt that could not
 * start before the schedule-to-close deadline.
 */
function isTerminal(
  error: unknown,
  type: string | undefined,
  info: ActivityInfo,
): boolean {
  if (error instanceof ApplicationFailure && error.nonRetryable) {
    return true;
  }
  const policy = info.retryPolicy;
  if (type !== undefined && policy?.nonRetryableErrorTypes?.includes(type)) {
    return true;
  }
  return retriesExhausted(info);
}

/** The last attempt the policy allows, or no time left for another before the deadline. */
function retriesExhausted(info: ActivityInfo): boolean {
  const maximum = info.retryPolicy?.maximumAttempts ?? 0;
  return (maximum > 0 && info.attempt >= maximum) || pastDeadline(info);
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

function endOf(error: unknown, ctx: ActivityContext): UnitEnd {
  const details = ctx.cancellationDetails;
  if (isCancelled(error, details)) {
    return { outcome: 'cancelled', drainStopped: false };
  }
  const type = failureType(error, details);
  return {
    outcome: isTerminal(error, type, ctx.info) ? 'dead_lettered' : 'retried',
    drainStopped: details?.workerShutdown === true,
  };
}

/** Runs every Activity of this source as an observed unit of `role`. */
export function activityUnits(
  role: string,
  taskQueue: string,
  report: ReportUnit = () => undefined,
): ActivityInterceptorsFactory {
  const observe = unitObserver(report);
  return (ctx) => ({
    inbound: {
      execute: (input, next) =>
        observe({
          identity: {
            role,
            system: 'temporal',
            source: taskQueue,
            unitKind: ctx.info.activityType,
            unitId: unitIdOf(ctx.info),
            attempt: ctx.info.attempt,
          },
          parent: parentOf(input.headers),
          waitedMs: Date.now() - ctx.info.currentAttemptScheduledTimestampMs,
          run: () => next(input),
          classify: (error) => endOf(error, ctx),
        }),
    },
  });
}
