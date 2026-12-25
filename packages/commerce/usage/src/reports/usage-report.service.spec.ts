// Specification: what the reads for people and consumers answer (USG-35, USG-36, USG-65, USG-69,
// USG-71), over a scripted driver.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRow as row,
  storedRows,
} from '@offscreen/db/testing';
import { AccountRepository } from '../allowance/accounts/account.repository.js';
import { DatabaseClockRepository } from '../db/database-clock.repository.js';
import {
  usageAccount,
  usageAllocation,
  usageAttempt,
  usageMeter,
  usageOperation,
} from '../db/tables/index.js';
import { LimitRepository } from '../allowance/limits/limit.repository.js';
import { LimitService } from '../allowance/limits/limit.service.js';
import { MeterRepository } from '../allowance/meters/meter.repository.js';
import { UsageReportRepository } from './usage-report.repository.js';
import { UsageReportService } from './usage-report.service.js';
import {
  listUsageAccounts,
  readAccountUsage,
  readOperation,
  readPlatformFreeze,
} from '../../test/fixtures/administration.js';
import {
  ACCOUNT,
  AT,
  recorded,
  server,
  type Rows,
} from '../../test/fixtures/freeze-ledger.js';

const OPERATION = '00000000-0000-4000-8000-000000000001';

const STATED = '00000000-0000-4000-8000-000000000002';

const RATED = '00000000-0000-4000-8000-000000000003';

const OPEN = '00000000-0000-4000-8000-000000000004';

const ROUTE = { source: 'live', provider: 'openrouter', item: 'writer' };

const attempt = (id: string, values: Record<string, unknown>) =>
  row(usageAttempt, {
    id,
    operation_id: OPERATION,
    attempt_key: id,
    ...ROUTE,
    amount_microusd: 100,
    ...values,
  });

test("an operation tells each cost's basis, who booked it and what is still held (USG-35)", async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_operation" where "usage_operation"."task_key"',
      values: ['task/1'],
      answer: [
        row(usageOperation, {
          id: OPERATION,
          task_key: 'task/1',
          mode: 'live',
          cap_microusd: 300,
        }),
      ],
    },
    {
      statement: 'from "usage_attempt" where "usage_attempt"."operation_id"',
      values: [OPERATION],
      answer: storedRows([
        attempt(STATED, {
          state: 'settled',
          cost_microusd: 40,
          cost_basis: 'reported',
        }),
        attempt(RATED, {
          state: 'settled',
          cost_microusd: 30,
          cost_basis: 'estimated',
        }),
        attempt(OPEN, { state: 'reserved' }),
      ]),
      times: 1,
    },
    {
      statement: 'from "usage_settlement" inner join "usage_attempt"',
      values: [OPERATION, 1],
      answer: [
        { attemptId: STATED, reporter: 'runtime' },
        { attemptId: RATED, reporter: 'runtime' },
      ],
    },
    {
      statement: 'sum("cost_usd")::text',
      values: [OPERATION],
      answer: [{ total: '0.000070' }],
    },
    {
      statement: 'from "usage_allocation"',
      values: [OPERATION],
      answer: [
        row(usageAllocation, {
          operation_id: OPERATION,
          ...ROUTE,
          cap_microusd: 300,
          settled_microusd: 70,
          reserved_microusd: 100,
        }),
      ],
    },
  ]);
  const read = await readOperation(db, { taskKey: 'task/1' });
  assert.deepEqual(
    read?.attempts.map((a) => [a.attemptId, a.costBasis, a.settledBy]),
    [
      [STATED, 'reported', 'runtime'],
      [RATED, 'estimated', 'runtime'],
      [OPEN, null, null],
    ],
  );
  assert.equal(read.settledUsd, '0.00007');
  assert.deepEqual(
    [read.settledMicrousd, read.reservedMicrousd, read.unreservedMicrousd],
    [70n, 100n, 130n],
  );
});

test('an unknown operation is absent (USG-35)', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "usage_operation"', values: [OPERATION] },
  ]);
  assert.equal(await readOperation(db, { operationId: OPERATION }), undefined);
});

test('an operation without a settled cost has spent nothing (USG-35)', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_operation"',
      values: [OPERATION],
      answer: [row(usageOperation, { id: OPERATION, mode: 'live' })],
    },
    { statement: 'sum("cost_usd")::text', answer: [{ total: null }] },
    { statement: 'from "usage_settlement" inner join', values: [OPERATION] },
    { statement: 'from "usage_attempt"', values: [OPERATION] },
    { statement: 'from "usage_allocation"', values: [OPERATION] },
  ]);
  const read = await readOperation(db, { operationId: OPERATION });
  assert.deepEqual([read?.settledUsd, read?.attempts], ['0', []]);
});

test('USG-36 a user without an account reads as having none, and no limit is counted', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_account" where "usage_account"."user_id" = $1',
      values: ['user-1'],
    },
  ]);
  assert.deepEqual(
    await readAccountUsage(db, { userId: 'user-1', mode: 'live' }),
    { status: 'account_missing' },
  );
});

test('USG-69 the platform’s freeze is read alone: none with no record, else its latest change', async () => {
  assert.equal(await readPlatformFreeze(server().db), null);
  assert.deepEqual(
    await readPlatformFreeze(
      server({ latest: [recorded({ account_id: null })] }).db,
    ),
    {
      frozen: true,
      version: 1,
      operatorId: 'operator',
      reason: 'why',
      changedAt: AT,
    },
  );
});

test('USG-36 the account read returns the account’s own latest freeze change, not the platform’s', async () => {
  const read = async (latest: Rows) => {
    const usage = await readAccountUsage(
      server({
        accounts: [row(usageAccount, { id: ACCOUNT, user_id: 'user-1' })],
        latest,
      }).db,
      { userId: 'user-1', mode: 'live' },
    );
    assert.ok(usage.status === 'account');
    return usage.freeze;
  };
  const platform = recorded({ account_id: null, version: 7 });
  assert.equal(await read([platform]), null);
  assert.deepEqual(await read([platform, recorded()]), {
    frozen: true,
    version: 1,
    operatorId: 'operator',
    reason: 'why',
    changedAt: AT,
  });
});

test('USG-36 the account read returns what of the asked mode’s settled money is provisional', async () => {
  const provisional = async (mode: 'live' | 'scripted'): Promise<unknown> => {
    const { db } = server({
      accounts: [row(usageAccount, { id: ACCOUNT, user_id: 'user-1' })],
    });
    const usage = await readAccountUsage(db, { userId: 'user-1', mode });
    assert.ok(usage.status === 'account');
    return usage.provisionalMicrousd;
  };
  assert.equal(await provisional('live'), 40n);
  assert.equal(await provisional('scripted'), 0n);
});

test('USG-71 a page lists each account with its freeze, allowance, settled money and what of it is provisional', async () => {
  const stored = {
    accounts: [
      row(usageAccount, { id: ACCOUNT, user_id: 'user-1', created_at: AT }),
    ],
    latest: [recorded()],
  };
  const { db, statements } = server(stored);
  assert.deepEqual(await listUsageAccounts(db, { after: null, limit: 500 }), [
    {
      userId: 'user-1',
      createdAt: AT,
      frozen: true,
      modes: {
        scripted: {
          allowanceMicrousd: null,
          spentMicrousd: 0n,
          provisionalMicrousd: 0n,
        },
        live: {
          allowanceMicrousd: 5_000_000n,
          spentMicrousd: 250n,
          provisionalMicrousd: 40n,
        },
      },
    },
  ]);
  assert.ok(
    statements.some((s) => s.values.includes(100)),
    'the page size is bounded',
  );
  assert.ok(
    !statements.some((s) => /^\s*(insert|update|delete)/i.test(s.text)),
  );
  const [never] = await listUsageAccounts(
    server({ accounts: stored.accounts }).db,
    { after: null, limit: 1 },
  );
  assert.equal(never?.frozen, false, 'with no record it is not frozen');
  const later = server();
  assert.deepEqual(
    await listUsageAccounts(later.db, { after: 'user-1', limit: 10 }),
    [],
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
