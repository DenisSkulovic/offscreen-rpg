import type {
  FreezeState,
  LimitUsage,
  ListedAccount,
  ScopeSpending,
} from '@offscreen/usage/administration';
import {
  usageAccountsSchema,
  type AccountPosition,
  type UsageAccounts,
} from '../schemas/index.js';
import type {
  AccountFreezeAnswer,
  AccountSpendingAnswer,
  AccountUsageAnswer,
} from '../usage/usage.types.js';

/* Usage's figures in the wire's shape. */

/* The held fields say nothing any more: they are sent for the page of the release before (AD-77). */
const NOTHING_HELD = '0';

const toScope = ({
  source,
  provider,
  item,
}: Pick<ScopeSpending, 'source' | 'provider' | 'item'>) => ({
  source,
  provider,
  item,
});

const toLimit = (limit: LimitUsage) => ({
  payer: limit.accountId === null ? 'platform' : 'account',
  scope: toScope(limit.scope),
  window: limit.window,
  durationMinutes: limit.durationMinutes,
  limitMicrousd: limit.limitMicrousd.toString(),
  version: String(limit.version),
  periodStart: limit.periodStart,
  periodEnd: limit.periodEnd,
  // For the page of the release before, which requires both (AD-77).
  countedMicrousd: limit.settledMicrousd.toString(),
  settledMicrousd: limit.settledMicrousd.toString(),
  heldMicrousd: NOTHING_HELD,
  remainingMicrousd: limit.remainingMicrousd.toString(),
});

/** A freeze change in the wire's shape, or null when there is none. */
export const toFreeze = (state: FreezeState | undefined) =>
  state === undefined
    ? null
    : {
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

/** The wire's place in the account list as Usage takes it; null for the first page. */
export function toAccountAfter(cursor: AccountPosition | undefined) {
  return cursor === undefined
    ? null
    : {
        spentTodayMicrousd: BigInt(cursor.spentTodayMicrousd),
        userId: cursor.userId,
      };
}

/** Usage was asked for one row more than the page, so `next` is set only when more exist. */
export function toAccountPage(
  rows: readonly ListedAccount[],
  pageSize: number,
  observedAt: string,
): UsageAccounts {
  const shown = rows.slice(0, pageSize);
  const last = shown.at(-1);
  return usageAccountsSchema.parse({
    accounts: shown.map((account) => ({
      userId: account.userId,
      createdAt: new Date(account.createdAt).toISOString(),
      frozen: account.frozen,
      spentTodayMicrousd: account.spentTodayMicrousd.toString(),
      modes: {
        scripted: toTotals(account.modes.scripted),
        live: toTotals(account.modes.live),
      },
    })),
    next:
      rows.length > pageSize && last
        ? {
            spentTodayMicrousd: last.spentTodayMicrousd.toString(),
            userId: last.userId,
          }
        : null,
    observedAt,
  });
}

type FoundSpending = Exclude<
  AccountSpendingAnswer,
  { kind: 'refused' } | { kind: 'account_missing' }
>;

/** Usage was asked for one scope more than the page, so `next` is set only when more exist. */
export function toSpendingPage(page: FoundSpending, pageSize: number) {
  const shown = page.scopes.slice(0, pageSize);
  const last = shown.at(-1);
  return {
    status: 'page' as const,
    scopes: shown.map((spent) => ({
      scope: toScope(spent),
      settledMicrousd: spent.settledMicrousd.toString(),
      heldMicrousd: NOTHING_HELD,
    })),
    next: page.scopes.length > pageSize && last ? toScope(last) : null,
  };
}

/** One mode's figures, or undefined when the user has no Usage account there. */
export function toModeFigures(
  usage: AccountUsageAnswer,
  spending: ReturnType<typeof toSpendingPage> | { status: 'account_missing' },
) {
  if (usage.kind === 'account_missing' || spending.status !== 'page') {
    return undefined;
  }
  const { scopes, next } = spending;
  return {
    accountId: usage.accountId,
    mode: {
      limits: usage.limits.map(toLimit),
      provisionalMicrousd: usage.provisionalMicrousd.toString(),
      spending: { scopes, next },
    },
  };
}

type ModeFigures = ReturnType<typeof toModeFigures>;

/** Both modes of the user's Usage account, or missingAccount. */
export function toBothModes(
  scripted: ModeFigures,
  live: ModeFigures,
  observedAt: string,
) {
  if (!scripted || !live) {
    return { status: 'missingAccount', observedAt };
  }
  return {
    status: 'account',
    accountId: live.accountId,
    observedAt,
    modes: { scripted: scripted.mode, live: live.mode },
  };
}

/** One account's freeze and the platform's, or that the user has no Usage account. */
export function toAccountFreeze(
  own: AccountFreezeAnswer,
  platform: FreezeState | undefined,
  observedAt: string,
) {
  const platformFreeze = toFreeze(platform);
  if (own.kind === 'account_missing') {
    return { status: 'missingAccount', platformFreeze, observedAt };
  }
  return {
    status: 'account',
    accountId: own.accountId,
    accountFreeze: toFreeze(own.freeze),
    platformFreeze,
    observedAt,
  };
}
