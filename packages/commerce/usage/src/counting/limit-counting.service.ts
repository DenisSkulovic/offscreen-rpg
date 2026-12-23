import type { Executor } from '@offscreen/db';
import type { CalendarRepository } from './calendar.repository.js';
import type { Calendar } from './calendar.types.js';
import type { Mode } from '../values/usage-value.schema.js';
import { scopeKeyOf } from '../meters/meter.rules.js';
import type { LimitCountRepository } from './limit-count.repository.js';
import {
  countOne,
  meterOf,
  type Basis,
  type CountAt,
  type CountedLimit,
  type LimitRow,
  type MeterMoney,
} from './limit-count.rules.js';

/** Reads what each limit counts at one admission time, for admission and the reads alike. */
export class LimitCountingService {
  constructor(
    private readonly counts: LimitCountRepository,
    private readonly calendars: CalendarRepository,
  ) {}

  readActiveLimits(
    db: Executor,
    mode: Mode,
    accountId: string | null,
  ): Promise<LimitRow[]> {
    return this.counts.readActiveLimits(db, mode, accountId);
  }

  /**
   * What each of `limits` counts at `at`: settled money in its current window plus the held
   * money of its scope, whatever window the holds were admitted in.
   */
  async countLimits(
    db: Executor,
    count: CountAt,
    limits: readonly LimitRow[],
  ): Promise<CountedLimit[]> {
    if (limits.length === 0) {
      return [];
    }
    const basis = await this.readBasis(db, count, limits);
    return limits.map((limit) => countOne(limit, basis));
  }

  private async readBasis(
    db: Executor,
    { mode, accountId, at }: CountAt,
    limits: readonly LimitRow[],
  ): Promise<Basis> {
    const meters = await this.counts.readMeters(db, mode, accountId, limits);
    const calendar = limits.some((l) =>
      ['day', 'week', 'month'].includes(l.window),
    )
      ? await this.calendars.readCalendar(db, at)
      : undefined;
    const sums = await this.readSums(db, calendar, meters, limits);
    const windows = await this.counts.readNewestWindows(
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
    limits: readonly LimitRow[],
  ): Promise<Basis['sums']> {
    if (calendar === undefined) {
      return new Map();
    }
    const meterIds = limits.flatMap(
      (l) => meters.get(meterOf(l.accountId, scopeKeyOf(l)))?.id ?? [],
    );
    return this.calendars.readSettledSums(db, calendar, meterIds);
  }
}
