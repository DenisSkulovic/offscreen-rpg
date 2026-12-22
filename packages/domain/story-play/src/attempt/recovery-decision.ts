// SP-110 to SP-113: what recovery does with an attempt, decided from its row, the clock and the
// engine's answer. The reads and writes are in recovery.
import type { storyAttempt } from '../db/tables/progression.js';
import type { FailureReason } from './context.js';

type AttemptRow = typeof storyAttempt.$inferSelect;

/** The longest an attempt's Workflow runs; the engine not knowing a run after this is its answer (SP-111). */
export const ATTEMPT_RUN_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * The engine's answer about an execution. `ended`: it closed, or (for an attempt never bound) no
 * execution exists. `running`: it has not ended. `unknown`: the engine does not know the run. A
 * failed lookup throws.
 */
export type ExecutionState = 'ended' | 'running' | 'unknown';

/** What recovery does with an attempt now, or once its execution has ended. */
export type RecoveryPlan =
  | { readonly now: 'start' | 'leave' }
  | { readonly onceEnded: 'expire' }
  /** `execution` is the one the attempt is bound to. */
  | { readonly onceEnded: 'publish' | 'settle'; readonly execution: string };

/**
 * An attempt never started is started, or fails at its deadline (SP-113); a sealed one is published
 * (SP-110); another one is settled and fails or stays held (SP-112). A held attempt that carries a
 * seal is the sealed one's to publish, never to fail.
 */
export function planOf(
  row: Pick<
    AttemptRow,
    'state' | 'startDeadline' | 'executionRef' | 'proposal'
  >,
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
  if (row.state === 'sealed') {
    return { onceEnded: 'publish', execution };
  }
  return row.proposal === null
    ? { onceEnded: 'settle', execution }
    : { now: 'leave' };
}

/** SP-111: ended on the engine's answer, or on its not knowing a run past the run timeout. */
export const hasEnded = (
  answer: ExecutionState,
  row: Pick<AttemptRow, 'executionRef' | 'updatedAt'>,
  now: Date,
): boolean =>
  answer === 'ended' ||
  (answer === 'unknown' &&
    row.executionRef !== null &&
    now.getTime() - Date.parse(row.updatedAt) >= ATTEMPT_RUN_TIMEOUT_MS);

/** SP-112: why an ended attempt whose every outcome is known failed: it ran past its work deadline, or its model did not finish. */
export const failureOf = (
  startedAt: string | null,
  deadlineMs: number,
  now: Date,
): Extract<FailureReason, 'deadline' | 'model_failure'> =>
  startedAt !== null && now.getTime() >= Date.parse(startedAt) + deadlineMs
    ? 'deadline'
    : 'model_failure';
