import type { Db, Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type DenyReason,
  type Refusal,
} from '../finance/refusal.types.js';
import type { AccountRepository } from './account.repository.js';
import {
  freezeRefusal,
  payerRefusal,
  replayedFreeze,
} from './account.rules.js';
import {
  setFreezeInput,
  userInput,
  type SetFreezeInput,
} from './account.schema.js';
import type { FreezeState } from './account.types.js';

export interface Payer {
  readonly status: 'payer';
  readonly accountId: string;
}

export interface CreatedAccount {
  readonly status: 'account';
  readonly accountId: string;
}

type ParsedFreeze = ReturnType<typeof setFreezeInput.parse>;

type FreezeAnswer =
  | { readonly status: 'set' | 'existing'; readonly version: number }
  | Refusal
  | Conflict;

/**
 * Who pays: one paying account per user (USG-1, USG-2), the operator's freeze of an account or of
 * the platform (USG-69, USG-70), and whether a payer may spend now.
 */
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

  /** USG-69: records one freeze or unfreeze against the current freeze version. */
  async setFreeze(
    tx: Tx,
    fin: FinanceLock,
    input: SetFreezeInput,
  ): Promise<FreezeAnswer> {
    fin.assertHolds(tx);
    const parsed = setFreezeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const change = parsed.data;
    const replay = replayedFreeze(
      await this.accounts.findFreezeByChangeId(tx, change.changeId),
      change,
    );
    return replay ?? this.recordFreeze(tx, change);
  }

  /** USG-13, USG-70: why the account cannot spend, or undefined when it can. */
  async readSpendingRefusal(
    tx: Tx,
    accountId: string,
  ): Promise<DenyReason | undefined> {
    return payerRefusal({
      exists: await this.accounts.accountExists(tx, accountId),
      frozen: await this.isFrozen(tx, accountId),
    });
  }

  /** USG-36: the platform's freeze alone. */
  readPlatformFreeze(db: Db): Promise<FreezeState | null> {
    return this.accounts.findLatestFreeze(db, null);
  }

  private async recordFreeze(
    tx: Tx,
    change: ParsedFreeze,
  ): Promise<FreezeAnswer> {
    const { changeId, accountId, frozen, operatorId, reason } = change;
    const subjectExists =
      accountId === null || (await this.accounts.accountExists(tx, accountId));
    const current = await this.accounts.findLatestFreeze(tx, accountId);
    const refusal = freezeRefusal(change, {
      subjectExists,
      currentVersion: current?.version ?? null,
    });
    if (refusal !== undefined) {
      return denied(refusal);
    }
    const version = (current?.version ?? 0) + 1;
    await this.accounts.insertFreeze(tx, {
      changeId,
      accountId,
      version,
      frozen,
      operatorId,
      reason,
    });
    return { status: 'set', version };
  }

  /** USG-70: whether the platform or the account is frozen, asked in that order. */
  private async isFrozen(tx: Tx, accountId: string): Promise<boolean> {
    for (const subject of [null, accountId]) {
      if (
        (await this.accounts.findLatestFreeze(tx, subject))?.frozen === true
      ) {
        return true;
      }
    }
    return false;
  }
}
