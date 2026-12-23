// What the reads report of a stored attempt and of counted limits (USG-35, USG-36), from plain
// values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { usageAttempt } from '../db/tables/index.js';
import type { CountedLimit, Limit } from '../allowance/limits/limit.rules.js';
import { toAttemptView, toLimitUsages } from './usage-report.mapper.js';
import {
  LIMIT_ACCOUNT as ACCOUNT,
  limitRow,
} from '../../test/fixtures/limit-row.js';

const stored: typeof usageAttempt.$inferSelect = {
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
};

test('USG-35 an attempt is reported with its cost, basis, measurements and who booked it', () => {
  const view = {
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
    measurements: { input_tokens: 12 },
    settledBy: 'runtime',
  };
  assert.deepEqual(toAttemptView(stored, 'runtime'), view);
  assert.deepEqual(toAttemptView({ ...stored, measurements: null }, null), {
    ...view,
    measurements: null,
    settledBy: null,
  });
});

const counted = (values: Partial<Limit>): CountedLimit => ({
  limit: limitRow(values),
  settledMicrousd: 1n,
  heldMicrousd: 2n,
  countedMicrousd: 3n,
  remainingMicrousd: -4n,
  periodStart: 'start',
  periodEnd: 'end',
  newestWindow: null,
});

test('USG-36 a limit is reported with its scope, window, version, period and figures', () => {
  assert.deepEqual(
    toLimitUsages([
      counted({
        source: 'llm',
        window: 'elapsed',
        durationMinutes: 60,
        version: 7,
      }),
    ]),
    [
      {
        accountId: ACCOUNT,
        scope: { source: 'llm', provider: null, item: null },
        window: 'elapsed',
        durationMinutes: 60,
        limitMicrousd: 1_000n,
        version: 7,
        periodStart: 'start',
        periodEnd: 'end',
        countedMicrousd: 3n,
        settledMicrousd: 1n,
        heldMicrousd: 2n,
        remainingMicrousd: -4n,
      },
    ],
  );
});

test('USG-36 the account’s limits come before the platform’s, in the same order whatever was read first', () => {
  const ordered = [
    counted({}),
    counted({ window: 'day' }),
    counted({ window: 'elapsed', durationMinutes: 300 }),
    counted({ window: 'elapsed', durationMinutes: 60 }),
    counted({ source: 'llm' }),
    counted({ accountId: null }),
  ];
  const names = (limits: readonly CountedLimit[]) =>
    toLimitUsages(limits).map((l) => [
      l.accountId,
      l.scope.source,
      l.window,
      l.durationMinutes,
    ]);
  const reversed = names([...ordered].reverse());
  assert.deepEqual(reversed, names(ordered));
  assert.deepEqual(
    reversed.map(([accountId]) => accountId),
    [ACCOUNT, ACCOUNT, ACCOUNT, ACCOUNT, ACCOUNT, null],
  );
});
