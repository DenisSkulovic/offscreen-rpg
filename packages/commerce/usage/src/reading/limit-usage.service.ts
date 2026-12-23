import type { Db, Executor } from '@offscreen/db';
import type { DatabaseClockRepository } from '../finance/database-clock.repository.js';
import type { LimitService } from '../limits/limit.service.js';
import type { Mode } from '../finance/usage-value.schema.js';
import type { LimitUsage } from './account-usage.types.js';
import { toLimitUsages } from './limit-usage.mapper.js';

/** What every active limit of a payer counts now. */
export class LimitUsageService {
  constructor(
    private readonly limits: LimitService,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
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
    const at = await this.clock.readTime(db);
    const counted = await this.limits.countActiveLimits(db, {
      mode,
      accountId,
      at,
    });
    return toLimitUsages(counted);
  }
}
