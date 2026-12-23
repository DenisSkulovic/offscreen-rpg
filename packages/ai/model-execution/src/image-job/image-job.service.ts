import type { Db, Tx } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { ObjectStorage } from '@offscreen/object-storage';
import type {
  AttemptView,
  FinanceLock,
  Outcome,
  UsageServices,
} from '@offscreen/usage/composition';
import { createHash, randomUUID } from 'node:crypto';
import type { ImageJobFailure } from '../db/image-job-failure.types.js';
import {
  toReservationOutcome,
  toSettlementWarning,
  toStatedOutcome,
} from '../money/attempt-outcome.rules.js';
import { assertHooks } from './image-job-composition.rules.js';
import {
  IMAGE_JOB_DEADLINE_MS,
  imageJobAllocation,
  imageJobQuote,
  toImageObjectKey,
  toJobAttemptKey,
  toJobExecution,
} from './image-job-policy.rules.js';
import { END, toUnprovenEnding } from './image-job-step.rules.js';
import { ImageJobUnacknowledged } from './image-job.errors.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  Admission,
  AttemptEnding,
  ImageGenerators,
  ImageJobConsumer,
  ImageJobOutcome,
  ImageJobRow,
  ImageJobStep,
  JobEnding,
  JobImage,
  JobScope,
} from './image-job.types.js';
import { JobNoticeState } from './job-notice.state.js';

export interface NewImageJob {
  readonly operationId: string;
  /** Names the consumer, so that each lists only its own jobs (MEX-50). */
  readonly consumer: string;
  readonly subject: string;
  readonly route: string;
  readonly now: Date;
}

/**
 * A job's records, the quote and image a consumer asks of it and, for a composition with the
 * consumer's hooks, its one finance transaction, what
 * it asks and tells the consumer in it, the job's money in Usage and how a job ends without an image:
 * the attempt is settled or released first, then the job and its operation close, then the consumer
 * is told (MEX-43).
 */
export class ImageJobService {
  constructor(
    private readonly db: Db,
    private readonly usage: Pick<
      UsageServices,
      'finance' | 'reports' | 'operations' | 'attempts' | 'settlement'
    >,
    /** `records-only` composes without hooks, to open, list and queue jobs; no step of a job runs. */
    private readonly consumer: ImageJobConsumer | 'records-only',
    private readonly jobs: ImageJobRepository,
    /** By route key; a composition without them quotes nothing. */
    private readonly generators: ImageGenerators = {},
    /** A composition without it reads no image. */
    private readonly storage?: ObjectStorage,
  ) {
    if (consumer !== 'records-only') {
      assertHooks(consumer);
    }
  }

  /** MEX-28: what a job of the route costs and allocates; nothing without its generator. */
  quote(route: string) {
    const generator = Object.hasOwn(this.generators, route)
      ? this.generators[route]
      : undefined;
    if (generator === undefined) {
      return undefined;
    }
    return {
      quoteMicrousd: imageJobQuote(generator),
      allocation: imageJobAllocation(generator),
    };
  }

  /**
   * MEX-28: records one job in the consumer's transaction, after its Usage operation is open. The
   * route names the generator and is fixed from here on. Returns the job's id.
   */
  async open(tx: Tx, { now, ...job }: NewImageJob): Promise<string> {
    const id = randomUUID();
    await this.jobs.insert(tx, {
      id,
      ...job,
      deadline: new Date(now.getTime() + IMAGE_JOB_DEADLINE_MS).toISOString(),
    });
    return id;
  }

  /** MEX-50: the consumer's jobs not yet ended, oldest first, up to `limit`. */
  listPending(
    consumer: string,
    limit: number,
  ): Promise<{ jobId: string; subject: string }[]> {
    return this.jobs.listPending(consumer, limit);
  }

  /** MEX-47: queues the listed jobs that reached the provider, in the consumer's own transaction. */
  async queueDisposals(tx: Tx, jobIds: readonly string[]): Promise<void> {
    if (jobIds.length === 0) {
      return;
    }
    for (const { id, requestId, route } of await this.jobs.findReached(
      tx,
      jobIds,
    )) {
      if (requestId !== null) {
        await this.jobs.queueDisposal(tx, { id, requestId, route });
      }
    }
  }

  /**
   * MEX-46: the delivered image of a job, or `not_found` when the job has none, the object is
   * absent or its digest differs from the recorded one.
   */
  async read(jobId: string): Promise<JobImage | 'not_found'> {
    if (this.storage === undefined) {
      return 'not_found';
    }
    const job = await this.jobs.find(jobId);
    if (
      job?.state !== 'delivered' ||
      job.contentType === null ||
      job.byteSize === null
    ) {
      return 'not_found';
    }
    let bytes: Uint8Array;
    try {
      bytes = await this.storage.get(toImageObjectKey(job.id), job.byteSize);
    } catch {
      console.error(`image job: the image of ${job.id} could not be read`);
      return 'not_found';
    }
    if (createHash('sha256').update(bytes).digest('hex') !== job.imageSha256) {
      console.error(
        `image job: the image of ${job.id} does not match its digest`,
      );
      return 'not_found';
    }
    return { bytes, contentType: job.contentType };
  }

  /** Runs `work` in one finance transaction that holds the consumer's lock after Usage's. */
  async inJob<T>(
    row: ImageJobRow,
    what: string,
    work: (scope: JobScope) => Promise<T>,
  ): Promise<T> {
    const notice = new JobNoticeState();
    const consumer = this.requireHooks();
    const result = await this.usage.finance.financeTransaction(
      this.db,
      async (tx, fin) => {
        notice.finished = false;
        await consumer.lock(tx, row.subject);
        return work({ tx, fin, notice });
      },
    );
    if (result.status !== 'committed') {
      throw new ImageJobUnacknowledged(what);
    }
    if (notice.finished) {
      await this.announce(row.subject);
    }
    return result.value;
  }

  /** The consumer's answer for the job's subject now (MEX-32). */
  admit({ tx }: JobScope, row: ImageJobRow): Promise<Admission> {
    return this.requireHooks().admit(tx, row.subject);
  }

  readPrompt({ tx }: JobScope, row: ImageJobRow): Promise<string | undefined> {
    return this.requireHooks().prompt(tx, row.subject);
  }

  /** Tells the consumer the job's end; the job tells its readers after the commit (MEX-44). */
  async tellEnd(
    { tx, notice }: JobScope,
    row: ImageJobRow,
    outcome: ImageJobOutcome,
  ): Promise<void> {
    await this.requireHooks().finish(tx, row.subject, outcome);
    notice.finished = true;
  }

  /** The job's one Usage attempt, once it is reserved. */
  async findAttempt(row: ImageJobRow): Promise<AttemptView | undefined> {
    const operation = await this.usage.reports.readOperation(this.db, {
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
    if (bound.status !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.status}`);
    }
  }

  /** Reserves the quote under the job's own execution; false when Usage refuses. */
  async reserve(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    generator: ImageGenerator,
  ): Promise<boolean> {
    const { maxMicrousd, ...allocation } = imageJobAllocation(generator);
    const reserved = await this.usage.attempts.reserveAttempt(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
      attemptKey: toJobAttemptKey(row.id),
      ...allocation,
      amountMicrousd: maxMicrousd,
    });
    return reserved.status === 'reserved' || reserved.status === 'existing';
  }

  async authorize(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<boolean> {
    const granted = await this.usage.attempts.authorizeAttempt(tx, fin, {
      attemptId: attempt.attemptId,
      execution: toJobExecution(row.id),
    });
    return granted.status === 'authorized';
  }

  /** Settles what the job cost; true only when Usage took it (MEX-40). */
  async settle(
    { tx, fin }: JobScope,
    attempt: AttemptView,
    charge: ChargeEvidence | undefined,
  ): Promise<boolean> {
    const { attemptId, amountMicrousd } = attempt;
    const stated = toStatedOutcome(charge);
    if (stated !== undefined) {
      const settled = await this.settleAttempt(tx, fin, attemptId, stated);
      if (settled.status === 'settled') {
        return true;
      }
      console.error(
        `usage attempt ${attemptId}: the stated cost was refused (${settled.reason}; USD ${stated.costUsd}, effect ${stated.effectId})`,
      );
    }
    const settled = await this.settleAttempt(
      tx,
      fin,
      attemptId,
      toReservationOutcome(amountMicrousd),
    );
    return settled.status === 'settled';
  }

  /**
   * The job fails and its operation closes as failed. A subject that is gone is finished with
   * nothing, and what the job stored is queued for disposal (MEX-43, MEX-47).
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

  /** Ends the job in its own transaction. */
  async end(row: ImageJobRow, ending: JobEnding): Promise<ImageJobStep> {
    await this.inJob(row, 'the ending', (scope) =>
      this.failIn(scope, row, ending),
    );
    return END;
  }

  /** Ends a job not provably unsent: its attempt, when it has one, costs its quote (MEX-36). */
  async settleAndFail(
    row: ImageJobRow,
    failure: ImageJobFailure = 'submission_unknown',
  ): Promise<ImageJobStep> {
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
    const ready = await this.usage.operations.deliverability(tx, fin, {
      operationId: row.operationId,
    });
    return ready.status === 'clear';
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
   * job is queued for disposal, since nothing will ever read it (MEX-35).
   */
  async recordLateRequest(row: ImageJobRow, requestId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.jobs.recordLateRequestId(tx, row.id, requestId);
      await this.jobs.queueDisposal(tx, {
        id: row.id,
        requestId,
        route: row.route,
      });
    });
  }

  private requireHooks(): ImageJobConsumer {
    if (this.consumer === 'records-only') {
      throw new TypeError('image job: this composition has no consumer hooks');
    }
    return this.consumer;
  }

  /** Settles an attempt; what Usage warns of is logged and holds nothing (MEX-13). */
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
    if (settled.status === 'settled' && settled.warnings.length > 0) {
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
        // The job still ends (MEX-40).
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
    if (released.status !== 'released') {
      throw new Error(`the release was refused: ${released.status}`);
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
    if (closed.status !== 'closed') {
      throw new Error(`${refused}: ${closed.status}`);
    }
  }

  private async queueKnown(
    { tx }: JobScope,
    { id, route }: ImageJobRow,
    requestId: string | null,
  ): Promise<void> {
    if (requestId !== null) {
      await this.jobs.queueDisposal(tx, { id, requestId, route });
    }
  }

  /** Tells the consumer its subject changed; a lost notice is only a refresh hint (MEX-44). */
  private async announce(subject: string): Promise<void> {
    try {
      await this.requireHooks().notify(subject);
    } catch {
      // A lost notice is only a refresh hint.
    }
  }
}
