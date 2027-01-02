import type { Tx } from '@offscreen/db';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { Finished, Mode, StepKind } from '../story/story-play.types.js';
import type {
  storyAttempt,
  storyStep,
} from '../db/tables/progression.table.js';
import type { SpendingService } from '../spending/spending.service.js';
import type {
  AttemptEndReport,
  CallTally,
} from '../story/attempt-end.types.js';

export type AttemptRow = typeof storyAttempt.$inferSelect;

/** How an attempt ended, and the tool calls of its run where the run that ended it made them. */
export type AttemptEnding = Pick<AttemptEndReport, 'outcome' | 'reason'> & {
  readonly tally?: Readonly<CallTally> | undefined;
};

/** An attempt and the step it is an attempt at. */
export interface StepRow {
  readonly attempt: AttemptRow;
  readonly step: typeof storyStep.$inferSelect;
}

/** An attempt with what Usage holds of it, read once for all that is told of its end (SP-484). */
export interface EndedRecords extends StepRow {
  readonly operation: Pick<
    Awaited<ReturnType<SpendingService['readOperation']>>,
    'mode' | 'attempts'
  >;
}

/** With the number of the step's published setup, null while there is none. */
export type LockedStepRow = StepRow & { readonly setup: number | null };

export type PublishOutcome = (
  | ({ readonly state: 'published' } & Finished)
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused' }
) &
  FoundEnded;

/** Set when the attempt had ended before the call: it then gives no report and no span (SP-257). */
interface FoundEnded {
  readonly foundEnded?: true;
}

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
export type FailedAttempt =
  ({ readonly reason: FailureReason } & FoundEnded) | 'other';

/**
 * Writes the passage or setup a sealed attempt submitted and answers its number, inside the transaction that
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
}

/**
 * What a story's end erases, in the transaction that ends its attempts: its content before they
 * end, which answers false when there is no such story, and its Library between their rows and
 * Usage's (SP-176).
 */
export interface StoryEnd {
  readonly eraseContent: (tx: Tx) => Promise<boolean>;
  readonly eraseLibrary: (tx: Tx) => Promise<void>;
}
