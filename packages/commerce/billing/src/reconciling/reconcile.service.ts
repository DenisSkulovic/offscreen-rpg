import type { EventProcessingService } from '../events/event-processing.service.js';
import type { OperationService } from '../operating/operation.service.js';
import type { ProjectionSyncService } from '../projection/projection-sync.service.js';
import type { OperationRecoveryService } from './operation-recovery.service.js';
import { readSweepLimit } from './sweep.rules.js';

/* Recovery of lost responses and missed events (BIL-23 to BIL-25), always from Stripe's objects. */

interface ReconcileCounts {
  readonly operations: number;
  readonly events: number;
  readonly checkouts: number;
  readonly customers: number;
}

export class ReconcileService {
  constructor(
    private readonly operations: OperationService,
    private readonly recovery: OperationRecoveryService,
    private readonly events: EventProcessingService,
    private readonly sync: ProjectionSyncService,
  ) {}

  /** One bounded sweep: each phase takes at most `limit` rows, oldest first (BIL-24). */
  async reconcileBilling(limit = 25): Promise<ReconcileCounts> {
    const most = readSweepLimit(limit);
    const operations = await this.recoverOperations(most);
    const events = await this.processEvents(most);
    const checkouts = await this.resolveExpiredCheckouts(most);
    const customers = await this.syncCustomers(most);
    return { operations, events, checkouts, customers };
  }

  private async recoverOperations(limit: number): Promise<number> {
    return this.workThrough(
      await this.operations.listPending(limit),
      (operation) => this.recovery.recoverPending(operation),
    );
  }

  private async processEvents(limit: number): Promise<number> {
    return this.workThrough(
      await this.events.listUnprocessed(limit),
      ({ id }) => this.events.processEvent(id),
    );
  }

  private async resolveExpiredCheckouts(limit: number): Promise<number> {
    return this.workThrough(
      await this.operations.listExpiredCheckouts(limit),
      (operation) => this.recovery.resolveExpired(operation),
    );
  }

  private async syncCustomers(limit: number): Promise<number> {
    return this.workThrough(
      await this.sync.listLeastRecentlySynced(limit),
      ({ id }) => this.sync.syncCustomer(id),
    );
  }

  /** Works through the items in turn; one item's failure never stops the sweep, the next sweep retries it. */
  private async workThrough<T>(
    items: readonly T[],
    work: (item: T) => Promise<unknown>,
  ): Promise<number> {
    for (const item of items) {
      try {
        await work(item);
      } catch {
        // Left for the next sweep.
      }
    }
    return items.length;
  }
}
