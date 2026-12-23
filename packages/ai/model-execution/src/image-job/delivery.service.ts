import { decideRefusal } from './image-job-step.rules.js';
import type { ImageJobFailure } from './failures.types.js';
import type { ImageStoreService } from './image-store.service.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  AcquireImage,
  ImageJobRow,
  StoredImage,
} from './image-job.types.js';
import type { JobFundingService } from './job-funding.service.js';
import type { JobTransactionService } from './job-transaction.service.js';

/** Stores a settled job's image and delivers it to the consumer. */
export class ImageDeliveryService {
  constructor(
    private readonly transactions: JobTransactionService,
    private readonly funding: JobFundingService,
    private readonly jobs: ImageJobRepository,
    private readonly images: ImageStoreService,
  ) {}

  /** The reason the image could not be stored and delivered, or none. */
  async storeAndDeliver(
    row: ImageJobRow,
    acquire: AcquireImage,
    signal: AbortSignal,
  ): Promise<ImageJobFailure | undefined> {
    // A subject gone or stopped meanwhile stores nothing; the lock in `deliver` decides the rest.
    const refusal = await this.transactions.inJob(
      row,
      'the storage check',
      async (scope) => decideRefusal(await this.transactions.admit(scope, row)),
    );
    if (refusal !== undefined) {
      return refusal;
    }
    const stored = await this.images.store(row.id, acquire, signal);
    return typeof stored === 'string' ? stored : this.deliver(row, stored);
  }

  /** Delivers under the consumer's lock: it continues, delivery is clear in Usage, then delivered (MEX-43). */
  private deliver(
    row: ImageJobRow,
    stored: StoredImage,
  ): Promise<ImageJobFailure | undefined> {
    return this.transactions.inJob(row, 'the delivery', async (scope) => {
      const refusal = decideRefusal(await this.transactions.admit(scope, row));
      if (refusal !== undefined) {
        return refusal;
      }
      if (!(await this.funding.isDeliverable(scope, row))) {
        return 'delivery_blocked';
      }
      if (!(await this.jobs.markDelivered(scope.tx, row.id, stored))) {
        return 'not_settled';
      }
      await this.funding.closeDelivered(scope, row);
      await this.transactions.tellEnd(scope, row, { kind: 'delivered' });
      return undefined;
    });
  }
}
