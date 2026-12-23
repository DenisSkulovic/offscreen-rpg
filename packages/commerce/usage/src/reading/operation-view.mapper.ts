import type { usageAttempt } from '../db/tables/index.js';
import type { AttemptView } from './operation-view.types.js';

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
