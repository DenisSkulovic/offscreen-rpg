import { WINDOWS } from '../db/tables/index.js';
import type { CountedLimit } from '../counting/limit-count.rules.js';
import { scopeKeyOf } from '../meters/meter.rules.js';
import type { LimitUsage } from './account-usage.types.js';

/** The counted limits as the reads report them: the account's, then the platform's, in a stable order. */
export function toLimitUsages(counted: readonly CountedLimit[]): LimitUsage[] {
  const order = (c: CountedLimit) =>
    JSON.stringify([
      c.limit.accountId === null,
      scopeKeyOf(c.limit),
      WINDOWS.indexOf(c.limit.window),
      c.limit.durationMinutes,
    ]);
  return [...counted]
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((c) => ({
      accountId: c.limit.accountId,
      scope: {
        source: c.limit.source,
        provider: c.limit.provider,
        item: c.limit.item,
      },
      window: c.limit.window,
      durationMinutes: c.limit.durationMinutes,
      limitMicrousd: c.limit.amountMicrousd,
      version: c.limit.version,
      periodStart: c.periodStart,
      periodEnd: c.periodEnd,
      countedMicrousd: c.countedMicrousd,
      settledMicrousd: c.settledMicrousd,
      heldMicrousd: c.heldMicrousd,
      remainingMicrousd: c.remainingMicrousd,
    }));
}
