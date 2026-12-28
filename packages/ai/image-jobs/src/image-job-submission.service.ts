import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import { assertSupplied } from './image-job-composition.rules.js';
import {
  decidePollMs,
  IMAGE_JOB_SIZE,
  readDeadlineMs,
  toJobExecution,
} from './image-job-policy.rules.js';
import {
  decideNextStep,
  decideRefusal,
  decideSendRefusal,
  END,
  SUBMIT,
  toJobStatus,
  toLatestSendMs,
} from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageJobTransactionService } from './image-job-transaction.service.js';
import type {
  ImageGenerators,
  ImageJobRow,
  ImageJobStatus,
  ImageJobStep,
} from './image-job.types.js';

interface Sending {
  readonly generator: ImageGenerator;
  readonly wire: PreparedImageJob;
  readonly signal: AbortSignal;
}

type Words = Pick<Sending, 'generator'> & {
  readonly prompt: string | undefined;
};

/** A job until its provider answers (IMJ-5): authorized, sent at most once and then read. */
export class ImageJobSubmissionService {
  constructor(
    private readonly transactions: ImageJobTransactionService,
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly clock: () => Date,
  ) {
    assertSupplied(generators, 'generator map');
  }

  /** Reserves, then authorizes under the consumer's lock; a refusal spends nothing. */
  async authorize(jobId: string): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    if (row.submission !== 'unsent') {
      return SUBMIT;
    }
    if (!(await this.reserve(row))) {
      return END;
    }
    const attempt = await this.transactions.findAttempt(row);
    if (attempt?.state === 'authorized') {
      return SUBMIT;
    }
    if (attempt?.state !== 'reserved') {
      // Neither reserved nor authorized: not provable unsent, so the job costs its quote and fails.
      return this.transactions.settleAndFail(row, 'no_attempt');
    }
    return (await this.authorizeReserved(row, attempt)) ? SUBMIT : END;
  }

  /** IMJ-15: the one submission of a job; anything not provably unsent costs its quote. */
  async submit(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    return row.submission === 'accepted'
      ? this.poll(row)
      : this.dispatch(row, this.generators[row.route], signal);
  }

  /** One status read of the job: wait and read again, cancel it (its deadline passed) or finish it. */
  async status(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    return decideNextStep(
      await this.readStatus(row, signal),
      decidePollMs(row && this.generators[row.route]),
    );
  }

  /** Reserves the quote; a refusal fails the job with nothing held. */
  private reserve(row: ImageJobRow): Promise<boolean> {
    return this.transactions.inJob(row, 'the reservation', async (scope) => {
      await this.transactions.bind(scope, row);
      const generator = this.generators[row.route];
      if (generator === undefined) {
        await this.transactions.failIn(scope, row, { failure: 'no_generator' });
        return false;
      }
      if (await this.transactions.reserve(scope, row, generator)) {
        return true;
      }
      await this.transactions.failIn(scope, row, { failure: 'not_reserved' });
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
      await this.transactions.failIn(scope, row, {
        failure: refusal,
        attempt: { of: attempt, as: 'release' },
      });
      return false;
    });
  }

  private poll(row: ImageJobRow): ImageJobStep {
    return { next: 'poll', pollMs: decidePollMs(this.generators[row.route]) };
  }

  /** A job not yet accepted: its authorized attempt is sent once, through the gate. */
  private async dispatch(
    row: ImageJobRow,
    generator: ImageGenerator | undefined,
    signal: AbortSignal,
  ): Promise<ImageJobStep> {
    if (row.submission !== 'unsent') {
      return this.transactions.settleAndFail(row);
    }
    const attempt = await this.transactions.findAttempt(row);
    if (attempt?.state !== 'authorized') {
      return this.transactions.settleAndFail(row, 'no_attempt');
    }
    if (generator === undefined) {
      return this.releaseUnsent(row, attempt, 'no_generator');
    }
    const prompt = await this.askPrompt(row, signal);
    const wire = await this.commitGate(row, attempt, { generator, prompt });
    if (wire === 'refused') {
      return END;
    }
    return wire === 'taken'
      ? this.transactions.settleAndFail(row)
      : this.send(row, attempt, { generator, wire, signal });
  }

  /**
   * The transition to `sending` is committed before anything is sent, together with a fresh check
   * of the consumer, the quote and the deadline under the consumer's lock (IMJ-16); a rerun finds
   * the transition and sends nothing. A refused job is released unsent and fails.
   */
  private commitGate(
    row: ImageJobRow,
    attempt: AttemptView,
    { generator, prompt }: Words,
  ): Promise<PreparedImageJob | 'taken' | 'refused'> {
    return this.transactions.inJob(row, 'the send gate', async (scope) => {
      const wire = this.prepare(generator, prompt);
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
    generator: ImageGenerator,
    prompt: string | undefined,
  ): PreparedImageJob | undefined {
    if (prompt === undefined) {
      return undefined;
    }
    try {
      return generator.prepare({ prompt, ...IMAGE_JOB_SIZE });
    } catch {
      return undefined;
    }
  }

  /** What the provider answered decides the release, the settlement or the polling. */
  private async send(
    row: ImageJobRow,
    attempt: AttemptView,
    { generator, wire, signal }: Sending,
  ): Promise<ImageJobStep> {
    const outcome = await generator.submit(wire, {
      permit: () => true,
      signal,
    });
    if (outcome.kind === 'not_sent') {
      return this.releaseUnsent(row, attempt, 'not_sent');
    }
    if (outcome.kind === 'unknown') {
      return this.transactions.settleAndFail({
        ...row,
        requestId: outcome.requestId ?? null,
      });
    }
    await this.recordAccepted(row, outcome.requestId);
    return { next: 'poll', pollMs: decidePollMs(generator) };
  }

  /** The job is proven unsent: its attempt is released and the job fails (IMJ-20). */
  private releaseUnsent(
    row: ImageJobRow,
    attempt: AttemptView,
    failure: ImageJobFailure,
  ): Promise<ImageJobStep> {
    return this.transactions.end(row, {
      failure,
      submission: 'not_sent',
      attempt: { of: attempt, as: 'not_sent' },
    });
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
  ): Promise<ImageJobStatus> {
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
