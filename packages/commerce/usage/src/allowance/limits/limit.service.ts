import type { Executor, Tx } from '@offscreen/db';
import type { AccountRepository } from '../accounts/account.repository.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLockRepository } from '../../transaction/finance-lock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import { refused } from '../../transaction/refusal.rules.js';
import type { Conflict, Refusal } from '../../transaction/refusal.rules.js';
import type { Mode } from '../../input/input-value.schema.js';
import type { MeterRepository } from '../meters/meter.repository.js';
import { buildMeterKey, buildScopeKey } from '../meters/meter.rules.js';
import type { Route } from '../meters/meter.rules.js';
import type { LimitRepository } from './limit.repository.js';
import {
  admissionRefusal,
  applicableLimits,
  countLimit,
  limitChangeRefusal,
  replayedLimitChange,
} from './limit.rules.js';
import type {
  CountFacts,
  CountAt,
  CountedLimit,
  Limit,
  LimitChange,
} from './limit.rules.js';
import { retireLimitInput, setLimitInput } from './limit.schema.js';
import type { RetireLimitInput, SetLimitInput } from './limit.schema.js';

type LimitAnswer =
  | {
      readonly kind: 'set' | 'retired' | 'existing';
      readonly version: number;
    }
  | Refusal
  | Conflict;

interface Asked {
  readonly accountId: string;
  readonly mode: Mode;
  readonly routes: readonly Route[];
}

/**
 * How much may be spent: setting, retiring and reactivating limits, versioned, recorded and
 * replayable by change identity (USG-4, USG-61, USG-88); what each active limit has spent at a
 * moment (USG-292); and whether something may be opened on routes (USG-291). One limit row per
 * identity; its state is the version and `retiredAt`.
 */
export class LimitService {
  constructor(
    private readonly limits: Pick<
      LimitRepository,
      | 'findChange'
      | 'findNamed'
      | 'readActiveCount'
      | 'insert'
      | 'update'
      | 'insertChange'
      | 'readActiveLimits'
      | 'readNewestWindows'
    >,
    private readonly meters: Pick<
      MeterRepository,
      'readMeters' | 'readSettledSums'
    >,
    private readonly accounts: Pick<AccountRepository, 'accountExists'>,
    private readonly clock: Pick<
      DatabaseClockRepository,
      'readTime' | 'readCalendar'
    >,
    private readonly locks: Pick<
      FinanceLockRepository,
      'takePlatformLimitsLock' | 'takeAccountLimitsLock'
    >,
  ) {}

  /** Sets one limit against its expected version and records the change; reactivates a retired one (USG-4, USG-97). */
  async setLimit(
    tx: Tx,
    fin: FinanceLock,
    input: SetLimitInput,
  ): Promise<LimitAnswer> {
    fin.assertHolds(tx);
    const parsed = setLimitInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    return await this.changeLimit(tx, { ...parsed.data, kind: 'set' });
  }

  /** Retires one limit against its expected version and records the change (USG-61, USG-94). */
  async retireLimit(
    tx: Tx,
    fin: FinanceLock,
    input: RetireLimitInput,
  ): Promise<LimitAnswer> {
    fin.assertHolds(tx);
    const parsed = retireLimitInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    return await this.changeLimit(tx, {
      ...parsed.data,
      kind: 'retire',
      amountMicrousd: null,
    });
  }

  /** What each active limit of the platform and of the account has spent at `at`. */
  async countActiveLimits(
    db: Executor,
    count: CountAt,
  ): Promise<readonly CountedLimit[]> {
    const { mode, accountId } = count;
    const active = await this.limits.readActiveLimits(db, mode, accountId);
    return await this.countLimits(db, count, active);
  }

  /**
   * The limits that apply to the routes, as they stand at `at`, or why nothing may be opened on them
   * (USG-10, USG-291). Each total is read without a lock of its own.
   */
  async checkFit(
    db: Executor,
    { accountId, mode, routes }: Asked,
    at: string,
  ): Promise<{ readonly counted: readonly CountedLimit[] } | Refusal> {
    const activeLimits = await this.limits.readActiveLimits(
      db,
      mode,
      accountId,
    );
    const counted = await this.countLimits(
      db,
      { mode, accountId, at },
      applicableLimits(activeLimits, routes),
    );
    const refusal = admissionRefusal({ activeLimits, counted });
    return refusal === undefined ? { counted } : refused(refusal);
  }

  private async changeLimit(tx: Tx, change: LimitChange): Promise<LimitAnswer> {
    await this.lockChangesOfPayer(tx, change.accountId);
    const replay = replayedLimitChange(
      await this.limits.findChange(tx, change.changeId),
      change,
    );
    if (replay !== undefined) {
      return replay;
    }
    const payerExists =
      change.accountId === null ||
      (await this.accounts.accountExists(tx, change.accountId));
    const current = await this.limits.findNamed(tx, change);
    const refusal = limitChangeRefusal(change, {
      payerExists,
      current,
      activeLimits: await this.limits.readActiveCount(tx, change),
    });
    if (refusal !== undefined) {
      return refused(refusal);
    }
    const version = await this.writeLimit(tx, change, current);
    return { kind: change.kind === 'set' ? 'set' : 'retired', version };
  }

  /** Holds up every other change of the limits of this account, or of the platform (USG-309, USG-322). */
  private async lockChangesOfPayer(
    tx: Tx,
    accountId: string | null,
  ): Promise<void> {
    if (accountId === null) {
      await this.locks.takePlatformLimitsLock(tx);
    } else {
      await this.locks.takeAccountLimitsLock(tx, accountId);
    }
  }

  /** Writes the limit's next version and its change record at one time; returns that version (USG-86). */
  private async writeLimit(
    tx: Tx,
    change: LimitChange,
    current: Limit | undefined,
  ): Promise<number> {
    const changedAt = await this.clock.readTime(tx);
    const version = (current?.version ?? 0) + 1;
    const limitId = await this.saveLimit(tx, change, { current, changedAt });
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
    {
      current,
      changedAt,
    }: { readonly current: Limit | undefined; readonly changedAt: string },
  ): Promise<string> {
    if (current === undefined) {
      return await this.limits.insert(tx, change, changedAt);
    }
    await this.limits.update(tx, change, { current, changedAt });
    return current.id;
  }

  /**
   * What each of `limits` has spent at `at`: the settled money in its current window (USG-292).
   */
  private async countLimits(
    db: Executor,
    count: CountAt,
    limits: readonly Limit[],
  ): Promise<readonly CountedLimit[]> {
    if (limits.length === 0) {
      return [];
    }
    const facts = await this.readCountFacts(db, count, limits);
    return limits.map((limit) => countLimit(limit, facts));
  }

  private async readCountFacts(
    db: Executor,
    count: CountAt,
    limits: readonly Limit[],
  ): Promise<CountFacts> {
    const { at } = count;
    const meters = await this.meters.readMeters(db, count, limits);
    const calendar = limits.some(({ window }) =>
      ['day', 'week', 'month'].includes(window),
    )
      ? await this.clock.readCalendar(db, at)
      : undefined;
    const sums: CountFacts['sums'] =
      calendar === undefined
        ? new Map()
        : await this.meters.readSettledSums(
            db,
            calendar,
            this.listMeterIds(meters, limits),
          );
    const windows = await this.limits.readNewestWindows(
      db,
      at,
      limits.filter(({ window }) => window === 'elapsed').map(({ id }) => id),
    );
    return { meters, calendar, sums, windows };
  }

  /** The stored meters of the limits' payers and scopes; a scope nothing was spent on has none. */
  private listMeterIds(
    meters: CountFacts['meters'],
    limits: readonly Limit[],
  ): readonly string[] {
    return limits.flatMap(
      (limit) =>
        meters.get(buildMeterKey(limit.accountId, buildScopeKey(limit)))?.ids ??
        [],
    );
  }
}
