// What the image job's steps share: the record, the one finance transaction shape that holds the
// consumer's lock after Usage's, and the endings (MEX-31, MEX-43).
import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import {
  createUsageServices,
  type AttemptView,
  type FinanceLock,
  type FinanceResult,
} from '@offscreen/usage/composition';
import { modelImageJob } from '../db/tables.js';
import { failIn, type Ending } from './fail.js';
import { attemptKeyOf } from './policy.js';
import {
  ImageJobUnacknowledged,
  type Admission,
  type ImageJobDeps,
  type ImageJobOutcome,
  type ImageJobRow,
  type ImageJobStep,
} from './types.js';

export const END: ImageJobStep = { next: 'end' };
export const SUBMIT: ImageJobStep = { next: 'submit' };

/** MEX-29: a job's time runs from its record, so a restart never extends it. */
export const untilOf = (row: ImageJobRow): number => Date.parse(row.deadline);

function committed<T>(result: FinanceResult<T>, what: string): T {
  if (result.status === 'committed') {
    return result.value;
  }
  throw new ImageJobUnacknowledged(what);
}

export async function loadJob(
  db: Db,
  jobId: string,
): Promise<ImageJobRow | undefined> {
  const [row] = await db
    .select()
    .from(modelImageJob)
    .where(eq(modelImageJob.id, jobId));
  return row;
}

/** The generator of the job's route, fixed when it was opened (MEX-28). */
export const generatorOf = (
  deps: ImageJobDeps,
  row: ImageJobRow,
): ImageGenerator | undefined => deps.generators[row.route];

/** The job's one Usage attempt, once it is reserved. */
export async function attemptOf(
  deps: ImageJobDeps,
  row: ImageJobRow,
): Promise<AttemptView | undefined> {
  const operation = await (
    deps.usage ?? createUsageServices()
  ).reports.readOperation(deps.db, {
    operationId: row.operationId,
  });
  return operation?.attempts.find(
    (attempt) => attempt.attemptKey === attemptKeyOf(row.id),
  );
}

/** One finance transaction under the consumer's lock (lock order: Usage, then the consumer). */
export interface Job {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  /** The consumer's answer for the job's subject now (MEX-32). */
  admit(): Promise<Admission>;
  /** The job fails, its operation closes as failed and the consumer is told (MEX-43). */
  fail(ending: Ending): Promise<void>;
  /** Tells the consumer the job's end; the job tells its readers after the commit (MEX-44). */
  finish(outcome: ImageJobOutcome): Promise<void>;
}

/** Runs `work` in one finance transaction that holds the consumer's lock after Usage's. */
export async function inJob<T>(
  deps: ImageJobDeps,
  row: ImageJobRow,
  what: string,
  work: (job: Job) => Promise<T>,
): Promise<T> {
  const told = { finished: false };
  const value = committed(
    await (deps.usage ?? createUsageServices()).finance.financeTransaction(
      deps.db,
      async (tx, fin) => {
        told.finished = false;
        await deps.consumer.lock(tx, row.subject);
        const job: Job = {
          tx,
          fin,
          admit: () => deps.consumer.admit(tx, row.subject),
          fail: (ending) => failIn(job, deps, row, ending),
          finish: async (outcome) => {
            await deps.consumer.finish(tx, row.subject, outcome);
            told.finished = true;
          },
        };
        return work(job);
      },
    ),
    what,
  );
  if (told.finished) {
    await announce(deps, row.subject);
  }
  return value;
}

/** Tells the consumer its subject changed; a lost notice is only a refresh hint (MEX-44). */
async function announce(deps: ImageJobDeps, subject: string): Promise<void> {
  try {
    await deps.consumer.notify(subject);
  } catch {
    // A lost notice is only a refresh hint.
  }
}

/** Ends the job in its own transaction. */
export async function endJob(
  deps: ImageJobDeps,
  row: ImageJobRow,
  ending: Ending,
): Promise<ImageJobStep> {
  await inJob(deps, row, 'the ending', (job) => job.fail(ending));
  return END;
}

/**
 * The job's outcome is not provable as unsent: it costs its quote, keeps the id when known, and
 * fails, so no record is left without a way to finish (MEX-36).
 */
export async function settleAndFail(
  deps: ImageJobDeps,
  row: ImageJobRow,
  failure: Ending['failure'] = 'submission_unknown',
): Promise<ImageJobStep> {
  const attempt = await attemptOf(deps, row);
  return endJob(deps, row, {
    failure,
    ...(row.requestId !== null && { requestId: row.requestId }),
    ...(row.submission !== 'accepted' && { submission: 'unknown' as const }),
    ...(attempt && { attempt: { of: attempt, as: 'settle' } }),
  });
}
