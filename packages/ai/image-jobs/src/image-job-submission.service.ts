import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import { assertSupplied } from './image-job-composition.rules.js';
import {
  decidePollMs,
  readDeadlineMs,
  toJobExecution,
  toJobSize,
} from './image-job-policy.rules.js';
import {
  decideRefusal,
  decideSendRefusal,
  ENDED,
  SENT,
  toJobStatus,
  toLatestSendMs,
} from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageJobTransactionService } from './image-job-transaction.service.js';
import type {
  ImageGenerators,
  ImageJobEnd,
  ImageJobNotReady,
  ImageJobOrder,
  ImageJobRow,
} from './image-job.types.js';

interface Sending {
  readonly generator: ImageGenerator;
  readonly wire: PreparedImageJob;
  readonly signal: AbortSignal;
}

type Words = Pick<Sending, 'generator'> & {
  readonly prompt: string | undefined;
};

/** A job until its provider is done (IMJ-5): authorized, sent at most once and then asked about. */
export class ImageJobSubmissionService {
  constructor(
    private readonly transactions: ImageJobTransactionService,
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly clock: () => Date,
  ) {
    assertSupplied(generators, 'generator map');
  }

  /**
   * IMJ-15: authorizes the job and sends it, at most once ever; anything not provably unsent costs
   * its quote. A run after the send only says what became of it.
   */
  async order(jobId: string, signal: AbortSignal): Promise<ImageJobOrder> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return ENDED;
    }
    if (row.submission !== 'unsent') {
      return this.takeUp(row);
    }
    const attempt = await this.authorize(row);
    if (attempt !== undefined) {
      return this.dispatch(row, attempt, signal);
    }
    // Refused, so this run ended the job, unless another one had sent it by then.
    const now = await this.jobs.find(row.id);
    return now?.submission === 'unsent' ? ENDED : this.takeUp(now);
  }

  /** One status read of the job: how it ended, or that it is not done. */
  async wait(
    jobId: string,
    signal: AbortSignal,
  ): Promise<ImageJobEnd | ImageJobNotReady> {
    const row = await this.jobs.find(jobId);
    const status = await this.readStatus(row, signal);
    return status.kind === 'waiting'
      ? {
          kind: 'waiting',
          pollMs: decidePollMs(row && this.generators[row.route]),
        }
      : status;
  }

  /** A job that was sent or ended: an accepted one is waited for, a begun one costs its quote. */
  private async takeUp(row: ImageJobRow | undefined): Promise<ImageJobOrder> {
    if (row?.state !== 'pending') {
      return ENDED;
    }
    return row.submission === 'accepted'
      ? SENT
      : this.transactions.settleAndFail(row);
  }

  /** The job's authorized attempt; none when the job ended instead. */
  private async authorize(row: ImageJobRow): Promise<AttemptView | undefined> {
    const earlier = await this.transactions.findAttempt(row);
    if (earlier?.state === 'authorized') {
      return earlier;
    }
    if (!(await this.reserve(row))) {
      return undefined;
    }
    const attempt = await this.transactions.findAttempt(row);
    if (attempt?.state === 'authorized') {
      // By another run of this step, since the first read: the send gate decides which of them sends.
      return attempt;
    }
    if (attempt?.state !== 'reserved') {
      // Neither reserved nor authorized: not provable unsent, so the job costs its quote and fails.
      await this.transactions.settleAndFail(row, 'no_attempt');
      return undefined;
    }
    return (await this.authorizeReserved(row, attempt)) ? attempt : undefined;
  }

  /** Reserves the quote; a refusal fails the job with nothing held. */
  private reserve(row: ImageJobRow): Promise<boolean> {
    return this.transactions.inJob(row, 'the reservation', async (scope) => {
      await this.transactions.bind(scope, row);
      const generator = this.generators[row.route];
      if (generator === undefined) {
        await this.transactions.failUnsent(scope, row, {
          failure: 'no_generator',
        });
        return false;
      }
      if (await this.transactions.reserve(scope, row, generator)) {
        return true;
      }
      await this.transactions.failUnsent(scope, row, {
        failure: 'not_reserved',
      });
      return false;
    });
  }

  /** IMJ-13: the consumer's `admit` is checked in the finance transaction that authorizes. */
  private authorizeReserved(
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<boolean> {
    return this.transactions.inJob(row, 'the authorization', async (scope) => {
      let refusal: ImageJobFailure | undefined = decideRefusal(
        await this.transactions.admit(scope, row),
      );
      if (refusal === undefined) {
        if (await this.transactions.authorize(scope, row, attempt)) {
          return true;
        }
        refusal = 'not_authorized';
      }
      await this.transactions.failUnsent(scope, row, {
        failure: refusal,
        attempt: { of: attempt, as: 'release' },
      });
      return false;
    });
  }

  /** An authorized job that nobody has sent is sent once, through the gate. */
  private async dispatch(
    row: ImageJobRow,
    attempt: AttemptView,
    signal: AbortSignal,
  ): Promise<ImageJobOrder> {
    const generator = this.generators[row.route];
    if (generator === undefined) {
      return this.releaseUnsent(row, attempt);
    }
    const prompt = await this.askPrompt(row, signal);
    const wire = await this.commitGate(row, attempt, { generator, prompt });
    if (wire === 'refused') {
      return ENDED;
    }
    return wire === 'taken'
      ? this.takeUp(await this.jobs.find(row.id))
      : this.send(row, attempt, { generator, wire, signal });
  }

  /** The route has no generator: the job is released unsent and fails (IMJ-20). */
  private async releaseUnsent(
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<ImageJobOrder> {
    const released = await this.transactions.inJob(row, 'the ending', (scope) =>
      this.transactions.failUnsent(scope, row, {
        failure: 'no_generator',
        submission: 'not_sent',
        attempt: { of: attempt, as: 'not_sent' },
      }),
    );
    return released ? ENDED : this.takeUp(await this.jobs.find(row.id));
  }

  /**
   * The transition to `sending` is committed before anything is sent, together with a fresh check
   * of the consumer, the quote and the deadline under the consumer's lock (IMJ-16). A run that finds
   * the transition made sends and releases nothing (IMJ-19); a refused job is released and fails.
   */
  private commitGate(
    row: ImageJobRow,
    attempt: AttemptView,
    { generator, prompt }: Words,
  ): Promise<PreparedImageJob | 'taken' | 'refused'> {
    return this.transactions.inJob(row, 'the send gate', async (scope) => {
      if (!(await this.transactions.isUnsent(scope, row))) {
        return 'taken';
      }
      const wire = this.prepare(row, { generator, prompt });
      const refusal = decideSendRefusal({
        admission: await this.transactions.admit(scope, row),
        now: this.clock(),
        row,
        quoteMicrousd: wire?.quoteMicrousd,
        reservedMicrousd: attempt.amountMicrousd,
      });
      if (refusal !== undefined || wire === undefined) {
        await this.transactions.failIn(scope, row, {
          failure: refusal ?? 'prompt_unavailable',
          submission: 'not_sent',
          attempt: { of: attempt, as: 'not_sent' },
        });
        return 'refused';
      }
      return (await this.jobs.markSending(scope.tx, row.id)) ? wire : 'taken';
    });
  }

  /** The consumer's words for this submission; after the latest send time it is not asked (IMJ-95). */
  private async askPrompt(
    row: ImageJobRow,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const latest = toLatestSendMs(row);
    if (this.clock().getTime() > latest) {
      return undefined;
    }
    return this.transactions.readPrompt(
      row,
      {
        operationId: row.operationId,
        execution: toJobExecution(row.id),
        deadline: new Date(latest),
      },
      signal,
    );
  }

  /** The wire for the consumer's prompt; none when it gives no text or the generator refuses it (IMJ-23). */
  private prepare(
    row: ImageJobRow,
    { generator, prompt }: Words,
  ): PreparedImageJob | undefined {
    if (prompt === undefined) {
      return undefined;
    }
    try {
      return generator.prepare({ prompt, ...toJobSize(row) });
    } catch {
      return undefined;
    }
  }

  /** What the provider answered decides the release, the settlement or the wait. */
  private async send(
    row: ImageJobRow,
    attempt: AttemptView,
    { generator, wire, signal }: Sending,
  ): Promise<ImageJobOrder> {
    const outcome = await generator.submit(wire, {
      permit: () => true,
      signal,
    });
    if (outcome.kind === 'not_sent') {
      // The transition is this run's own, and it proves that nothing left (IMJ-20).
      return this.transactions.end(row, {
        failure: 'not_sent',
        submission: 'not_sent',
        attempt: { of: attempt, as: 'not_sent' },
      });
    }
    if (outcome.kind === 'unknown') {
      return this.transactions.settleAndFail({
        ...row,
        requestId: outcome.requestId ?? null,
      });
    }
    await this.recordAccepted(row, outcome.requestId);
    return SENT;
  }

  /** The provider's request id is kept on the job as soon as it is known (IMJ-17). */
  private async recordAccepted(
    row: ImageJobRow,
    requestId: string,
  ): Promise<void> {
    if (await this.jobs.markAccepted(row.id, requestId)) {
      return;
    }
    await this.transactions.recordLateRequest(row, requestId);
  }

  /** A read that did not answer is waiting, bounded by the deadline (IMJ-26). */
  private async readStatus(
    row: ImageJobRow | undefined,
    signal: AbortSignal,
  ): Promise<ImageJobEnd | { readonly kind: 'waiting' }> {
    const generator =
      row?.state === 'pending' ? this.generators[row.route] : undefined;
    if (row?.requestId == null || generator === undefined) {
      return { kind: 'lost' };
    }
    if (this.clock().getTime() >= readDeadlineMs(row)) {
      return { kind: 'timeout' };
    }
    return toJobStatus(await generator.status(row.requestId, { signal }));
  }
}
