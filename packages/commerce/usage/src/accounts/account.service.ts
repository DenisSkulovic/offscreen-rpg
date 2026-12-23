import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import { denied, type Refusal } from '../finance/refusal.rules.js';
import type { AccountRepository } from './account.repository.js';
import { userInput } from './account.schema.js';

/* Paying accounts (USG-1, USG-2): one per user. */

export interface Payer {
  readonly status: 'payer';
  readonly accountId: string;
}

export interface CreatedAccount {
  readonly status: 'account';
  readonly accountId: string;
}

export class AccountService {
  constructor(private readonly accounts: AccountRepository) {}

  /** USG-1: the user's account, locked for the rest of the transaction. */
  async lockPayer(
    tx: Tx,
    fin: FinanceLock,
    userId: string,
  ): Promise<Payer | Refusal> {
    fin.assertHolds(tx);
    if (!userInput.safeParse(userId).success) {
      return denied('invalid_input');
    }
    const account = await this.accounts.lockByUser(tx, userId);
    return account === undefined
      ? denied('payer_missing')
      : { status: 'payer', accountId: account.id };
  }

  /** USG-2: the user's account, created when there is none. */
  async createAccount(
    tx: Tx,
    fin: FinanceLock,
    userId: string,
  ): Promise<CreatedAccount | Refusal> {
    fin.assertHolds(tx);
    if (!userInput.safeParse(userId).success) {
      return denied('invalid_input');
    }
    await this.accounts.insertIfAbsent(tx, userId);
    const account = await this.accounts.findByUser(tx, userId);
    if (account === undefined) {
      throw new Error('the account was neither inserted nor found');
    }
    return { status: 'account', accountId: account.id };
  }
}
