import type { UsageServices } from '@offscreen/usage/composition';
import {
  FAILURE_REASONS,
  type storyAttempt,
  type storyStep,
} from '../db/tables/progression.js';
import type { FailureReason } from '../schemas/shapes.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { Mode, StepKind } from '../story/story-play.types.js';
import type { StepRow } from './attempt.repository.js';
import type { Tx } from '@offscreen/db';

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

export type PublishOutcome =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused' };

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

/** An attempt and the Workflow run that runs it. */
export interface AttemptExecution {
  readonly attemptId: string;
  readonly executionRef: string;
}

export type BegunAttempt =
  | { readonly kind: 'running'; readonly attempt: RunningAttempt }
  /** The attempt is not for this execution to run: its state decides what happens next. */
  | { readonly kind: 'other'; readonly state: string };

/** The attempt to fail; its execution is null when it never began. */
export interface FailingAttempt {
  readonly attemptId: string;
  readonly operationId: string;
  readonly executionRef: string | null;
}

/** The reason on record, or `other`: the attempt is sealed or ended elsewhere and was left as it is. */
export type FailedAttempt = { readonly reason: FailureReason } | 'other';

/**
 * Writes the passage a sealed attempt submitted and answers its number, inside the transaction that
 * ends the attempt. It asks `requireDeliverable` before it writes anything.
 */
export type Delivery = (
  tx: Tx,
  row: StepRow,
  requireDeliverable: () => Promise<void>,
) => Promise<number>;

/** An unfinished attempt's step and how it is paid for. */
export interface AttemptDescription {
  readonly storyId: string;
  readonly kind: StepKind;
  readonly mode: Mode;
}

/** How a sealed attempt stands once its publication has been tried. */
export interface EndedAttempt {
  readonly outcome: PublishOutcome;
  /** Absent when there is no such attempt. */
  readonly storyId?: string;
  /** This call published or fenced the attempt; a repeat only reads what an earlier one did (SP-224). */
  readonly endedAttempt: boolean;
}

/** A step's stored kind: every step after the opening is a continuation. */
export const toStepKind = (kind: string): StepKind =>
  kind === 'opening' ? 'opening' : 'continuation';
