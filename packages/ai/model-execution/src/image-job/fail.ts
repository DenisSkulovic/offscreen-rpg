// How a job ends without an image: the attempt is settled or released first, then the job and its
// operation close, then the consumer is told (MEX-43).
import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ChargeEvidence } from '@offscreen/images';
import {
  createUsageServices,
  type AttemptView,
  type FinanceLock,
  type UsageServices,
} from '@offscreen/usage/composition';
import { AttemptSettlementService } from '../settling/attempt-settlement.service.js';
import { modelImageJob } from '../db/tables.js';
import { queueDisposal } from './disposal.js';
import { executionOf } from './policy.js';
import type {
  ImageJobDeps,
  ImageJobFailure,
  ImageJobOutcome,
  ImageJobRow,
} from './types.js';

/** A job's attempt ends in Usage: released (never authorized), released unsent, or settled. */
export interface Ending {
  readonly failure: ImageJobFailure;
  readonly submission?: ImageJobRow['submission'];
  /** The provider's request id, when this ending learned one the record does not hold yet. */
  readonly requestId?: string;
  readonly attempt?: {
    readonly of: AttemptView;
    readonly as: 'release' | 'not_sent' | 'settle';
    /** What the provider stated it cost, when it did (MEX-40). */
    readonly charge?: ChargeEvidence | undefined;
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
  usage: UsageServices,
  { tx, fin }: EndingScope,
  row: ImageJobRow,
  { of, as, charge }: NonNullable<Ending['attempt']>,
): Promise<void> {
  if (as === 'settle') {
    const settled = await new AttemptSettlementService(usage).settleImageJob(
      tx,
      fin,
      { ...of, charge },
    );
    if (settled.status !== 'settled') {
      // The job still ends (MEX-40).
      console.error(`image job: ${row.id} settlement was refused`);
    }
    return;
  }
  const released = await usage.attempts.releaseAttempt(tx, fin, {
    attemptId: of.attemptId,
    execution: executionOf(row.id),
    ...(as === 'not_sent' && { notSent: true }),
  });
  if (released.status !== 'released') {
    throw new Error(`the release was refused: ${released.status}`);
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
  const usage = deps.usage ?? createUsageServices();
  if (ending.attempt !== undefined) {
    await settleOrRelease(usage, scope, row, ending.attempt);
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
  const closed = await usage.operations.closeOperation(tx, fin, {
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
