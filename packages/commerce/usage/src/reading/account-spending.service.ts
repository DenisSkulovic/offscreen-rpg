import type { Db } from '@offscreen/db';
import type { AccountRepository } from '../accounts/account.repository.js';
import { denied } from '../finance/refusal.types.js';
import type { AccountSpendingRepository } from './account-spending.repository.js';
import type { AccountSpending } from './account-usage.types.js';
import { spendingInput, type SpendingInput } from './spending.schema.js';

export class AccountSpendingService {
  constructor(
    private readonly accounts: Pick<AccountRepository, 'findByUser'>,
    private readonly spending: Pick<AccountSpendingRepository, 'readPage'>,
  ) {}

  /**
   * USG-65: one page of an account's scopes in `mode`, ordered by the stored scope key (an absent
   * part first), strictly after the scope `after` names. A page shorter than `limit` is the last.
   */
  async readAccountSpending(
    db: Db,
    input: SpendingInput,
  ): Promise<AccountSpending> {
    const parsed = spendingInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { userId, mode, after, limit } = parsed.data;
    return db.transaction(
      async (tx) => {
        const account = await this.accounts.findByUser(tx, userId);
        if (account === undefined) {
          return { status: 'account_missing' };
        }
        const rows = await this.spending.readPage(tx, {
          accountId: account.id,
          mode,
          after,
          limit,
        });
        return {
          status: 'page',
          scopes: rows.map((m) => ({
            source: m.source,
            provider: m.provider,
            item: m.item,
            settledMicrousd: m.settledMicrousd,
            heldMicrousd: m.heldMicrousd,
          })),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
