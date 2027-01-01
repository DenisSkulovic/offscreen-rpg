import type { Tx } from '@offscreen/db';
import type { CheckoutRepository } from './checkout.repository.js';

/**
 * Orders the end of an account's membership. It needs no Stripe, so the order is stored also
 * where payments are off (BIL-208).
 */
export class MembershipEndingService {
  constructor(private readonly records: CheckoutRepository) {}

  /** In the caller's transaction, which holds the account's lock until it ends (BIL-205, BIL-207). */
  async endMembership(tx: Tx, userId: string): Promise<void> {
    await this.records.lockAccount(tx, userId);
    await this.records.insertEnding(tx, userId);
  }
}
