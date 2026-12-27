// An Activity attempt as the SDK describes it to an interceptor.
import {
  ActivityCancellationDetails,
  type RetryPolicy,
} from '@temporalio/common';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';
import { stub } from './stub.js';

export type ActivityContext = Parameters<ActivityInterceptorsFactory>[0];
type ActivityInfo = ActivityContext['info'];
type Cancellation = ConstructorParameters<
  typeof ActivityCancellationDetails
>[0];

export interface Attempt {
  readonly now?: number;
  readonly kind?: string;
  readonly attempt?: number;
  readonly policy?: RetryPolicy;
  readonly waitedMs?: number;
  readonly scheduleToClose?: number;
  readonly scheduledAgoMs?: number;
  readonly cancellation?: Cancellation;
  /** Temporal reports 0 where the Workflow set no heartbeat limit. */
  readonly heartbeatTimeoutMs?: number | undefined;
  readonly heartbeat?: () => void;
}

export const POLICY: RetryPolicy = {
  maximumAttempts: 3,
  initialInterval: 1_000,
  backoffCoefficient: 2,
  maximumInterval: 100_000,
};

export function activityContext({
  now = Date.now(),
  kind = 'publish',
  attempt = 1,
  policy = POLICY,
  waitedMs = 250,
  scheduleToClose = 0,
  scheduledAgoMs = waitedMs,
  cancellation,
  heartbeat = () => undefined,
  ...limit
}: Attempt = {}): ActivityContext {
  return stub<ActivityContext>({
    info: stub<ActivityInfo>({
      activityType: kind,
      activityId: '7',
      attempt,
      workflowExecution: { workflowId: 'wf-1', runId: 'run-1' },
      currentAttemptScheduledTimestampMs: now - waitedMs,
      scheduledTimestampMs: now - scheduledAgoMs,
      scheduleToCloseTimeoutMs: scheduleToClose,
      retryPolicy: policy,
      heartbeatTimeoutMs:
        'heartbeatTimeoutMs' in limit ? limit.heartbeatTimeoutMs : 0,
    }),
    heartbeat,
    cancellationDetails:
      cancellation && new ActivityCancellationDetails(cancellation),
  });
}
