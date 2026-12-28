import type { UsageServices } from '@offscreen/usage/composition';
import {
  FAILURE_REASONS,
  type storyStep,
} from '../db/tables/progression.table.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { StepKind } from '../story/story-play.types.js';
import type { AttemptRow, PublishOutcome } from './attempt.types.js';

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

type KindOf<T extends (...args: never[]) => Promise<{ kind: string }>> =
  Awaited<ReturnType<T>>['kind'];

/** True when this execution sealed the attempt, however it has ended since (SP-248, SP-51). */
export const wasSealedBy = (
  found: { readonly attempt: AttemptRow } | undefined,
  execution: string,
): boolean =>
  found !== undefined &&
  found.attempt.proposal !== null &&
  found.attempt.executionRef === execution;

/**
 * The answer of an attempt that is not publishing now: the passage its step already has (SP-82),
 * or a refusal unless this execution sealed it (SP-80). Undefined when it is to be published.
 * It says whether the attempt was found ended (SP-257).
 */
export function settledOutcome(
  attempt: Pick<AttemptRow, 'state' | 'executionRef'>,
  step: Pick<typeof storyStep.$inferSelect, 'publishedPassage'>,
  execution: string,
): PublishOutcome | undefined {
  const found = hasEnded(attempt) ? ({ foundEnded: true } as const) : {};
  if (step.publishedPassage !== null) {
    return { state: 'published', passage: step.publishedPassage, ...found };
  }
  return attempt.state === 'sealed' && attempt.executionRef === execution
    ? undefined
    : { state: 'refused', ...found };
}

const hasEnded = ({ state }: Pick<AttemptRow, 'state'>): boolean =>
  state === 'published' || state === 'failed' || state === 'fenced';

/**
 * SP-80: publish when Usage reports the operation clear. Every call is settled before a seal, so one that
 * is not clear is a defect.
 */
export function decideDelivery(
  kind: KindOf<UsageServices['operations']['readDeliverability']>,
): 'publish' | 'cancel' {
  switch (kind) {
    case 'clear':
      return 'publish';
    case 'closed':
      // Closed under the sealed attempt, for example failed by its deadline.
      return 'cancel';
    case 'blocked':
    case 'absent':
    case 'refused':
      throw new Error(`the operation of a sealed step is ${kind}`);
  }
}

/** Whether the publication's own close stands; one that lost to another close undoes it all. */
export function decideAfterClose(
  kind: KindOf<UsageServices['operations']['closeOperation']>,
): 'keep' | 'cancel' {
  if (kind === 'conflict') {
    return 'cancel';
  }
  if (kind !== 'closed') {
    throw new Error(`delivered close refused: ${kind}`);
  }
  return 'keep';
}

/** Why a publication did not commit; an unknown commit is safe to repeat (SP-82). */
export const describeUncommitted = (
  kind: 'commit_unknown' | 'conflict' | 'refused',
): string =>
  kind === 'commit_unknown'
    ? 'the publication outcome is unknown; publish again'
    : `publication not committed: ${kind}`;

/** A step's stored kind; any other value is the word of a choice, a continuation. */
export const toStepKind = (kind: string): StepKind =>
  kind === 'setup' || kind === 'opening' ? kind : 'continuation';
