// What the illustration Activities share: the record, the one execution a job runs under, and
// the one finance transaction shape that ends it (SP-214 to SP-216).
import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import { lockStoryRoot } from '@offscreen/stories';
import { scopeErased } from '@offscreen/text-versioning/store';
import {
  settleAttempt,
  closeOperation,
  financeTransaction,
  readOperation,
  releaseAttempt,
  type AttemptView,
  type FinanceLock,
  type FinanceResult,
  type Outcome,
} from '@offscreen/usage/composition';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyMode } from '../commands/story.js';
import { queueDisposal } from './disposal.js';
import { ILLUSTRATION_DEADLINE_MS, executionOf } from './policy.js';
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
  | { readonly next: 'end' | 'submit' }
  | {
      readonly next: 'poll';
      readonly pollMs: number;
      /** When the job's time is up, in epoch milliseconds, from the record (SP-220). */
      readonly untilMs: number;
    };

/** How a job ended, as the Workflow carries it to the last Activity; a failure brings its own charge evidence. */
export type IllustrationEnd =
  | { readonly kind: 'completed' | 'timeout' | 'lost' }
  | { readonly kind: 'failed'; readonly charge: ChargeEvidence };

/** One status read: the job is still going, or it ended. */
export type IllustrationStatus = { readonly kind: 'waiting' } | IllustrationEnd;

export const END: IllustrationStep = { next: 'end' };
export const SUBMIT: IllustrationStep = { next: 'submit' };

/** SP-220: a job's time runs from its record, so a restart never extends it. */
export const untilOf = (row: IllustrationRow): number =>
  Date.parse(row.createdAt) + ILLUSTRATION_DEADLINE_MS;

/** SP-214: how often a job is asked for its status. */
export const pollMsOf = (generator: ImageGenerator | undefined): number =>
  generator?.supplier === 'scripted' ? 2_000 : 5_000;

/** A transaction that did not commit is rerun by the Activity's retry or by recovery. */
export class IllustrationUnacknowledged extends Error {
  constructor(what: string) {
    super(`${what} was not acknowledged`);
    this.name = 'IllustrationUnacknowledged';
  }
}

function committed<T>(result: FinanceResult<T>, what: string): T {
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

/** The generator of the story's mode (SP-211), or none. */
export async function generatorOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<ImageGenerator | undefined> {
  return deps.illustrations.generators[await storyMode(deps.db, row.storyId)];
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

/** A job's one Usage attempt key. */
export const attemptKeyOf = (illustrationId: string): string =>
  `illustration:${illustrationId}`;

/** A job's hold ends in Usage: released (never authorized), released unsent, or reported with what is known. */
export interface Ending {
  readonly failure: string;
  readonly submission?: IllustrationRow['submission'];
  /** The provider's request id, when this ending learned one the record does not hold yet. */
  readonly requestId?: string;
  readonly attempt?: {
    readonly id: string;
    readonly as: 'release' | 'not_sent' | Outcome;
  };
}

/** One finance transaction under the story's lock (lock order: Usage, then the story). */
export interface Job {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  /**
   * The illustration fails and its operation closes as failed. SP-218: a story erased meanwhile
   * leaves no record, whatever the failure: the job that closes the operation also deletes the row.
   */
  fail(ending: Ending): Promise<void>;
}

/** SP-218: a story erased meanwhile leaves no record; the job may have stored its image, so its disposal is queued. */
async function deleteIfErased(
  tx: Tx,
  row: IllustrationRow,
  requestId: string | null,
): Promise<void> {
  if (await scopeErased(tx, row.storyId)) {
    if (requestId !== null) {
      await queueDisposal(
        tx,
        { id: row.id, requestId },
        await storyMode(tx, row.storyId),
      );
    }
    await tx.delete(storyIllustration).where(eq(storyIllustration.id, row.id));
  }
}

async function failIn(
  { tx, fin }: Pick<Job, 'tx' | 'fin'>,
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  { failure, submission, requestId, attempt }: Ending,
): Promise<void> {
  const execution = executionOf(row.id);
  if (attempt !== undefined) {
    const { id, as } = attempt;
    if (typeof as === 'string') {
      const released = await releaseAttempt(tx, fin, {
        attemptId: id,
        execution,
        ...(as === 'not_sent' && { notSent: true }),
      });
      if (released.status !== 'released') {
        throw new Error(`the release was refused: ${released.status}`);
      }
    } else if (
      'reason' in (await settleAttempt(tx, fin, { attemptId: id, outcome: as }))
    ) {
      // A report Usage refuses leaves the hold in place; the illustration still ends (SP-172).
      console.error(
        `story play: illustration ${row.id} ${as.kind} report was refused`,
      );
    }
  }
  await tx
    .update(storyIllustration)
    .set({
      state: 'failed',
      failure,
      ...(submission !== undefined && { submission }),
      ...(requestId !== undefined && { requestId }),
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
    execution,
    outcome: 'failed',
  });
  if (closed.status !== 'closed') {
    throw new Error(
      `the illustration's operation was not closed: ${closed.status}`,
    );
  }
  await deleteIfErased(tx, row, requestId ?? row.requestId);
}

/**
 * Runs `work` in one finance transaction that holds the story's lock after Usage's, and tells
 * the story's readers afterwards when the work ended the illustration.
 */
export async function inJob<T>(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  what: string,
  work: (job: Job) => Promise<T>,
): Promise<T> {
  const ended = { failed: false };
  const value = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      ended.failed = false;
      await lockStoryRoot(tx, row.storyId);
      return work({
        tx,
        fin,
        fail: async (ending) => {
          ended.failed = true;
          await failIn({ tx, fin }, deps, row, ending);
        },
      });
    }),
    what,
  );
  if (ended.failed) {
    await announce(deps, row.storyId);
  }
  return value;
}

/** Tells the story's readers its illustration changed; a lost notice is only a refresh hint (SP-216). */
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

/** Ends the job in its own transaction. */
export async function endJob(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  ending: Ending,
): Promise<IllustrationStep> {
  await inJob(deps, row, 'the ending', (job) => job.fail(ending));
  return END;
}

/** A job whose submission is unknown stays held; the request id is reported when known (USG-24, SP-215). */
export function unknownOutcome(requestId: string | null): Outcome {
  return requestId === null
    ? { kind: 'unknown' }
    : { kind: 'unknown', effectId: requestId };
}

/**
 * The job's outcome is not provable as unsent: its hold stays, with the id when known, and the
 * illustration fails, so no record is left without a way to finish (SP-215).
 */
export async function holdAndFail(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  failure = 'submission_unknown',
): Promise<IllustrationStep> {
  const attempt = await attemptOf(deps.db, row);
  return endJob(deps, row, {
    failure,
    ...(row.requestId !== null && { requestId: row.requestId }),
    ...(row.submission !== 'accepted' && { submission: 'unknown' as const }),
    ...(attempt && {
      attempt: { id: attempt.attemptId, as: unknownOutcome(row.requestId) },
    }),
  });
}
