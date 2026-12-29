import type {
  LimitUsage,
  Mode,
  ModeUsage,
  UsageScope,
} from '@offscreen/admin/schemas';

export const MODE_NAME = { scripted: 'Scripted', live: 'Live' } as const;

/** What an amount in each mode means. Scripted play costs no supplier money. */
export const MODE_MEANING = {
  scripted: 'simulated amounts, not real money',
  live: 'real provider expense',
} as const satisfies Record<Mode, string>;

export const isEverything = (scope: UsageScope) =>
  scope.source === null && scope.provider === null && scope.item === null;

/** The limit an allowance change sets: the account's lifetime limit over all spending in one mode, if it exists. */
export function accountLifetimeLimit(mode: ModeUsage): LimitUsage | undefined {
  return mode.limits.find(
    (limit) =>
      limit.payer === 'account' &&
      limit.window === 'lifetime' &&
      isEverything(limit.scope),
  );
}
