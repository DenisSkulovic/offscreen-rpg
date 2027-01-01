import { expect, test } from 'vitest';
import { LIMIT_ACCOUNT, limitRow } from '../../test/fixtures/limit-row.js';
import type { CountedLimit, Limit } from '../allowance/limits/limit.rules.js';
import type { usageAttempt } from '../db/tables/index.js';
import { toAttemptView, toLimitUsages } from './usage-report.mapper.js';

type StoredAttempt = typeof usageAttempt.$inferSelect;

function makeStoredAttempt(
  changes: Partial<StoredAttempt> = {},
): StoredAttempt {
  return {
    id: 'attempt',
    operationId: 'operation',
    attemptKey: 'call-1',
    source: 'llm',
    provider: 'openrouter',
    item: 'model-a',
    host: 'host-a',
    state: 'settled',
    amountMicrousd: 200n,
    effectId: 'gen-1',
    costUsd: '0.00015',
    costMicrousd: 150n,
    costBasis: 'estimated',
    measurements: { input_tokens: 12 },
    reconcileAfter: null,
    createdAt: '2026-12-22T09:00:00.000Z',
    authorizedAt: null,
    endedAt: null,
    ...changes,
  };
}

/** A limit with an amount less than what it counts. */
function makeCounted(
  limit: Partial<Limit>,
  counted: Partial<CountedLimit> = {},
): CountedLimit {
  return {
    limit: limitRow(limit),
    settledMicrousd: 1n,
    remainingMicrousd: -4n,
    periodStart: 'start',
    periodEnd: 'end',
    newestWindow: undefined,
    ...counted,
  };
}

test.each([
  { measurements: { input_tokens: 12 }, settledBy: 'runtime' },
  { measurements: null, settledBy: null },
])(
  'USG-29 USG-35 USG-210 an attempt is reported with its cost, its basis, its measurements $measurements and who booked it: $settledBy',
  ({ measurements, settledBy }) => {
    const view = toAttemptView(makeStoredAttempt({ measurements }), settledBy);

    expect(view).toStrictEqual({
      attemptId: 'attempt',
      attemptKey: 'call-1',
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      host: 'host-a',
      state: 'settled',
      amountMicrousd: 200n,
      effectId: 'gen-1',
      costUsd: '0.00015',
      costMicrousd: 150n,
      costBasis: 'estimated',
      measurements,
      settledBy,
      authorizedAt: null,
      endedAt: null,
    });
  },
);

test('USG-326 an attempt is reported with the times at which it was authorized and ended', () => {
  const stored = makeStoredAttempt({
    authorizedAt: '2026-12-22 09:00:01+00',
    endedAt: '2026-12-22 09:00:02+00',
  });

  const view = toAttemptView(stored, null);

  expect([view.authorizedAt, view.endedAt]).toStrictEqual([
    '2026-12-22 09:00:01+00',
    '2026-12-22 09:00:02+00',
  ]);
});

test.each([
  { period: { periodStart: 'start', periodEnd: 'end' } },
  { period: { periodStart: null, periodEnd: null } },
])(
  'USG-36 USG-215 USG-216 USG-295 a limit is reported with its scope, window, version, the period $period, what is spent and what remains of that, a negative rest too',
  ({ period }) => {
    const limit = makeCounted(
      {
        source: 'llm',
        window: 'elapsed',
        durationMinutes: 60,
        version: 7,
      },
      { ...period, settledMicrousd: 1500n },
    );

    const usages = toLimitUsages([limit]);

    expect(usages).toStrictEqual([
      {
        accountId: LIMIT_ACCOUNT,
        scope: { source: 'llm', provider: null, item: null },
        window: 'elapsed',
        durationMinutes: 60,
        limitMicrousd: 1000n,
        version: 7,
        ...period,
        settledMicrousd: 1500n,
        remainingMicrousd: -500n,
      },
    ]);
  },
);

test('USG-36 the account’s limits come before the platform’s, in the same order whatever was read first', () => {
  const platform = makeCounted({ accountId: null });
  const everything = makeCounted({});
  const day = makeCounted({ window: 'day' });
  const fiveHours = makeCounted({ window: 'elapsed', durationMinutes: 300 });
  const hour = makeCounted({ window: 'elapsed', durationMinutes: 60 });
  const source = makeCounted({ source: 'llm' });

  const orders = [
    toLimitUsages([platform, source, hour, fiveHours, day, everything]),
    toLimitUsages([everything, day, fiveHours, hour, source, platform]),
  ];

  const ordered = [
    { accountId: LIMIT_ACCOUNT, window: 'lifetime', durationMinutes: null },
    { accountId: LIMIT_ACCOUNT, window: 'day', durationMinutes: null },
    { accountId: LIMIT_ACCOUNT, window: 'elapsed', durationMinutes: 300 },
    { accountId: LIMIT_ACCOUNT, window: 'elapsed', durationMinutes: 60 },
    { accountId: LIMIT_ACCOUNT, scope: { source: 'llm' } },
    { accountId: null, window: 'lifetime' },
  ];
  expect(orders).toMatchObject([ordered, ordered]);
});
