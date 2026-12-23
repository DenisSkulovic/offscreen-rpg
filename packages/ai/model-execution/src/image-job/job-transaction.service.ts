import type { ModelFinanceService } from '../settling/finance.service.js';
import { assertHooks } from './image-job-composition.rules.js';
import { ImageJobUnacknowledged } from './image-job.errors.js';
import type {
  Admission,
  ImageJobConsumer,
  ImageJobOutcome,
  ImageJobRow,
  JobScope,
} from './image-job.types.js';
import { JobNoticeState } from './job-notice.state.js';

/** The one finance transaction shape of a job, and what it asks and tells the consumer in it. */
export class JobTransactionService {
  constructor(
    private readonly finance: ModelFinanceService,
    private readonly consumer: ImageJobConsumer,
  ) {
    assertHooks(consumer);
  }

  /** Runs `work` in one finance transaction that holds the consumer's lock after Usage's. */
  async inJob<T>(
    row: ImageJobRow,
    what: string,
    work: (scope: JobScope) => Promise<T>,
  ): Promise<T> {
    const notice = new JobNoticeState();
    const result = await this.finance.transaction(async (tx, fin) => {
      notice.finished = false;
      await this.consumer.lock(tx, row.subject);
      return work({ tx, fin, notice });
    });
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
    return this.consumer.admit(tx, row.subject);
  }

  readPrompt({ tx }: JobScope, row: ImageJobRow): Promise<string | undefined> {
    return this.consumer.prompt(tx, row.subject);
  }

  /** Tells the consumer the job's end; the job tells its readers after the commit (MEX-44). */
  async tellEnd(
    { tx, notice }: JobScope,
    row: ImageJobRow,
    outcome: ImageJobOutcome,
  ): Promise<void> {
    await this.consumer.finish(tx, row.subject, outcome);
    notice.finished = true;
  }

  /** Tells the consumer its subject changed; a lost notice is only a refresh hint (MEX-44). */
  private async announce(subject: string): Promise<void> {
    try {
      await this.consumer.notify(subject);
    } catch {
      // A lost notice is only a refresh hint.
    }
  }
}
