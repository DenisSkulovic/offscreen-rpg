// SP-110 to SP-113: what recovery does with an attempt, decided from its row, the clock and the
// engine's answer. The reads and writes are in the recovery service.
import type { AttemptRow } from '../../attempts/attempt.types.js';
import type { FailureReason } from '../../schemas/shapes.schema.js';
import type { ExecutionAnswer } from '../../story/story-host.types.js';
import type { RecoveryLimits } from './recovery.types.js';

export const DEFAULT_RECOVERY_LIMITS: RecoveryLimits = {
  intervalMs: 60_000,
  rows: 100,
  runTimeoutMs: 5 * 60_000,
};

/** The longest one try of a step of an attempt lasts: that of a model call (SP-258, SP-259). */
export const LONGEST_STEP_TRY_MS = 330_000;

/**
 * The longest an attempt's Workflow runs (SP-262): the deadline of the turn, one try of a model
 * call and one try of the end. The engine not knowing a run after this is its answer (SP-111).
 */
export const ATTEMPT_RUN_TIMEOUT_MS =
  5 * 60_000 + LONGEST_STEP_TRY_MS + 5 * 60_000;

/** What recovery does with an attempt now, or once its execution has ended. */
export type RecoveryPlan =
  | { readonly now: 'start' | 'leave' }
  | { readonly onceEnded: 'expire' }
  /** `execution` is the one the attempt is bound to. */
  | { readonly onceEnded: 'publish' | 'settle'; readonly execution: string };

/**
 * An attempt never started is started, or fails at its deadline (SP-113); a sealed one is published
 * (SP-110); another one is settled and fails (SP-112).
 */
export function decidePlan(
  row: Pick<AttemptRow, 'state' | 'startDeadline' | 'executionRef'>,
  now: Date,
): RecoveryPlan {
  if (row.state === 'admitted') {
    return now.getTime() < Date.parse(row.startDeadline)
      ? { now: 'start' }
      : { onceEnded: 'expire' };
  }
  const { executionRef: execution } = row;
  if (execution === null) {
    return { now: 'leave' };
  }
  return {
    onceEnded: row.state === 'sealed' ? 'publish' : 'settle',
    execution,
  };
}

/** SP-111: ended on the engine's answer, or on its not knowing a run past the run timeout. */
export const hasEnded = (
  answer: ExecutionAnswer,
  row: Pick<AttemptRow, 'executionRef' | 'updatedAt'>,
  now: Date,
): boolean =>
  answer === 'ended' ||
  (answer === 'unknown' &&
    row.executionRef !== null &&
    now.getTime() - Date.parse(row.updatedAt) >= ATTEMPT_RUN_TIMEOUT_MS);

/** SP-112: why an ended attempt without a seal failed: it ran past its work deadline, or its model did not finish. */
export const decideFailure = (
  startedAt: string | null,
  deadlineMs: number,
  now: Date,
): Extract<FailureReason, 'deadline' | 'model_failure'> =>
  startedAt !== null && now.getTime() >= Date.parse(startedAt) + deadlineMs
    ? 'deadline'
    : 'model_failure';
