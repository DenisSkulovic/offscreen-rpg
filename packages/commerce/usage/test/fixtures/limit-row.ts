import type { Limit } from '../../src/allowance/limits/limit.rules.js';

export const LIMIT_ACCOUNT = '00000000-0000-4000-8000-000000000001';

/** A stored limit; what a case does not say is an account's lifetime limit of 1,000. */
export function limitRow(values: Partial<Limit> = {}): Limit {
  return {
    id: '00000000-0000-4000-8000-000000000002',
    mode: 'live',
    accountId: LIMIT_ACCOUNT,
    source: null,
    provider: null,
    item: null,
    window: 'lifetime',
    durationMinutes: null,
    amountMicrousd: 1000n,
    version: 1,
    retiredAt: null,
    updatedAt: '2026-12-22T10:00:00.000000Z',
    ...values,
  };
}
