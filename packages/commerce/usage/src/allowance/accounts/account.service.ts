import type { Executor, Tx } from '@offscreen/db';
import type { FinanceLockRepository } from '../../transaction/finance-lock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import { refused } from '../../transaction/refusal.rules.js';
import type {
  Conflict,
  RefusalCode,
  Refusal,
} from '../../transaction/refusal.rules.js';
import type { AccountRepository } from './account.repository.js';
import {
  freezeRefusal,
  payerRefusal,
  replayedFreeze,
} from './account.rules.js';
import { setFreezeInput, userInput } from './account.schema.js';
import type { SetFreezeInput } from './account.schema.js';

interface Payer {
  readonly kind: 'payer';
  readonly accountId: string;
}

interface CreatedAccount {
  readonly kind: 'account';
  readonly accountId: string;
}

type ParsedFreeze = ReturnType<typeof setFreezeInput.parse>;

type FreezeAnswer =
  | { readonly kind: 'set' | 'existing'; readonly version: number }
  | Refusal
  | Conflict;

/**
 * Who pays: one paying account per user (USG-1, USG-2), the operator's freeze of an account or of
 * the platform (USG-69), and whether a payer may spend now (USG-70).
 */
export class AccountService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly locks: Pick<
      FinanceLockRepository,
      'shareFreezeLock' | 'takeFreezeLock'
    >,
  ) {}

  /** The user's account, whose row the transaction holds already (USG-1, USG-76, USG-303). */
  async lockPayer(
    tx: Tx,
    fin: FinanceLock,
    userId: string,
  ): Promise<Payer | Refusal> {
    fin.assertHolds(tx);
    if (!userInput.safeParse(userId).success) {
      return refused('invalid_input');
    }
    const account = await this.accounts.findByUser(tx, userId);
    if (account === undefined) {
      return refused('payer_missing');
    }
    fin.assertHoldsPayer(account.id);
    return { kind: 'payer', accountId: account.id };
  }

  /** The user's account, by a plain read that holds nothing (USG-286). */
  async findPayer(db: Executor, userId: string): Promise<string | undefined> {
    return (await this.accounts.findByUser(db, userId))?.id;
  }

  /** The user's account, created when there is none (USG-2, USG-78). */
  async createAccount(
    tx: Tx,
    fin: FinanceLock,
    userId: string,
  ): Promise<CreatedAccount | Refusal> {
    fin.assertHolds(tx);
    if (!userInput.safeParse(userId).success) {
      return refused('invalid_input');
    }
    await this.accounts.insertIfAbsent(tx, userId);
    const account = await this.accounts.findByUser(tx, userId);
    if (account === undefined) {
      throw new Error('the account was neither inserted nor found');
    }
    return { kind: 'account', accountId: account.id };
  }

  /** Records one freeze or unfreeze against the current freeze version (USG-69). */
  async setFreeze(
    tx: Tx,
    fin: FinanceLock,
    input: SetFreezeInput,
  ): Promise<FreezeAnswer> {
    fin.assertHolds(tx);
    const parsed = setFreezeInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const change = parsed.data;
    await this.locks.takeFreezeLock(tx);
    const replay = replayedFreeze(
      await this.accounts.findFreezeByChangeId(tx, change.changeId),
      change,
    );
    return replay ?? (await this.recordFreeze(tx, change));
  }

  /** Why the account cannot spend, or undefined when it can (USG-13, USG-70). */
  async checkSpending(
    db: Executor,
    accountId: string,
  ): Promise<RefusalCode | undefined> {
    return payerRefusal({
      exists: await this.accounts.accountExists(db, accountId),
      frozen: await this.isFrozen(db, accountId),
    });
  }

  /** `checkSpending` for a call that is about to be authorized: no freeze is recorded before the transaction ends (USG-308). */
  async checkAuthorization(
    tx: Tx,
    accountId: string,
  ): Promise<RefusalCode | undefined> {
    // Before the freeze is read: a statement sees only what was committed when it began.
    await this.locks.shareFreezeLock(tx);
    return await this.checkSpending(tx, accountId);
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
      return refused(refusal);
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
    return { kind: 'set', version };
  }

  /** Whether the platform or the account is frozen, asked in that order (USG-70). */
  private async isFrozen(db: Executor, accountId: string): Promise<boolean> {
    for (const subject of [null, accountId]) {
      const latest = await this.accounts.findLatestFreeze(db, subject);
      if (latest?.frozen === true) {
        return true;
      }
    }
    return false;
  }
}
