import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import { IMAGE_JOB_SIZE } from './image-job-policy.rules.js';
import { decideSendRefusal } from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageJobRow, JobScope } from './image-job.types.js';
import type { JobEndingService } from './job-ending.service.js';
import type { JobTransactionService } from './job-transaction.service.js';

/** The commit that lets a job be sent. */
export class ImageSendGateService {
  constructor(
    private readonly transactions: JobTransactionService,
    private readonly jobs: ImageJobRepository,
    private readonly ending: JobEndingService,
    private readonly clock: () => Date,
  ) {}

  /**
   * The transition to `sending` is committed before anything is sent, together with a fresh check
   * of the consumer, the prompt, the quote and the deadline under the consumer's lock (MEX-35); a
   * rerun finds the transition and sends nothing. A refused job is released unsent and fails.
   */
  commit(
    row: ImageJobRow,
    attempt: AttemptView,
    generator: ImageGenerator,
  ): Promise<PreparedImageJob | 'taken' | 'refused'> {
    return this.transactions.inJob(row, 'the send gate', async (scope) => {
      const wire = await this.prepare(scope, row, generator);
      const refusal = decideSendRefusal({
        admission: await this.transactions.admit(scope, row),
        now: this.clock(),
        row,
        quoteMicrousd: wire?.quoteMicrousd,
        reservedMicrousd: attempt.amountMicrousd,
      });
      if (refusal !== undefined || wire === undefined) {
        await this.ending.failIn(scope, row, {
          failure: refusal ?? 'prompt_unavailable',
          submission: 'not_sent',
          attempt: { of: attempt, as: 'not_sent' },
        });
        return 'refused';
      }
      return (await this.jobs.markSending(scope.tx, row.id)) ? wire : 'taken';
    });
  }

  /** The wire for the consumer's prompt; none when it gives no text or the generator refuses it (MEX-37). */
  private async prepare(
    scope: JobScope,
    row: ImageJobRow,
    generator: ImageGenerator,
  ): Promise<PreparedImageJob | undefined> {
    const prompt = await this.transactions.readPrompt(scope, row);
    if (prompt === undefined) {
      return undefined;
    }
    try {
      return generator.prepare({ prompt, ...IMAGE_JOB_SIZE });
    } catch {
      return undefined;
    }
  }
}
