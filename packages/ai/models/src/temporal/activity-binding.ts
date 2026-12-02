import { Context, type Info } from '@temporalio/activity';

import type { GuardModelResult } from '../execution/guard-contract.js';

/** Fixture Workflow and queue from GUARD-CONSTRUCTION / CORE-CONSTRUCTION. */
export const FIXTURE_WORKFLOW_TYPE = 'typedInferenceMission' as const;
export const FIXTURE_TASK_QUEUE = 'if-e1-typed-fixture' as const;
export const FIXTURE_ACTIVITY_TYPE = 'invokeModel' as const;

export const SCHEDULE_TO_CLOSE_TIMEOUT_MS = 50_000;
export const START_TO_CLOSE_TIMEOUT_MS = 40_000;

export const TRANSPORT_BUDGET_MS = 20_000;
export const SETTLEMENT_BUDGET_MS = 10_000;
export const DEADLINE_MARGIN_MS = 2_000;
export const PRE_CAS_MIN_REMAINING_MS =
  TRANSPORT_BUDGET_MS + SETTLEMENT_BUDGET_MS + DEADLINE_MARGIN_MS;
export const POST_COMMIT_MIN_REMAINING_MS = SETTLEMENT_BUDGET_MS + DEADLINE_MARGIN_MS;
export const POST_COMMIT_TRANSPORT_HEADROOM_MS = POST_COMMIT_MIN_REMAINING_MS;

export const DB_TIME_SKEW_TOLERANCE_MS = 1_000;

const OPAQUE_ID_MAX_CHARS = 256;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TrustedNativeBindingConfig = Readonly<{
  /** Namespace display name; must match Context.info.namespace and prior DescribeNamespace. */
  readonly namespaceName: string;
  /** Namespace UUID from independently verified DescribeNamespace; never from Activity context. */
  readonly namespaceId: string;
}>;

export type ReadActivityBindingOptions = Readonly<{
  /** Optional caller abort; combined with native cancellation, not used as identity. */
  readonly signal?: AbortSignal;
}>;

export type NativeRunBinding = Readonly<{
  readonly namespaceId: string;
  readonly namespaceName: string;
  readonly workflowId: string;
  readonly runNativeId: string;
  readonly workflowType: typeof FIXTURE_WORKFLOW_TYPE;
  readonly taskQueue: typeof FIXTURE_TASK_QUEUE;
}>;

export type NativeActivityBinding = NativeRunBinding &
  Readonly<{
    readonly activityId: string;
    readonly nativeAttempt: number;
    readonly activityType: typeof FIXTURE_ACTIVITY_TYPE;
    readonly isLocal: false;
    readonly inWorkflow: true;
    readonly replayOnly: boolean;
    readonly scheduledTimestampMs: number;
    readonly currentAttemptScheduledTimestampMs: number;
    readonly scheduleToCloseTimeoutMs: number;
    readonly startToCloseTimeoutMs: number;
    readonly cancellation: CancellationHandle;
    readonly wallDeadlineScheduleMs: number;
    readonly wallDeadlineAttemptMs: number;
  }>;

export type CancellationHandle = Readonly<{
  readonly signal: AbortSignal;
  readonly close: () => void;
}>;

export type MonotonicRemainingClock = Readonly<{
  readonly earliestWallDeadlineMs: number;
  remainingMs(): number;
}>;

export type ActivityBindingResult = GuardModelResult<NativeActivityBinding>;

function refused(code: string): ActivityBindingResult {
  return { kind: 'refused', code };
}

function ok(binding: NativeActivityBinding): ActivityBindingResult {
  return { kind: 'ok', value: binding };
}

function isNonBlankBoundedOpaque(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > OPAQUE_ID_MAX_CHARS) return false;
  return value === value.trim() && value.length > 0;
}

function isPositiveSafeMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function trustedNamespaceId(namespaceId: string, config: TrustedNativeBindingConfig): string | null {
  if (!isNonBlankBoundedOpaque(namespaceId)) return null;
  if (!UUID_PATTERN.test(namespaceId)) return null;
  if (namespaceId !== config.namespaceId) return null;
  return namespaceId;
}

function combineCancellationSignals(
  native: AbortSignal,
  extra: AbortSignal | undefined,
): CancellationHandle {
  if (extra === undefined) {
    return { signal: native, close: () => {} };
  }
  const controller = new AbortController();
  const forward = (): void => {
    if (!controller.signal.aborted) controller.abort();
  };
  if (native.aborted || extra.aborted) forward();
  else {
    native.addEventListener('abort', forward);
    extra.addEventListener('abort', forward);
  }
  return {
    signal: controller.signal,
    close: () => {
      native.removeEventListener('abort', forward);
      extra.removeEventListener('abort', forward);
    },
  };
}

/** Earliest wall-time deadline from native schedule bounds and operation cap. */
export function earliestWallDeadlineMs(
  binding: Pick<
    NativeActivityBinding,
    'wallDeadlineScheduleMs' | 'wallDeadlineAttemptMs'
  >,
  operationDeadlineMs: number,
): number | null {
  if (!Number.isSafeInteger(operationDeadlineMs) || operationDeadlineMs <= 0) {
    return null;
  }
  return Math.min(
    binding.wallDeadlineScheduleMs,
    binding.wallDeadlineAttemptMs,
    operationDeadlineMs,
  );
}

function isValidWallSample(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isValidMonotonicSample(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Conservative remaining time that does not increase when the wall clock jumps forward.
 */
export function createMonotonicRemainingClock(
  earliestWallDeadlineMs: number,
  clock: Readonly<{ wallMs: () => number; monotonicMs: () => number }>,
): MonotonicRemainingClock | null {
  if (!Number.isSafeInteger(earliestWallDeadlineMs) || earliestWallDeadlineMs <= 0) {
    return null;
  }

  let lastMonotonicMs: number;
  let conservativeWallMs: number;
  try {
    const wall0 = clock.wallMs();
    const mono0 = clock.monotonicMs();
    if (!isValidWallSample(wall0) || !isValidMonotonicSample(mono0)) {
      return null;
    }
    lastMonotonicMs = mono0;
    conservativeWallMs = wall0;
  } catch {
    return null;
  }

  let failClosed = false;

  return {
    earliestWallDeadlineMs,
    remainingMs(): number {
      if (failClosed) {
        return 0;
      }

      let wallNow: number;
      let monoNow: number;
      try {
        wallNow = clock.wallMs();
        monoNow = clock.monotonicMs();
      } catch {
        failClosed = true;
        return 0;
      }

      if (!isValidWallSample(wallNow)) {
        failClosed = true;
        return 0;
      }
      if (!isValidMonotonicSample(monoNow)) {
        failClosed = true;
        return 0;
      }

      const elapsed = monoNow - lastMonotonicMs;
      if (elapsed < 0) {
        failClosed = true;
        return 0;
      }

      conservativeWallMs = Math.max(conservativeWallMs + elapsed, wallNow);
      lastMonotonicMs = monoNow;
      const remaining = earliestWallDeadlineMs - conservativeWallMs;
      return Math.max(0, Math.floor(remaining));
    },
  };
}

/** DB `clock_timestamp()` must fall between paired wall samples within tolerance. */
export function validateDbTimeAgainstWallInterval(
  dbNowMs: number,
  wallBeforeMs: number,
  wallAfterMs: number,
  toleranceMs: number = DB_TIME_SKEW_TOLERANCE_MS,
): 'clock-skew' | null {
  if (
    !Number.isSafeInteger(dbNowMs) ||
    !Number.isSafeInteger(wallBeforeMs) ||
    !Number.isSafeInteger(wallAfterMs) ||
    !Number.isSafeInteger(toleranceMs) ||
    toleranceMs < 0
  ) {
    return 'clock-skew';
  }
  if (wallAfterMs < wallBeforeMs) {
    return 'clock-skew';
  }
  if (dbNowMs < wallBeforeMs - toleranceMs || dbNowMs > wallAfterMs + toleranceMs) {
    return 'clock-skew';
  }
  return null;
}

export function hasPreCasDispatchBudget(remainingMs: number): boolean {
  return Number.isSafeInteger(remainingMs) && remainingMs >= PRE_CAS_MIN_REMAINING_MS;
}

export function hasPostCommitDispatchBudget(remainingMs: number): boolean {
  return Number.isSafeInteger(remainingMs) && remainingMs >= POST_COMMIT_MIN_REMAINING_MS;
}

/** Transport timeout after commit: min(20s, remaining − 12s); must be positive. */
export function postCommitTransportTimeoutMs(remainingMs: number): number | null {
  if (!Number.isSafeInteger(remainingMs) || remainingMs <= 0) return null;
  const budget = Math.min(
    TRANSPORT_BUDGET_MS,
    remainingMs - POST_COMMIT_TRANSPORT_HEADROOM_MS,
  );
  if (!Number.isSafeInteger(budget) || budget <= 0) return null;
  return budget;
}

type ValidatedNativeBinding = Omit<NativeActivityBinding, 'cancellation'>;

function validateNativeInfo(
  info: Info,
  config: TrustedNativeBindingConfig,
): ActivityBindingResult | ValidatedNativeBinding {
  if (info.inWorkflow !== true) {
    return refused('unbound');
  }
  if (info.isLocal !== false) {
    return refused('local-activity');
  }
  if (info.activityType !== FIXTURE_ACTIVITY_TYPE) {
    return refused('unsupported-model');
  }
  if (info.workflowType !== FIXTURE_WORKFLOW_TYPE) {
    return refused('identity-mismatch');
  }
  if (info.taskQueue !== FIXTURE_TASK_QUEUE) {
    return refused('identity-mismatch');
  }
  if (info.namespace !== config.namespaceName) {
    return refused('identity-mismatch');
  }
  const namespaceId = trustedNamespaceId(config.namespaceId, config);
  if (namespaceId === null) {
    return refused('identity-mismatch');
  }
  if (!Number.isSafeInteger(info.attempt) || info.attempt < 1) {
    return refused('invalid-binding');
  }
  if (
    info.retryPolicy !== undefined &&
    info.retryPolicy.maximumAttempts !== undefined &&
    info.retryPolicy.maximumAttempts !== 1
  ) {
    return refused('invalid-binding');
  }
  if (
    info.scheduleToCloseTimeoutMs !== SCHEDULE_TO_CLOSE_TIMEOUT_MS ||
    info.startToCloseTimeoutMs !== START_TO_CLOSE_TIMEOUT_MS
  ) {
    return refused('invalid-binding');
  }
  if (
    !isPositiveSafeMs(info.scheduledTimestampMs) ||
    !isPositiveSafeMs(info.currentAttemptScheduledTimestampMs)
  ) {
    return refused('invalid-binding');
  }
  const exec = info.workflowExecution;
  if (exec === undefined) {
    return refused('unbound');
  }
  if (
    !isNonBlankBoundedOpaque(exec.workflowId) ||
    !isNonBlankBoundedOpaque(exec.runId) ||
    !isNonBlankBoundedOpaque(info.activityId)
  ) {
    return refused('invalid-binding');
  }

  const wallDeadlineScheduleMs = info.scheduledTimestampMs + SCHEDULE_TO_CLOSE_TIMEOUT_MS;
  const wallDeadlineAttemptMs =
    info.currentAttemptScheduledTimestampMs + START_TO_CLOSE_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(wallDeadlineScheduleMs) ||
    !Number.isSafeInteger(wallDeadlineAttemptMs)
  ) {
    return refused('invalid-binding');
  }

  return {
    namespaceId,
    namespaceName: config.namespaceName,
    workflowId: exec.workflowId,
    runNativeId: exec.runId,
    workflowType: FIXTURE_WORKFLOW_TYPE,
    taskQueue: FIXTURE_TASK_QUEUE,
    activityId: info.activityId,
    nativeAttempt: info.attempt,
    activityType: FIXTURE_ACTIVITY_TYPE,
    isLocal: false,
    inWorkflow: true,
    replayOnly: info.attempt > 1,
    scheduledTimestampMs: info.scheduledTimestampMs,
    currentAttemptScheduledTimestampMs: info.currentAttemptScheduledTimestampMs,
    scheduleToCloseTimeoutMs: info.scheduleToCloseTimeoutMs,
    startToCloseTimeoutMs: info.startToCloseTimeoutMs,
    wallDeadlineScheduleMs,
    wallDeadlineAttemptMs,
  };
}

/**
 * Read trusted native Activity binding from pinned Temporal context.
 * Namespace UUID is taken only from verified config, never from Activity info.
 */
export function readActivityBinding(
  config: TrustedNativeBindingConfig,
  context: Context = Context.current(),
  options?: ReadActivityBindingOptions,
): ActivityBindingResult {
  if (
    !isNonBlankBoundedOpaque(config.namespaceName) ||
    trustedNamespaceId(config.namespaceId, config) === null
  ) {
    return refused('identity-mismatch');
  }

  let validated: ActivityBindingResult | ValidatedNativeBinding;
  try {
    validated = validateNativeInfo(context.info, config);
  } catch {
    return refused('unbound');
  }
  if ('kind' in validated) {
    return validated;
  }

  const cancellation = combineCancellationSignals(
    context.cancellationSignal,
    options?.signal,
  );

  return ok({
    ...validated,
    cancellation,
  });
}