import type { Logger } from '@offscreen/observability';
import type { BillingBrokerClient } from './broker.client.js';
import { toEventMessage } from './dispatch-message.mapper.js';

/** How long the broker has to confirm a message, and to close (BIL-199, BIL-204). */
const TIME_LIMIT_MS = 5000;

/** Hands the id of a stored event to the broker; the stored event stays the repair's. */
export class EventDispatchService {
  constructor(
    private readonly broker: Pick<BillingBrokerClient, 'publish' | 'close'>,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
  ) {}

  /** Never fails and never tries again: a lost message is made good by the repair (BIL-200). */
  async dispatchEvent(eventId: string): Promise<void> {
    try {
      await this.withinTimeLimit(this.broker.publish(toEventMessage(eventId)));
    } catch {
      this.logger?.warn('billing event dispatch failed');
    }
  }

  async close(): Promise<void> {
    // A broker that cannot be told goodbye holds up no stop.
    try {
      await this.withinTimeLimit(this.broker.close());
    } catch {
      this.logger?.warn('billing broker close failed');
    }
  }

  private async withinTimeLimit(work: Promise<void>): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('The broker did not answer in time'));
      }, TIME_LIMIT_MS);
    });
    try {
      await Promise.race([work, expired]);
    } finally {
      clearTimeout(timer);
    }
  }
}
