import type { Db, Tx } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type {
  AttemptView,
  FinanceLock,
  Outcome,
  UsageServices,
} from '@offscreen/usage/composition';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import {
  toReservationOutcome,
  toSettlementWarning,
  toStatedOutcome,
} from './money/attempt-outcome.rules.js';
import { assertHooks } from './image-job-composition.rules.js';
import {
  imageJobAllocation,
  toJobSize,
  toJobAttemptKey,
  toJobExecution,
} from './image-job-policy.rules.js';
import { ENDED, toUnprovenEnding } from './image-job-step.rules.js';
import { ImageJobUnacknowledged } from './image-job.errors.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  Admission,
  AttemptEnding,
  ImageJobConsumer,
  ImageJobOutcome,
  ImageJobRow,
  JobEnding,
  JobScope,
  PromptCall,
} from './image-job.types.js';
import { JobNoticeState } from './job-notice.state.js';

/**
 * A job's one finance transaction under the consumer's lock, what it asks and tells the consumer in
 * it, the job's money in Usage and how a job ends without an image: the attempt is settled or
 * released first, then the job and its operation close, then the consumer is told (IMJ-47).
 */
export class ImageJobTransactionService {
  constructor(
    private readonly db: Db,
    private readonly usage: Pick<
      UsageServices,
      'finance' | 'reports' | 'operations' | 'attempts' | 'settlement'
    >,
    private readonly consumer: ImageJobConsumer,
    private readonly jobs: ImageJobRepository,
  ) {
    assertHooks(consumer);
  }

  /** Runs `work` in one finance transaction that holds the consumer's lock after Usage's, for the payer of the job (IMJ-7). */
  async inJob<T>(
    row: ImageJobRow,
    what: string,
    work: (scope: JobScope) => Promise<T>,
  ): Promise<T> {
    const notice = new JobNoticeState();
    const result = await this.usage.finance.financeTransaction(
      this.db,
      { operationId: row.operationId },
      async (tx, fin) => {
        notice.finished = false;
        await this.consumer.lock(tx, row.subject);
        return work({ tx, fin, notice });
      },
    );
    if (result.kind !== 'committed') {
      throw new ImageJobUnacknowledged(what);
    }
    if (notice.finished) {
      await this.announce(row.subject);
    }
    return result.value;
  }

  /** The consumer's answer for the job's subject now (IMJ-8). */
  admit({ tx }: JobScope, row: ImageJobRow): Promise<Admission> {
    return this.consumer.admit(tx, row.subject);
  }

  /** Asks the consumer for its words, outside any transaction (IMJ-21). */
  readPrompt(
    row: ImageJobRow,
    call: PromptCall,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    return this.consumer.prompt(row.subject, call, signal);
  }

  /** Tells the consumer the job's end; the job tells its readers after the commit (IMJ-49). */
  async tellEnd(
    { tx, notice }: JobScope,
    row: ImageJobRow,
    outcome: ImageJobOutcome,
  ): Promise<void> {
    await this.consumer.finish(tx, row.subject, outcome);
    notice.finished = true;
  }

  /** The job's one Usage attempt, once it is reserved. */
  async findAttempt(
    row: ImageJobRow,
    db: Db | Tx = this.db,
  ): Promise<AttemptView | undefined> {
    const operation = await this.usage.reports.findOperation(db, {
      operationId: row.operationId,
    });
    return operation?.attempts.find(
      (attempt) => attempt.attemptKey === toJobAttemptKey(row.id),
    );
  }

  async bind({ tx, fin }: JobScope, row: ImageJobRow): Promise<void> {
    const bound = await this.usage.operations.bindExecution(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
    });
    if (bound.kind !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.kind}`);
    }
  }

  /** Reserves the quote under the job's own execution; false when Usage refuses. */
  async reserve(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    generator: ImageGenerator,
  ): Promise<boolean> {
    const { maxMicrousd, ...allocation } = imageJobAllocation(
      generator,
      toJobSize(row),
    );
    const reserved = await this.usage.attempts.reserveAttempt(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
      attemptKey: toJobAttemptKey(row.id),
      ...allocation,
      amountMicrousd: maxMicrousd,
    });
    return reserved.kind === 'reserved' || reserved.kind === 'existing';
  }

  /** Whether the attempt is authorized now, by this run or by another one before it. */
  async authorize(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<boolean> {
    const granted = await this.usage.attempts.authorizeAttempt(tx, fin, {
      attemptId: attempt.attemptId,
      execution: toJobExecution(row.id),
    });
    if (granted.kind !== 'not_reserved') {
      return granted.kind === 'authorized';
    }
    return (await this.findAttempt(row, tx))?.state === 'authorized';
  }

  /** Settles what the job cost; true only when Usage took it (IMJ-32). */
  async settle(
    { tx, fin }: JobScope,
    attempt: AttemptView,
    charge: ChargeEvidence | undefined,
  ): Promise<boolean> {
    const { attemptId, amountMicrousd } = attempt;
    const stated = toStatedOutcome(charge);
    if (stated !== undefined) {
      const settled = await this.settleAttempt(tx, fin, attemptId, stated);
      if (settled.kind === 'settled') {
        return true;
      }
      console.error(
        `usage attempt ${attemptId}: the stated cost was refused (${settled.code}; USD ${stated.costUsd}, effect ${stated.effectId})`,
      );
    }
    const settled = await this.settleAttempt(
      tx,
      fin,
      attemptId,
      toReservationOutcome(amountMicrousd),
    );
    return settled.kind === 'settled';
  }

  /**
   * The job fails and its operation closes as failed. A subject that is gone is finished with
   * nothing, and what the job stored is queued for disposal (IMJ-46, IMJ-57).
   */
  async failIn(
    scope: JobScope,
    row: ImageJobRow,
    ending: JobEnding,
  ): Promise<void> {
    if (ending.attempt !== undefined) {
      await this.endAttempt(scope, row, ending.attempt);
    }
    if (!(await this.jobs.markFailed(scope.tx, row.id, ending))) {
      return;
    }
    await this.settleOthers(scope, row);
    await this.close(
      scope,
      row,
      'failed',
      "the job's operation was not closed",
    );
    if ((await this.admit(scope, row)) === 'gone') {
      await this.queueKnown(scope, row, ending.requestId ?? row.requestId);
      return;
    }
    await this.tellEnd(scope, row, {
      kind: 'failed',
      reason: ending.failure,
    });
  }

  /**
   * Fails a job that nobody has sent, releasing its money. The job is read again under the lock:
   * one that another run has sent or ended is left to it, and false is answered (IMJ-19).
   */
  async failUnsent(
    scope: JobScope,
    row: ImageJobRow,
    ending: JobEnding,
  ): Promise<boolean> {
    if (!(await this.isUnsent(scope, row))) {
      return false;
    }
    await this.failIn(scope, row, ending);
    return true;
  }

  /** Whether the job is, under the lock, still pending and marked as sent by nobody. */
  async isUnsent({ tx }: JobScope, row: ImageJobRow): Promise<boolean> {
    const held = await this.jobs.find(row.id, tx);
    return held?.state === 'pending' && held.submission === 'unsent';
  }

  /** Ends the job in its own transaction. */
  async end(row: ImageJobRow, ending: JobEnding): Promise<typeof ENDED> {
    await this.inJob(row, 'the ending', (scope) =>
      this.failIn(scope, row, ending),
    );
    return ENDED;
  }

  /** Ends a job not provably unsent: its attempt, when it has one, costs its quote (IMJ-19). */
  async settleAndFail(
    row: ImageJobRow,
    failure: ImageJobFailure = 'submission_unknown',
  ): Promise<typeof ENDED> {
    const attempt = await this.findAttempt(row);
    return this.end(row, {
      ...toUnprovenEnding(row, failure),
      ...(attempt && { attempt: { of: attempt, as: 'settle' } }),
    });
  }

  async isDeliverable(
    { tx, fin }: JobScope,
    row: ImageJobRow,
  ): Promise<boolean> {
    const ready = await this.usage.operations.readDeliverability(tx, fin, {
      operationId: row.operationId,
    });
    return ready.kind === 'clear';
  }

  async closeDelivered(scope: JobScope, row: ImageJobRow): Promise<void> {
    await this.close(
      scope,
      row,
      'delivered',
      'the delivered close was refused',
    );
  }

  /**
   * The request id of a job that ended while it was being sent is still recorded, and the provider's
   * job is queued for disposal, since nothing will ever read it (IMJ-18).
   */
  async recordLateRequest(row: ImageJobRow, requestId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.jobs.recordLateRequestId(tx, row.id, requestId);
      await this.jobs.queueDisposal(tx, row.id);
    });
  }

  /** Settles an attempt; what Usage warns of is logged and holds nothing (IMJ-37). */
  private async settleAttempt(
    tx: Tx,
    fin: FinanceLock,
    attemptId: string,
    outcome: Outcome,
  ) {
    const settled = await this.usage.settlement.settleAttempt(tx, fin, {
      attemptId,
      outcome,
    });
    if (settled.kind === 'settled' && settled.warnings.length > 0) {
      console.warn(toSettlementWarning(attemptId, outcome, settled.warnings));
    }
    return settled;
  }

  /** Ends the attempt of a failing job: settles or releases it. */
  private async endAttempt(
    scope: JobScope,
    row: ImageJobRow,
    { of, as, charge }: AttemptEnding,
  ): Promise<void> {
    if (as === 'settle') {
      if (!(await this.settle(scope, of, charge))) {
        // The job still ends (IMJ-36).
        console.error(`image job: ${row.id} settlement was refused`);
      }
      return;
    }
    const released = await this.usage.attempts.releaseAttempt(
      scope.tx,
      scope.fin,
      {
        attemptId: of.attemptId,
        execution: toJobExecution(row.id),
        ...(as === 'not_sent' && { notSent: true }),
      },
    );
    if (released.kind !== 'released') {
      throw new Error(`the release was refused: ${released.kind}`);
    }
  }

  /**
   * IMJ-93: an attempt of the consumer that is still authorized costs its reservation, since the
   * closing releases only reserved ones. The job's own is ended by `endAttempt`.
   */
  private async settleOthers(scope: JobScope, row: ImageJobRow): Promise<void> {
    const operation = await this.usage.reports.findOperation(scope.tx, {
      operationId: row.operationId,
    });
    const open = operation?.attempts.filter(
      ({ attemptKey, state }) =>
        state === 'authorized' && attemptKey !== toJobAttemptKey(row.id),
    );
    for (const attempt of open ?? []) {
      if (!(await this.settle(scope, attempt, undefined))) {
        console.error(
          `image job: ${row.id} settlement of attempt ${attempt.attemptId} was refused`,
        );
      }
    }
  }

  /** Closes the job's operation; `refused` is the error's text when Usage does not. */
  private async close(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    outcome: 'delivered' | 'failed',
    refused: string,
  ): Promise<void> {
    const closed = await this.usage.operations.closeOperation(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
      outcome,
    });
    if (closed.kind !== 'closed') {
      throw new Error(`${refused}: ${closed.kind}`);
    }
  }

  private async queueKnown(
    { tx }: JobScope,
    { id }: ImageJobRow,
    requestId: string | null,
  ): Promise<void> {
    if (requestId !== null) {
      await this.jobs.queueDisposal(tx, id);
    }
  }

  /** Tells the consumer its subject changed; a lost notice is only a refresh hint (IMJ-92). */
  private async announce(subject: string): Promise<void> {
    try {
      await this.consumer.notify(subject);
    } catch {
      // A lost notice is only a refresh hint.
    }
  }
}
