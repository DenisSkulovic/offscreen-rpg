import type { Db, Executor } from '@offscreen/db';
import type { AccountRepository } from '../accounts/account.repository.js';
import type { FreezeRepository } from '../freezing/freeze.repository.js';
import type { ReconciliationRepository } from '../reconciling/reconciliation.repository.js';
import type { Mode } from '../values/usage-value.schema.js';
import type { AccountUsage } from './account-usage.types.js';
import type { LimitUsageService } from './limit-usage.service.js';

interface AccountMode {
  readonly userId: string;
  readonly mode: Mode;
}

export class AccountUsageService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly limits: LimitUsageService,
    private readonly freezes: FreezeRepository,
    private readonly reconciliations: ReconciliationRepository,
  ) {}

  /** USG-36: an account's limits and spending in one mode, as of one moment. */
  readAccountUsage(db: Db, input: AccountMode): Promise<AccountUsage> {
    return db.transaction((tx) => this.readWithin(tx, input), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  private async readWithin(
    db: Executor,
    { userId, mode }: AccountMode,
  ): Promise<AccountUsage> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { status: 'account_missing' };
    }
    const limits = await this.limits.readLimits(db, mode, account.id);
    const provisional = await this.reconciliations.readProvisional(db, [
      account.id,
    ]);
    return {
      status: 'account',
      accountId: account.id,
      freeze: await this.freezes.findLatest(db, account.id),
      mode,
      provisionalMicrousd: provisional(account.id, mode),
      limits,
    };
  }
}
