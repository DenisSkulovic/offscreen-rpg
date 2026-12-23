import type { Db, Executor } from '@offscreen/db';
import type { LimitCountingService } from '../counting/limit-counting.service.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { Mode } from '../values/usage-value.schema.js';
import type { LimitUsage } from './account-usage.types.js';
import { toLimitUsages } from './limit-usage.mapper.js';

/** What every active limit of a payer counts now. */
export class LimitUsageService {
  constructor(
    private readonly counting: LimitCountingService,
    private readonly ledger: Pick<LedgerRepository, 'readClockTime'>,
  ) {}

  /**
   * USG-36: the platform's part of the account read alone, for trusted provisioning, which reads
   * the platform's limits before any account exists.
   */
  readPlatformLimits(
    db: Db,
    input: { readonly mode: Mode },
  ): Promise<{ readonly mode: Mode; readonly limits: readonly LimitUsage[] }> {
    return db.transaction(
      async (tx) => ({
        mode: input.mode,
        limits: await this.readLimits(tx, input.mode, null),
      }),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /** The limits of the account (and the platform's), or the platform's alone for null. */
  async readLimits(
    db: Executor,
    mode: Mode,
    accountId: string | null,
  ): Promise<LimitUsage[]> {
    const at = await this.ledger.readClockTime(db);
    const counted = await this.counting.countLimits(
      db,
      { mode, accountId, at },
      await this.counting.readActiveLimits(db, mode, accountId),
    );
    return toLimitUsages(counted);
  }
}
