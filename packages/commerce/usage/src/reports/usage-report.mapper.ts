import { WINDOWS } from '../db/tables/index.js';
import type { usageAttempt } from '../db/tables/index.js';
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
    authorizedAt: attempt.authorizedAt,
    endedAt: attempt.endedAt,
  };
}

/** The counted limits as the reads report them: the account's, then the platform's, in a stable order. */
export function toLimitUsages(
  counted: readonly CountedLimit[],
): readonly LimitUsage[] {
  return [...counted]
    .sort((a, b) => buildSortKey(a).localeCompare(buildSortKey(b)))
    .map(toLimitUsage);
}

function buildSortKey({ limit }: CountedLimit): string {
  return JSON.stringify([
    limit.accountId === null,
    buildScopeKey(limit),
    WINDOWS.indexOf(limit.window),
    limit.durationMinutes,
  ]);
}

function toLimitUsage(counted: CountedLimit): LimitUsage {
  const { limit } = counted;
  return {
    accountId: limit.accountId,
    scope: {
      source: limit.source,
      provider: limit.provider,
      item: limit.item,
    },
    window: limit.window,
    durationMinutes: limit.durationMinutes,
    limitMicrousd: limit.amountMicrousd,
    version: limit.version,
    periodStart: counted.periodStart,
    periodEnd: counted.periodEnd,
    settledMicrousd: counted.settledMicrousd,
    // Not what admission counts: a read shows no held amount (USG-295).
    remainingMicrousd: limit.amountMicrousd - counted.settledMicrousd,
  };
}
