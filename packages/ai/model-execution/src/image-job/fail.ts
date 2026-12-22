// How a job ends without an image: the hold is settled or released first, then the job and its
// operation close, then the consumer is told (MEX-43).
import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  usageOf,
  type FinanceLock,
  type UsageOperations,
} from '@offscreen/usage/composition';
import { settleImageJob, type ImageJobEvidence } from '../settle.js';
import { modelImageJob } from '../db/tables.js';
import { queueDisposal } from './disposal.js';
import { executionOf } from './policy.js';
import type {
  ImageJobDeps,
  ImageJobFailure,
  ImageJobOutcome,
  ImageJobRow,
} from './types.js';

/** A job's hold ends in Usage: released (never authorized), released unsent, or reported with what is known. */
export interface Ending {
  readonly failure: ImageJobFailure;
  readonly submission?: ImageJobRow['submission'];
  /** The provider's request id, when this ending learned one the record does not hold yet. */
  readonly requestId?: string;
  readonly attempt?: {
    readonly id: string;
    readonly as: 'release' | 'not_sent' | ImageJobEvidence;
  };
}

/** What an ending needs of the transaction it runs in. */
export interface EndingScope {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  /** Tells the consumer how the job ended; the job tells its readers after the commit. */
  readonly finish: (outcome: ImageJobOutcome) => Promise<void>;
}

async function settleOrRelease(
  usage: UsageOperations,
  { tx, fin }: EndingScope,
  row: ImageJobRow,
  attempt: NonNullable<Ending['attempt']>,
): Promise<void> {
  const { id, as } = attempt;
  if (typeof as === 'string') {
    const released = await usage.releaseAttempt(tx, fin, {
      attemptId: id,
      execution: executionOf(row.id),
      ...(as === 'not_sent' && { notSent: true }),
    });
    if (released.status !== 'released') {
      throw new Error(`the release was refused: ${released.status}`);
    }
  } else if (
    'reason' in
    (await settleImageJob(usage, tx, fin, { attemptId: id, evidence: as }))
  ) {
    // A report Usage refuses leaves the hold in place; the job still ends (MEX-40).
    console.error(`image job: ${row.id} ${as.kind} report was refused`);
  }
}

/**
 * The job fails and its operation closes as failed. A subject that is gone is finished with
 * nothing, and what the job stored is queued for disposal (MEX-43, MEX-47).
 */
export async function failIn(
  scope: EndingScope,
  deps: ImageJobDeps,
  row: ImageJobRow,
  ending: Ending,
): Promise<void> {
  const { tx, fin } = scope;
  if (ending.attempt !== undefined) {
    await settleOrRelease(usageOf(deps), scope, row, ending.attempt);
  }
  const { failure, submission, requestId } = ending;
  const failed = await tx
    .update(modelImageJob)
    .set({
      state: 'failed',
      failure,
      ...(submission !== undefined && { submission }),
      ...(requestId !== undefined && { requestId }),
      updatedAt: deps.clock().toISOString(),
    })
    .where(
      and(eq(modelImageJob.id, row.id), eq(modelImageJob.state, 'pending')),
    )
    .returning({ id: modelImageJob.id });
  if (failed.length === 0) {
    return;
  }
  const closed = await usageOf(deps).closeOperation(tx, fin, {
    operationId: row.operationId,
    execution: executionOf(row.id),
    outcome: 'failed',
  });
  if (closed.status !== 'closed') {
    throw new Error(`the job's operation was not closed: ${closed.status}`);
  }
  if ((await deps.consumer.admit(tx, row.subject)) === 'gone') {
    const known = requestId ?? row.requestId;
    if (known !== null) {
      await queueDisposal(tx, {
        id: row.id,
        requestId: known,
        route: row.route,
      });
    }
    return;
  }
  await scope.finish({ kind: 'failed', reason: failure });
}
