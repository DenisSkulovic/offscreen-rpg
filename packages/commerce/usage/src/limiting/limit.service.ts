import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.rules.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import {
  limitChangeRefusal,
  replayedLimitChange,
  type LimitChange,
} from './limit-change.rules.js';
import type { Limit, LimitRepository } from './limit.repository.js';
import {
  retireLimitInput,
  setLimitInput,
  type RetireLimitInput,
  type SetLimitInput,
} from './limit.schema.js';

type LimitAnswer =
  | {
      readonly status: 'set' | 'retired' | 'existing';
      readonly version: number;
    }
  | Refusal
  | Conflict;

/*
 * Changing a limit: setting, retiring and reactivating, versioned, recorded and replayable by
 * change identity (USG-4, USG-61, USG-67). One limit row per identity; its state is the
 * version and `retiredAt`.
 */
export class LimitService {
  constructor(
    private readonly limits: Pick<
      LimitRepository,
      | 'findChange'
      | 'findNamed'
      | 'countActive'
      | 'insert'
      | 'update'
      | 'insertChange'
    >,
    private readonly ledger: Pick<
      LedgerRepository,
      'accountExists' | 'readClockTime'
    >,
  ) {}

  /** USG-4: sets one limit against its expected version and records the change; reactivates a retired one (USG-61). */
  async setLimit(
    tx: Tx,
    fin: FinanceLock,
    input: SetLimitInput,
  ): Promise<LimitAnswer> {
    fin.assertHolds(tx);
    const parsed = setLimitInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return this.changeLimit(tx, { ...parsed.data, kind: 'set' });
  }

  /** USG-61: retires one limit against its expected version and records the change. */
  async retireLimit(
    tx: Tx,
    fin: FinanceLock,
    input: RetireLimitInput,
  ): Promise<LimitAnswer> {
    fin.assertHolds(tx);
    const parsed = retireLimitInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return this.changeLimit(tx, {
      ...parsed.data,
      kind: 'retire',
      amountMicrousd: null,
    });
  }

  private async changeLimit(tx: Tx, change: LimitChange): Promise<LimitAnswer> {
    // USG-4 replay: the earlier answer to this change identity, if it was used.
    const replay = replayedLimitChange(
      await this.limits.findChange(tx, change.changeId),
      change,
    );
    if (replay !== undefined) {
      return replay;
    }
    const payerExists =
      change.accountId === null ||
      (await this.ledger.accountExists(tx, change.accountId));
    const current = await this.limits.findNamed(tx, change);
    const refusal = limitChangeRefusal(change, {
      payerExists,
      current,
      activeLimits: await this.limits.countActive(tx, change),
    });
    if (refusal !== undefined) {
      return denied(refusal);
    }
    const version = await this.writeLimit(tx, change, current);
    return { status: change.kind === 'set' ? 'set' : 'retired', version };
  }

  /**
   * Writes the limit's next version and its change record at one time; returns that version.
   * Setting a retired limit reactivates it: same identity, same windows.
   */
  private async writeLimit(
    tx: Tx,
    change: LimitChange,
    current: Limit | undefined,
  ): Promise<number> {
    const changedAt = await this.ledger.readClockTime(tx);
    const version = (current?.version ?? 0) + 1;
    const limitId = await this.saveLimit(tx, change, current, changedAt);
    await this.limits.insertChange(tx, change, {
      limitId,
      version,
      previousMicrousd: current?.amountMicrousd ?? null,
      changedAt,
    });
    return version;
  }

  private async saveLimit(
    tx: Tx,
    change: LimitChange,
    current: Limit | undefined,
    changedAt: string,
  ): Promise<string> {
    if (current === undefined) {
      return this.limits.insert(tx, change, changedAt);
    }
    await this.limits.update(tx, change, current, changedAt);
    return current.id;
  }
}
