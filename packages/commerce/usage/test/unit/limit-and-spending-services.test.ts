import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { AccountRepository } from '../../src/accounts/account.repository.js';
import { usageAccount, usageMeter } from '../../src/db/tables/index.js';
import { FinanceTransactionService } from '../../src/transaction/finance-transaction.service.js';
import type { Limit } from '../../src/limits/limit.rules.js';
import { MeterRepository } from '../../src/meters/meter.repository.js';
import { LimitService } from '../../src/limits/limit.service.js';
import { UsageReportRepository } from '../../src/reports/usage-report.repository.js';
import { UsageReportService } from '../../src/reports/usage-report.service.js';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import { LimitRepository } from '../../src/limits/limit.repository.js';
import { limitRow } from '../fixtures/limit-row.js';

const finance = new FinanceTransactionService({
  takeLock: () => Promise.resolve(),
});

const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const CHANGE = '00000000-0000-4000-8000-000000000002';
const AT = '2026-12-22T10:00:00.000000Z';
const change = {
  changeId: CHANGE,
  mode: 'live' as const,
  accountId: ACCOUNT,
  window: 'lifetime' as const,
  operatorId: 'operator',
  reason: 'why',
};

function limits(current?: Partial<Limit>) {
  const written: string[] = [];
  const stored: Limit | undefined = current && limitRow(current);
  const service = new LimitService(
    {
      readActiveLimits: () => Promise.resolve([]),
      readNewestWindows: () => Promise.resolve(new Map()),
      findChange: () => Promise.resolve(undefined),
      findNamed: () => Promise.resolve(stored),
      readActiveCount: () => Promise.resolve(0),
      insert: () => {
        written.push('insert');
        return Promise.resolve('new');
      },
      update: () => {
        written.push('update');
        return Promise.resolve();
      },
      insertChange: (_tx, _change, { limitId, version }) => {
        written.push(`change ${limitId} ${String(version)}`);
        return Promise.resolve();
      },
    },
    new MeterRepository(),
    { accountExists: () => Promise.resolve(true) },
    {
      readTime: () => Promise.resolve(AT),
      readCalendar: () => Promise.reject(new Error('no calendar is read')),
    },
  );
  /** One call inside its own finance transaction. */
  const call = async <T>(
    body: Parameters<typeof finance.financeTransaction<T>>[1],
  ): Promise<T> => {
    const result = await finance.financeTransaction(
      scriptedDatabase([]).db,
      body,
    );
    assert.ok(result.status === 'committed');
    return result.value;
  };
  return {
    set: (input: Parameters<LimitService['setLimit']>[2]) =>
      call((tx, fin) => service.setLimit(tx, fin, input)),
    retire: (input: Parameters<LimitService['retireLimit']>[2]) =>
      call((tx, fin) => service.retireLimit(tx, fin, input)),
    written,
  };
}

test('USG-4 a first set inserts version 1; a set of an existing limit updates it', async () => {
  const first = limits();
  assert.deepEqual(
    await first.set({
      ...change,
      amountMicrousd: 5n,
      expectedVersion: null,
    }),
    { status: 'set', version: 1 },
  );
  assert.deepEqual(first.written, ['insert', 'change new 1']);

  const next = limits({ id: 'old', version: 2, retiredAt: null });
  assert.deepEqual(
    await next.set({
      ...change,
      amountMicrousd: 5n,
      expectedVersion: 2,
    }),
    { status: 'set', version: 3 },
  );
  assert.deepEqual(next.written, ['update', 'change old 3']);
});

test('USG-4, USG-61 an invalid or stale change writes nothing; a retirement answers retired', async () => {
  const stale = limits({ id: 'old', version: 2, retiredAt: null });
  assert.deepEqual(
    await stale.retire({
      ...change,
      expectedVersion: 1,
    }),
    { status: 'denied', reason: 'version_mismatch' },
  );
  const invalid = { status: 'denied', reason: 'invalid_input' };
  assert.deepEqual(
    await stale.retire({
      ...change,
      reason: '',
      expectedVersion: 2,
    }),
    invalid,
  );
  assert.deepEqual(
    await stale.set({
      ...change,
      amountMicrousd: -1n,
      expectedVersion: 2,
    }),
    invalid,
  );
  assert.deepEqual(stale.written, []);
  assert.deepEqual(
    await stale.retire({
      ...change,
      expectedVersion: 2,
    }),
    { status: 'retired', version: 3 },
  );
});

test('USG-65 spending is refused for invalid input, missing without an account, else a page', async () => {
  const account = storedRows([
    storedRow(usageAccount, { id: ACCOUNT, user_id: 'user-1' }),
  ]);
  const meters = storedRows([
    storedRow(usageMeter, {
      account_id: ACCOUNT,
      mode: 'live',
      source: 'llm',
      settled_microusd: '3',
      held_microusd: '1',
    }),
  ]);
  const accounts = new AccountRepository();
  const clock = new DatabaseClockRepository();
  const service = new UsageReportService(
    new UsageReportRepository(),
    accounts,
    new LimitService(
      new LimitRepository(),
      new MeterRepository(),
      accounts,
      clock,
    ),
    clock,
  );
  const read = (userId: string, limit: number) =>
    service.readAccountSpending(
      scriptedDatabase([
        {
          statement: 'from "usage_account"',
          answer: userId === 'user-1' ? account : [],
          optional: true,
        },
        {
          statement: 'from "usage_meter"',
          answer: meters,
          optional: true,
        },
      ]).db,
      { userId, mode: 'live', after: null, limit },
    );
  assert.deepEqual(await read('user-1', 101), {
    status: 'denied',
    reason: 'invalid_input',
  });
  assert.deepEqual(await read('nobody', 1), { status: 'account_missing' });
  assert.deepEqual(await read('user-1', 1), {
    status: 'page',
    scopes: [
      {
        source: 'llm',
        provider: null,
        item: null,
        settledMicrousd: 3n,
        heldMicrousd: 1n,
      },
    ],
  });
});
