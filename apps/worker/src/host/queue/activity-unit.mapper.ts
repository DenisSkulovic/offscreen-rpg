// A Temporal Activity as a unit of the Worker: its identity, how long it waited and the trace it
// carries.
import { propagation, ROOT_CONTEXT, type Context } from '@opentelemetry/api';
import { defaultPayloadConverter, type Headers } from '@temporalio/common';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';
import type { UnitIdentity } from './observation/unit.types.js';

type ActivityInfo = Parameters<ActivityInterceptorsFactory>[0]['info'];

// The header Temporal's OpenTelemetry interceptors carry trace context in.
const TRACE_HEADER = '_tracer-data';

/** The trace an Activity carries, or the root context, so that it starts a new trace. */
export function readParentContext(headers: Headers): Context {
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
export function toUnitId(info: ActivityInfo): string {
  const run = info.workflowExecution;
  return run === undefined
    ? [info.activityId, info.activityRunId].filter(Boolean).join('/')
    : `${run.workflowId}/${run.runId}/${info.activityId}`;
}

export function toActivityUnitIdentity(
  role: string,
  taskQueue: string,
  info: ActivityInfo,
): UnitIdentity {
  return {
    role,
    system: 'temporal',
    source: taskQueue,
    unitKind: info.activityType,
    unitId: toUnitId(info),
    attempt: info.attempt,
  };
}

export function waitedMs(info: ActivityInfo, now: number): number {
  return now - info.currentAttemptScheduledTimestampMs;
}
