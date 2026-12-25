import type { Executor, Tx } from '@offscreen/db';
import type { AccountRepository } from '../accounts/account.repository.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import {
  refused,
  type Conflict,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import type { Mode } from '../../input/input-value.schema.js';
import type { MeterRepository } from '../meters/meter.repository.js';
import {
  buildMeterKey,
  buildScopeKey,
  type MeterMoney,
} from '../meters/meter.rules.js';
import type { Calendar } from '../../db/calendar.types.js';
import type { LimitRepository } from './limit.repository.js';
import {
  admissionRefusal,
  applicableLimits,
  countLimit,
  limitChangeRefusal,
  replayedLimitChange,
  type CountFacts,
  type CountAt,
  type CountedLimit,
  type Limit,
  type LimitChange,
  type RequestedAllocation,
} from './limit.rules.js';
import {
  retireLimitInput,
  setLimitInput,
  type RetireLimitInput,
  type SetLimitInput,
} from './limit.schema.js';

type LimitAnswer =
  | {
      readonly kind: 'set' | 'retired' | 'existing';
      readonly version: number;
    }
  | Refusal
  | Conflict;

/**
 * How much may be spent: setting, retiring and reactivating limits, versioned, recorded and
 * replayable by change identity (USG-4, USG-61, USG-67); what each active limit counts at a
 * moment; and whether allocations fit all of them. One limit row per identity; its state is the
 * version and `retiredAt`.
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
      return refused('invalid_input');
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
      return refused('invalid_input');
    }
    return this.changeLimit(tx, {
      ...parsed.data,
      kind: 'retire',
      amountMicrousd: null,
    });
  }

  /** What each active limit of the platform and of the account counts at `at`. */
  async countActiveLimits(
    db: Executor,
    count: CountAt,
  ): Promise<CountedLimit[]> {
    const { mode, accountId } = count;
    const active = await this.limits.readActiveLimits(db, mode, accountId);
    return this.countLimits(db, count, active);
  }

  /** USG-9, USG-10, USG-12: the limits the allocations are counted in at `at`, or why they do not fit. */
  async checkFit(
    tx: Tx,
    asked: {
      readonly accountId: string;
      readonly mode: Mode;
      readonly allocations: readonly RequestedAllocation[];
    },
    at: string,
  ): Promise<{ readonly counted: CountedLimit[] } | Refusal> {
    const { accountId, mode, allocations } = asked;
    const activeLimits = await this.limits.readActiveLimits(
      tx,
      mode,
      accountId,
    );
    const counted = await this.countLimits(
      tx,
      { mode, accountId, at },
      applicableLimits(activeLimits, allocations),
    );
    const refusal = admissionRefusal({ activeLimits, counted, allocations });
    return refusal === undefined ? { counted } : refused(refusal);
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

  /**
   * Writes the limit's next version and its change record at one time; returns that version.
   * Setting a retired limit reactivates it: same identity, same windows.
   */
  private async writeLimit(
    tx: Tx,
    change: LimitChange,
    current: Limit | undefined,
  ): Promise<number> {
    const changedAt = await this.clock.readTime(tx);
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

  /**
   * What each of `limits` counts at `at`: settled money in its current window plus the held
   * money of its scope, whatever window the holds were admitted in.
   */
  private async countLimits(
    db: Executor,
    count: CountAt,
    limits: readonly Limit[],
  ): Promise<CountedLimit[]> {
    if (limits.length === 0) {
      return [];
    }
    const facts = await this.readCountFacts(db, count, limits);
    return limits.map((limit) => countLimit(limit, facts));
  }

  private async readCountFacts(
    db: Executor,
    { mode, accountId, at }: CountAt,
    limits: readonly Limit[],
  ): Promise<CountFacts> {
    const meters = await this.meters.readMeters(db, mode, accountId, limits);
    const calendar = limits.some((l) =>
      ['day', 'week', 'month'].includes(l.window),
    )
      ? await this.clock.readCalendar(db, at)
      : undefined;
    const sums = await this.readSums(db, calendar, meters, limits);
    const windows = await this.limits.readNewestWindows(
      db,
      at,
      limits.filter((l) => l.window === 'elapsed').map((l) => l.id),
    );
    return { meters, calendar, sums, windows };
  }

  private async readSums(
    db: Executor,
    calendar: Calendar | undefined,
    meters: ReadonlyMap<string, MeterMoney>,
    limits: readonly Limit[],
  ): Promise<CountFacts['sums']> {
    if (calendar === undefined) {
      return new Map();
    }
    const meterIds = limits.flatMap(
      (l) => meters.get(buildMeterKey(l.accountId, buildScopeKey(l)))?.id ?? [],
    );
    return this.meters.readSettledSums(db, calendar, meterIds);
  }
}
