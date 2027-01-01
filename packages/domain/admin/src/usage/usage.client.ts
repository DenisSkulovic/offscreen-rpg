import type { Db, Tx } from '@offscreen/db';
import type {
  AdministrationServices,
  FinanceLock,
  Mode,
} from '@offscreen/usage/administration';
import { sql } from 'drizzle-orm';

type Scope = Parameters<
  AdministrationServices['reports']['readAccountSpending']
>[1]['after'];
type AccountPosition = Parameters<
  AdministrationServices['reports']['listUsageAccounts']
>[1]['after'];
type FreezeInput = Parameters<
  AdministrationServices['accounts']['setFreeze']
>[2];
type LimitInput = Parameters<AdministrationServices['limits']['setLimit']>[2];

/** How long the transaction of one change may take (AD-65). */
const CHANGE_LIMIT_MS = 5000;

/** Every call Admin makes to Usage, through the `game_admin_allowance` login. */
export class UsageClient {
  constructor(
    private readonly usageDb: Db,
    private readonly usage: AdministrationServices,
    private readonly changeLimitMs: number = CHANGE_LIMIT_MS,
  ) {}

  /**
   * Usage's finance transaction, bounded to Admin's limit before the body runs. It names no payer: a
   * limit or a freeze moves nobody's money.
   */
  transact<T>(body: (tx: Tx, fin: FinanceLock) => Promise<T>) {
    return this.usage.finance.financeTransaction(
      this.usageDb,
      'nobody',
      async (tx, fin) => {
        // The connection has a longer limit already, and the server ignores a shorter one set
        // over it until it is lifted.
        await tx.execute(sql`set local transaction_timeout = 0`);
        await tx.execute(
          sql`select set_config('transaction_timeout', ${this.changeLimitMs.toString()}, true)`,
        );
        return body(tx, fin);
      },
    );
  }

  readAccountUsage(userId: string, mode: Mode) {
    return this.usage.reports.readAccountUsage(this.usageDb, {
      userId,
      mode,
    });
  }

  readAccountSpending(userId: string, mode: Mode, after: Scope, limit: number) {
    return this.usage.reports.readAccountSpending(this.usageDb, {
      userId,
      mode,
      after,
      limit,
    });
  }

  readAccountFreeze(userId: string) {
    return this.usage.reports.findAccountFreeze(this.usageDb, { userId });
  }

  readPlatformFreeze() {
    return this.usage.reports.findPlatformFreeze(this.usageDb);
  }

  listAccounts(after: AccountPosition | null, limit: number) {
    return this.usage.reports.listUsageAccounts(this.usageDb, {
      after,
      limit,
    });
  }

  createAccount(
    tx: Tx,
    fin: FinanceLock,
    userId: string,
  ): ReturnType<AdministrationServices['accounts']['createAccount']> {
    return this.usage.accounts.createAccount(tx, fin, userId);
  }

  setLimit(tx: Tx, fin: FinanceLock, input: LimitInput) {
    return this.usage.limits.setLimit(tx, fin, input);
  }

  setFreeze(tx: Tx, fin: FinanceLock, input: FreezeInput) {
    return this.usage.accounts.setFreeze(tx, fin, input);
  }
}
