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
import { unitObserver, type UnitEnd } from '../units.js';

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

/**
 * Whether Temporal will not offer a failed Activity again: a non-retryable failure, a failure type
 * the retry policy lists, or the last attempt the policy allows.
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
  const maximum = policy?.maximumAttempts ?? 0;
  return maximum > 0 && info.attempt >= maximum;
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
): ActivityInterceptorsFactory {
  const observe = unitObserver();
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
