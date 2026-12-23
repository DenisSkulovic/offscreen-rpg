import type { UsageServices } from '@offscreen/usage/composition';
import {
  FAILURE_REASONS,
  type storyAttempt,
  type storyStep,
} from '../db/tables/progression.table.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { StepKind } from '../story/story-play.types.js';
import type { PublishOutcome } from './attempt.types.js';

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

type StatusOf<T extends (...args: never[]) => Promise<{ status: string }>> =
  Awaited<ReturnType<T>>['status'];

/**
 * The answer of an attempt that is not publishing now: the passage its step already has (SP-82),
 * or a refusal unless this execution sealed it (SP-80). Undefined when it is to be published.
 */
export function settledOutcome(
  attempt: Pick<AttemptRow, 'state' | 'executionRef'>,
  step: Pick<typeof storyStep.$inferSelect, 'publishedPassage'>,
  execution: string,
): PublishOutcome | undefined {
  if (step.publishedPassage !== null) {
    return { state: 'published', passage: step.publishedPassage };
  }
  return attempt.state === 'sealed' && attempt.executionRef === execution
    ? undefined
    : { state: 'refused' };
}

/**
 * SP-80: publish when Usage reports the operation clear. Every call is settled before a seal, so one that
 * is not clear is a defect.
 */
export function decideDelivery(
  status: StatusOf<UsageServices['operations']['deliverability']>,
): 'publish' | 'cancel' {
  switch (status) {
    case 'clear':
      return 'publish';
    case 'closed':
      // Closed under the sealed attempt, for example failed by its deadline.
      return 'cancel';
    case 'blocked':
    case 'absent':
    case 'denied':
      throw new Error(`the operation of a sealed step is ${status}`);
  }
}

/** Whether the publication's own close stands; one that lost to another close undoes it all. */
export function decideAfterClose(
  status: StatusOf<UsageServices['operations']['closeOperation']>,
): 'keep' | 'cancel' {
  if (status === 'conflict') {
    return 'cancel';
  }
  if (status !== 'closed') {
    throw new Error(`delivered close refused: ${status}`);
  }
  return 'keep';
}

/** Why a publication did not commit; an unknown commit is safe to repeat (SP-82). */
export const describeUncommitted = (
  status: 'commitUnknown' | 'conflict' | 'denied',
): string =>
  status === 'commitUnknown'
    ? 'the publication outcome is unknown; publish again'
    : `publication not committed: ${status}`;

/** A step's stored kind: every step after the opening is a continuation. */
export const toStepKind = (kind: string): StepKind =>
  kind === 'opening' ? 'opening' : 'continuation';
