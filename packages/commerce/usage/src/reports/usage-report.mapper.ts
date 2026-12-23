import { WINDOWS, type usageAttempt } from '../db/tables/index.js';
import type { CountedLimit } from '../allowance/limits/limit.rules.js';
import { buildScopeKey } from '../allowance/meters/meter.rules.js';
import type { AttemptView, LimitUsage } from './usage-report.types.js';

export function toAttemptView(
  attempt: typeof usageAttempt.$inferSelect,
  settledBy: string | null,
): AttemptView {
  return {
    attemptId: attempt.id,
    attemptKey: attempt.attemptKey,
    source: attempt.source,
    provider: attempt.provider,
    item: attempt.item,
    host: attempt.host,
    state: attempt.state,
    amountMicrousd: attempt.amountMicrousd,
    effectId: attempt.effectId,
    costUsd: attempt.costUsd,
    costMicrousd: attempt.costMicrousd,
    costBasis: attempt.costBasis,
    measurements: attempt.measurements ?? null,
    settledBy,
  };
}

/** The counted limits as the reads report them: the account's, then the platform's, in a stable order. */
export function toLimitUsages(counted: readonly CountedLimit[]): LimitUsage[] {
  const buildSortKey = (c: CountedLimit) =>
    JSON.stringify([
      c.limit.accountId === null,
      buildScopeKey(c.limit),
      WINDOWS.indexOf(c.limit.window),
      c.limit.durationMinutes,
    ]);
  return [...counted]
    .sort((a, b) => buildSortKey(a).localeCompare(buildSortKey(b)))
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
