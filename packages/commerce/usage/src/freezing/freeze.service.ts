import type { Db, Executor, Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.rules.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { FreezeRepository } from './freeze.repository.js';
import { freezeRefusal, replayedFreeze } from './freeze.rules.js';
import { setFreezeInput, type SetFreezeInput } from './freeze.schema.js';
import type { FreezeState } from './freeze.types.js';

/* The operator's freeze of spending, of one account or of the platform (USG-69, USG-70). */
export class FreezeService {
  constructor(
    private readonly freezes: Pick<
      FreezeRepository,
      'findLatest' | 'findByChangeId' | 'insert'
    >,
    private readonly ledger: Pick<LedgerRepository, 'accountExists'>,
  ) {}

  /** USG-69: records one freeze or unfreeze against the current freeze version. */
  async setFreeze(
    tx: Tx,
    fin: FinanceLock,
    input: SetFreezeInput,
  ): Promise<
    | { readonly status: 'set' | 'existing'; readonly version: number }
    | Refusal
    | Conflict
  > {
    fin.assertHolds(tx);
    const parsed = setFreezeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const change = parsed.data;
    const replay = replayedFreeze(
      await this.freezes.findByChangeId(tx, change.changeId),
      change,
    );
    if (replay !== undefined) {
      return replay;
    }
    const subjectExists =
      change.accountId === null ||
      (await this.ledger.accountExists(tx, change.accountId));
    const current = await this.freezes.findLatest(tx, change.accountId);
    const refusal = freezeRefusal(change, {
      subjectExists,
      currentVersion: current?.version ?? null,
    });
    if (refusal !== undefined) {
      return denied(refusal);
    }
    const version = (current?.version ?? 0) + 1;
    const { changeId, accountId, frozen, operatorId, reason } = change;
    await this.freezes.insert(tx, {
      changeId,
      accountId,
      version,
      frozen,
      operatorId,
      reason,
    });
    return { status: 'set', version };
  }

  /** USG-36: the platform's freeze alone. */
  readPlatformFreeze(db: Db): Promise<FreezeState | null> {
    return this.freezes.findLatest(db, null);
  }

  /** USG-70: whether the account or the platform is frozen. */
  async isFrozen(db: Executor, accountId: string): Promise<boolean> {
    for (const one of [null, accountId]) {
      if ((await this.freezes.findLatest(db, one))?.frozen === true) {
        return true;
      }
    }
    return false;
  }
}
