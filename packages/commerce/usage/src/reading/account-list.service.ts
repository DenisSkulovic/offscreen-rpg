import type { Db, Executor } from '@offscreen/db';
import type { AccountRepository } from '../accounts/account.repository.js';
import type { FreezeRepository } from '../freezing/freeze.repository.js';
import type { ReconciliationRepository } from '../reconciling/reconciliation.repository.js';
import type { Mode } from '../values/usage-value.schema.js';
import type { ListedAccount, ModeTotals } from './account-list.types.js';
import type { AccountTotalsRepository } from './account-totals.repository.js';

export class AccountListService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly totals: AccountTotalsRepository,
    private readonly freezes: FreezeRepository,
    private readonly reconciliations: ReconciliationRepository,
  ) {}

  /** USG-71: one page of accounts in user-identifier order, strictly after `after`. */
  listUsageAccounts(
    db: Db,
    { after, limit }: { readonly after: string | null; readonly limit: number },
  ): Promise<readonly ListedAccount[]> {
    const size = Math.min(Math.max(Math.trunc(limit), 1), 100);
    return db.transaction((tx) => this.readPage(tx, after, size), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  private async readPage(
    db: Executor,
    after: string | null,
    size: number,
  ): Promise<ListedAccount[]> {
    const accounts = await this.accounts.readPage(db, after, size);
    const totals = await this.readTotals(
      db,
      accounts.map((a) => a.id),
    );
    const listed: ListedAccount[] = [];
    for (const account of accounts) {
      const freeze = await this.freezes.findLatest(db, account.id);
      listed.push({
        userId: account.userId,
        createdAt: account.createdAt,
        frozen: freeze?.frozen ?? false,
        modes: {
          scripted: totals(account.id, 'scripted'),
          live: totals(account.id, 'live'),
        },
      });
    }
    return listed;
  }

  private async readTotals(db: Executor, ids: readonly string[]) {
    const allowances = await this.totals.readAllowances(db, ids);
    const spent = await this.totals.readSpent(db, ids);
    const provisional = await this.reconciliations.readProvisional(db, ids);
    return (accountId: string, mode: Mode): ModeTotals => ({
      allowanceMicrousd:
        allowances.find((l) => l.accountId === accountId && l.mode === mode)
          ?.amountMicrousd ?? null,
      spentMicrousd:
        spent.find((m) => m.accountId === accountId && m.mode === mode)
          ?.settledMicrousd ?? 0n,
      provisionalMicrousd: provisional(accountId, mode),
    });
  }
}
