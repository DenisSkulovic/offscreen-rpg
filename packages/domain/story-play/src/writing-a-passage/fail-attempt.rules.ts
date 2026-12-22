import type { FailureReason } from '../schemas/shapes.js';
import {
  FAILURE_REASONS,
  type storyAttempt,
} from '../db/tables/progression.js';

type AttemptRow = typeof storyAttempt.$inferSelect;

/**
 * A sealed attempt is published, never failed (SP-82). One already failed only has its operation
 * closed: erasure marks the attempts it ends before it closes them.
 */
export const canFail = ({ state }: Pick<AttemptRow, 'state'>): boolean =>
  state === 'admitted' || state === 'running' || state === 'failed';

/** The reason already on record, else `cancelled` where that was asked (SP-131), else what went wrong. */
export function decideFailureReason(
  row: Pick<AttemptRow, 'failureReason' | 'cancelRequestedAt'>,
  reason: FailureReason,
): FailureReason {
  return (
    FAILURE_REASONS.find((known) => known === row.failureReason) ??
    (row.cancelRequestedAt === null ? reason : 'cancelled')
  );
}
