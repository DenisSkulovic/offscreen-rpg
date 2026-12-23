import type {
  FreezeState,
  LimitUsage,
  ListedAccount,
  ScopeSpending,
} from '@offscreen/usage/administration';
import { usageAccountsSchema, type UsageAccounts } from '../admin.schema.js';

/* Usage's figures in the wire's shape. */

export const toScope = ({
  source,
  provider,
  item,
}: Pick<ScopeSpending, 'source' | 'provider' | 'item'>) => ({
  source,
  provider,
  item,
});

export const toLimit = (limit: LimitUsage) => ({
  payer: limit.accountId === null ? 'platform' : 'account',
  scope: toScope(limit.scope),
  window: limit.window,
  durationMinutes: limit.durationMinutes,
  limitMicrousd: limit.limitMicrousd.toString(),
  version: String(limit.version),
  periodStart: limit.periodStart,
  periodEnd: limit.periodEnd,
  countedMicrousd: limit.countedMicrousd.toString(),
  settledMicrousd: limit.settledMicrousd.toString(),
  heldMicrousd: limit.heldMicrousd.toString(),
  remainingMicrousd: limit.remainingMicrousd.toString(),
});

/** A freeze change in the wire's shape. */
export const toFreeze = (state: FreezeState | null) =>
  state && {
    ...state,
    version: String(state.version),
    changedAt: new Date(state.changedAt).toISOString(),
  };

const toTotals = (totals: {
  allowanceMicrousd: bigint | null;
  spentMicrousd: bigint;
  provisionalMicrousd: bigint;
}) => ({
  allowanceMicrousd: totals.allowanceMicrousd?.toString() ?? null,
  spentMicrousd: totals.spentMicrousd.toString(),
  provisionalMicrousd: totals.provisionalMicrousd.toString(),
});

/** Usage was asked for one row more than the page, so `next` is set only when more exist. */
export function toAccountPage(
  rows: readonly ListedAccount[],
  pageSize: number,
  observedAt: string,
): UsageAccounts {
  const shown = rows.slice(0, pageSize);
  return usageAccountsSchema.parse({
    accounts: shown.map((account) => ({
      userId: account.userId,
      createdAt: new Date(account.createdAt).toISOString(),
      frozen: account.frozen,
      modes: {
        scripted: toTotals(account.modes.scripted),
        live: toTotals(account.modes.live),
      },
    })),
    next: rows.length > pageSize ? (shown.at(-1)?.userId ?? null) : null,
    observedAt,
  });
}
