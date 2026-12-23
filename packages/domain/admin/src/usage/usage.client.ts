import type { Db, Tx } from '@offscreen/db';
import type {
  AdministrationServices,
  FinanceLock,
  Mode,
} from '@offscreen/usage/administration';
import { sql } from 'drizzle-orm';
import { toDrizzle } from '../db/drizzle.mapper.js';

type Scope = Parameters<
  AdministrationServices['accountSpending']['readAccountSpending']
>[1]['after'];
type FreezeInput = Parameters<
  AdministrationServices['freezes']['setFreeze']
>[2];
type LimitInput = Parameters<AdministrationServices['limits']['setLimit']>[2];

/** Every call Admin makes to Usage, through the `game_admin_allowance` login. */
export class UsageClient {
  constructor(
    private readonly usageDb: Db,
    private readonly usage: AdministrationServices,
  ) {}

  /** Usage's finance transaction, bounded to Admin's 5 s before the body runs. */
  transact<T>(body: (tx: Tx, fin: FinanceLock) => Promise<T>) {
    return this.usage.finance.financeTransaction(
      this.usageDb,
      async (tx, fin) => {
        await toDrizzle(tx).execute(sql`set local transaction_timeout = '5s'`);
        return body(tx, fin);
      },
    );
  }

  readAccountUsage(userId: string, mode: Mode) {
    return this.usage.accountUsage.readAccountUsage(this.usageDb, {
      userId,
      mode,
    });
  }

  readAccountSpending(userId: string, mode: Mode, after: Scope, limit: number) {
    return this.usage.accountSpending.readAccountSpending(this.usageDb, {
      userId,
      mode,
      after,
      limit,
    });
  }

  readPlatformFreeze() {
    return this.usage.freezes.readPlatformFreeze(this.usageDb);
  }

  listAccounts(after: string | null, limit: number) {
    return this.usage.accountList.listUsageAccounts(this.usageDb, {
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
    return this.usage.freezes.setFreeze(tx, fin, input);
  }
}
