// What the illustration Activities share: the record, the one execution a job runs under, and
// the finance transactions that end it (SP-212 to SP-214).
import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import { lockStoryRoot } from '@offscreen/stories';
import {
  closeOperation,
  financeTransaction,
  readOperation,
  type AttemptView,
  type FinanceLock,
  type FinanceResult,
  type Outcome,
} from '@offscreen/usage/composition';
import { reportOutcome } from '../model-call/settle.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyMode } from '../commands/story.js';
import {
  ILLUSTRATION_DEADLINE_MS,
  ILLUSTRATION_SEND_MARGIN_MS,
} from '../illustration.js';
import { StoryErased, assertStoryLive } from '../text.js';
import type { StoryPlayConfig } from '../commands/shared.js';

export interface IllustrationActivityDeps {
  readonly db: Db;
  readonly illustrations: NonNullable<StoryPlayConfig['illustrations']>;
  readonly clock: () => Date;
  /** Told when a story's view changed; a lost notice is only a refresh hint. */
  readonly notify?: (storyId: string) => void | Promise<void>;
}

export type IllustrationRow = typeof storyIllustration.$inferSelect;

/** What the Workflow does next; the provider's image URL never travels through it. */
export type IllustrationStep =
  | { readonly next: 'end' }
  | { readonly next: 'submit' }
  | {
      readonly next: 'poll';
      readonly requestId: string;
      readonly pollMs: number;
      /** When the job's time is up, in epoch milliseconds, from the record (SP-218). */
      readonly untilMs: number;
    };

/** How a job ended, as the Workflow carries it to the last Activity; a failure brings its own charge evidence. */
export type IllustrationEnd =
  | { readonly kind: 'completed' | 'timeout' | 'lost' }
  | { readonly kind: 'failed'; readonly charge: ChargeEvidence };

/** One status read: the job is still going, or it ended (its record's deadline passed: `timeout`). */
export type IllustrationStatus = { readonly kind: 'waiting' } | IllustrationEnd;

/** SP-218: a job's time runs from its record, so a restart never extends it. */
export const untilOf = (row: IllustrationRow): number =>
  Date.parse(row.createdAt) + ILLUSTRATION_DEADLINE_MS;

/** SP-218: a job is not sent once too little of its deadline is left to finish it. */
export function tooLate(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): string | undefined {
  return deps.clock().getTime() > untilOf(row) - ILLUSTRATION_SEND_MARGIN_MS
    ? 'deadline'
    : undefined;
}

export const END: IllustrationStep = { next: 'end' };

/** The execution one job runs under: stable across Workflow runs, because a job is never resent. */
export const executionOf = (illustrationId: string): string =>
  `illustration/${illustrationId}`;
export const attemptKeyOf = (illustrationId: string): string =>
  `illustration:${illustrationId}`;

/** SP-212: how often a job is asked for its status. */
export const pollMsOf = (generator: ImageGenerator): number =>
  generator.supplier === 'scripted' ? 2_000 : 5_000;

/** A transaction that did not commit is rerun by the Activity's retry or by recovery. */
export class IllustrationUnacknowledged extends Error {
  constructor(what: string) {
    super(`${what} was not acknowledged`);
    this.name = 'IllustrationUnacknowledged';
  }
}

export function committed<T>(result: FinanceResult<T>, what: string): T {
  if (result.status === 'committed') {
    return result.value;
  }
  throw new IllustrationUnacknowledged(what);
}

export async function loadRow(
  db: Db,
  illustrationId: string,
): Promise<IllustrationRow | undefined> {
  const [row] = await db
    .select()
    .from(storyIllustration)
    .where(eq(storyIllustration.id, illustrationId));
  return row;
}

/** The generator of the story's mode (SP-209), or none. */
export async function generatorOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<ImageGenerator | undefined> {
  const mode = await deps.db.transaction((tx) => storyMode(tx, row.storyId));
  return deps.illustrations.generators[mode];
}

/** The job's one Usage attempt, once it is reserved. */
export async function attemptOf(
  db: Db,
  row: IllustrationRow,
): Promise<AttemptView | undefined> {
  const operation = await readOperation(db, { operationId: row.operationId });
  return operation?.attempts.find(
    (attempt) => attempt.attemptKey === attemptKeyOf(row.id),
  );
}

/** One finance transaction's handles, with what the illustration needs of the deployment. */
export interface Run {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly deps: IllustrationActivityDeps;
}

/**
 * The illustration fails and its operation closes as failed, in the caller's finance transaction,
 * under the story's lock after Usage's. SP-216: a story erased meanwhile leaves no record, whatever
 * the failure: the job that closes the operation also deletes the row.
 */
export async function failIn(
  { tx, fin, deps }: Run,
  row: IllustrationRow,
  failure: string,
  submission?: IllustrationRow['submission'],
): Promise<void> {
  await lockStoryRoot(tx, row.storyId);
  await tx
    .update(storyIllustration)
    .set({
      state: 'failed',
      failure,
      ...(submission === undefined ? {} : { submission }),
      ...(row.requestId === null ? {} : { requestId: row.requestId }),
      updatedAt: deps.clock().toISOString(),
    })
    .where(
      and(
        eq(storyIllustration.id, row.id),
        eq(storyIllustration.state, 'pending'),
      ),
    );
  const closed = await closeOperation(tx, fin, {
    operationId: row.operationId,
    execution: executionOf(row.id),
    outcome: 'failed',
  });
  if (closed.status !== 'closed') {
    throw new Error(
      `the illustration's operation was not closed: ${closed.status}`,
    );
  }
  try {
    await assertStoryLive(tx, row.storyId);
  } catch (error) {
    if (!(error instanceof StoryErased)) {
      throw error;
    }
    await tx.delete(storyIllustration).where(eq(storyIllustration.id, row.id));
  }
}

/** What ends a job: the cost known of it (none: nothing was sent) and why the illustration fails. */
export interface Ending {
  readonly attemptId?: string | undefined;
  readonly outcome?: Outcome | undefined;
  readonly failure: string;
  readonly submission?: IllustrationRow['submission'];
}

/**
 * Reports what is known of the job to Usage (never inventing a charge, SP-172) and fails the
 * illustration, under the story's lock after Usage's (SP-176). An unknown outcome keeps its hold.
 */
export async function settleAndFail(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  ending: Ending,
): Promise<void> {
  const { attemptId, outcome, failure, submission } = ending;
  committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      if (attemptId !== undefined && outcome !== undefined) {
        // A report Usage refuses leaves the hold in place; the illustration still ends (SP-172).
        const reported = await reportOutcome(tx, fin, attemptId, outcome);
        if (!('flags' in reported)) {
          console.error(
            `story play: illustration ${row.id} ${outcome.kind} report was refused`,
          );
        }
      }
      await failIn({ tx, fin, deps }, row, failure, submission);
    }),
    'the failure',
  );
  await announce(deps, row.storyId);
}

/** A job whose submission is unknown stays held; the request id is reported when known (USG-24, SP-213). */
export function unknownOutcome(requestId: string | null | undefined): Outcome {
  return requestId === null || requestId === undefined
    ? { kind: 'unknown' }
    : { kind: 'unknown', effectId: requestId };
}

export async function announce(
  deps: IllustrationActivityDeps,
  storyId: string,
): Promise<void> {
  try {
    await deps.notify?.(storyId);
  } catch {
    // A lost notice is only a refresh hint.
  }
}
