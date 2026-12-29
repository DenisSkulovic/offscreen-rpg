export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
export const OTHER_ACCOUNT_ID = '00000000-0000-4000-8000-000000000002';
export const OBSERVED = '2026-01-02T00:00:00.000Z';

export const limit = (
  payer: 'account' | 'platform',
  window: 'lifetime' | 'day',
  version: string,
) => ({
  payer,
  scope: { source: null, provider: null, item: null },
  window,
  durationMinutes: null,
  periodStart: null,
  periodEnd: null,
  limitMicrousd: '10000000',
  version,
  countedMicrousd: '2500000',
  settledMicrousd: '2000000',
  heldMicrousd: '500000',
  remainingMicrousd: '7500000',
});

/** One mode's figures; `accountVersion` null means the account lifetime limit is not set. */
export const modeUsage = (accountVersion: string | null) => ({
  limits: [
    ...(accountVersion === null
      ? []
      : [limit('account', 'lifetime', accountVersion)]),
    limit('platform', 'lifetime', '1'),
    limit('platform', 'day', '1'),
  ],
  provisionalMicrousd: '0',
  spending: {
    scopes: [
      {
        scope: { source: 'language-model', provider: null, item: null },
        settledMicrousd: '2000000',
        heldMicrousd: '0',
      },
    ],
    next: null,
  },
});

export const change = (frozen: boolean, version: string) => ({
  frozen,
  version,
  operatorId: 'operator-1',
  reason: 'Runaway spending',
  changedAt: OBSERVED,
});

export interface UsageShape {
  /** The account lifetime limit's version in each mode; null when it is not set. */
  scripted?: string | null;
  live?: string | null;
  accountId?: string;
}

export const usage = ({
  scripted = '3',
  live = '7',
  accountId = ACCOUNT_ID,
}: UsageShape = {}) => ({
  status: 'account' as const,
  accountId,
  observedAt: OBSERVED,
  modes: { scripted: modeUsage(scripted), live: modeUsage(live) },
});

export const missingAccount = () => ({
  status: 'missingAccount' as const,
  observedAt: OBSERVED,
});

export interface FreezeShape {
  accountId?: string;
  accountFreeze?: ReturnType<typeof change> | null;
  platformFreeze?: ReturnType<typeof change> | null;
}

/** The answer of the read of one account's freeze. */
export const freezeRead = ({
  accountId = ACCOUNT_ID,
  accountFreeze = null,
  platformFreeze = null,
}: FreezeShape = {}) => ({
  status: 'account' as const,
  accountId,
  accountFreeze,
  platformFreeze,
  observedAt: OBSERVED,
});

export const missingFreeze = () => ({
  status: 'missingAccount' as const,
  platformFreeze: null,
  observedAt: OBSERVED,
});

export const summary = {
  userId: 'u1',
  name: 'Ada',
  createdAt: OBSERVED,
  observedAt: OBSERVED,
};

export const granted = (userId: string, name: string) => ({
  userId,
  name,
  createdAt: '2026-01-01T00:00:00.000Z',
});

export const usageRow = (userId: string, frozen = false) => ({
  userId,
  createdAt: '2026-01-01T00:00:00.000Z',
  frozen,
  spentTodayMicrousd: '0',
  modes: {
    scripted: {
      allowanceMicrousd: null,
      spentMicrousd: '0',
      provisionalMicrousd: '0',
    },
    live: {
      allowanceMicrousd: '10000000',
      spentMicrousd: '2500000',
      provisionalMicrousd: '120000',
    },
  },
});
