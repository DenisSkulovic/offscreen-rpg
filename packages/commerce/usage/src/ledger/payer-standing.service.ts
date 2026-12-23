import type { Tx } from '@offscreen/db';
import type { DenyReason } from '../finance/refusal.rules.js';
import type { FreezeService } from '../freezing/freeze.service.js';
import { payerRefusal } from '../operating/operation.rules.js';
import type { LedgerRepository } from './ledger.repository.js';

export class PayerStandingService {
  constructor(
    private readonly ledger: LedgerRepository,
    private readonly freezes: Pick<FreezeService, 'isFrozen'>,
  ) {}

  /** Why the account cannot spend, or undefined when it can. */
  async readRefusal(
    tx: Tx,
    accountId: string,
  ): Promise<DenyReason | undefined> {
    return payerRefusal({
      exists: await this.ledger.accountExists(tx, accountId),
      frozen: await this.freezes.isFrozen(tx, accountId),
    });
  }
}
