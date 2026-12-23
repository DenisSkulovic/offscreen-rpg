import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { limitRow } from '../../../test/fixtures/limit-row.js';
import { AccountRepository } from '../accounts/account.repository.js';
import { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import { MeterRepository } from '../meters/meter.repository.js';
import { buildScopeKey } from '../meters/meter.rules.js';
import { FinanceTransactionService } from '../../transaction/finance-transaction.service.js';
import { LimitRepository } from './limit.repository.js';
import type { Limit } from './limit.rules.js';
import { LimitService } from './limit.service.js';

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

const clock = new DatabaseClockRepository();

/** The service whose active limits are exactly `active`; everything else is read from the database. */
const counting = (active: Limit[]) =>
  new LimitService(
    Object.assign(new LimitRepository(), {
      readActiveLimits: () => Promise.resolve(active),
    }),
    new MeterRepository(),
    new AccountRepository(),
    clock,
  );

const METER = '00000000-0000-4000-8000-000000000003';
const limit = limitRow;
const LIMIT = limit().id;
const everything = buildScopeKey({ source: null, provider: null, item: null });

/** Usage's reads by their table, each asked for this account, meter or limit; `asked` lists them. */
function reads() {
  const asked: string[] = [];
  const read = (
    statement: string,
    values: readonly unknown[],
    row: Record<string, unknown>,
  ): ExpectedStatement => ({
    statement,
    values,
    optional: true,
    answer: () => {
      asked.push(statement);
      return [row];
    },
  });
  const { db } = scriptedDatabase([
    read('from usage_meter where', ['live', ACCOUNT, everything], {
      id: METER,
      account_id: ACCOUNT,
      scope_key: everything,
      settled: '300',
      held: '50',
    }),
    read('from usage_meter_day', [METER], {
      meter_id: METER,
      day_total: '10',
      week_total: '20',
      month_total: '30',
    }),
    read('from usage_limit_window', [LIMIT, AT], {
      limit_id: LIMIT,
      starts_at: 's',
      ends_at: 'e',
      settled: '70',
      current: true,
    }),
    read('date_trunc', [AT], {
      day: '2026-12-22',
      week_start: '2026-12-21',
      month_start: '2026-12-01',
      day_start: 'day-start',
      day_end: 'day-end',
      week_begin: 'week-start',
      week_end: 'week-end',
      month_begin: 'month-start',
      month_end: 'month-end',
    }),
  ]);
  return { db, asked };
}

const live = { mode: 'live', accountId: ACCOUNT, at: AT } as const;

test('USG-6 USG-63 each limit is counted from what its own window needs, and nothing else is read', async () => {
  const counts = async (...limits: Limit[]) => {
    const { db, asked } = reads();
    const counted = await counting(limits).countActiveLimits(db, live);
    return { counted: counted.map((c) => c.countedMicrousd), asked };
  };
  const day = limit({ window: 'day' });
  const elapsed = limit({ window: 'elapsed', durationMinutes: 60 });
  assert.deepEqual(await counts(), { counted: [], asked: [] });
  assert.deepEqual(await counts(limit()), {
    counted: [350n],
    asked: ['from usage_meter where'],
  });
  assert.deepEqual(await counts(day), {
    counted: [60n],
    asked: ['from usage_meter where', 'date_trunc', 'from usage_meter_day'],
  });
  assert.deepEqual(await counts(limit(), day, elapsed), {
    counted: [350n, 60n, 120n],
    asked: [
      'from usage_meter where',
      'date_trunc',
      'from usage_meter_day',
      'from usage_limit_window',
    ],
  });
});

test('USG-4 a repeated change identity answers with its version, before anything else is read', async () => {
  const service = new LimitService(
    Object.assign(new LimitRepository(), {
      findChange: () =>
        Promise.resolve({
          limit: {
            mode: 'live' as const,
            accountId: ACCOUNT,
            source: null,
            provider: null,
            item: null,
            window: 'lifetime' as const,
            durationMinutes: null,
          },
          change: {
            kind: 'set' as const,
            amountMicrousd: 5n,
            version: 1,
            operatorId: 'operator',
            reason: 'why',
          },
        }),
    }),
    new MeterRepository(),
    new AccountRepository(),
    clock,
  );
  const { db, statements } = scriptedDatabase([]);
  const answer = await finance.financeTransaction(db, (tx, fin) =>
    service.setLimit(tx, fin, {
      ...change,
      amountMicrousd: 5n,
      expectedVersion: null,
    }),
  );
  assert.deepEqual(answer, {
    status: 'committed',
    value: { status: 'existing', version: 1 },
  });
  assert.ok(!statements.some((s) => /^(select|insert|update)/i.test(s.text)));
});

test('USG-9 USG-12 a fit counts only the limits that apply, and answers them or why not', async () => {
  const allowance = limitRow();
  const image = limitRow({ id: 'image', source: 'image' });
  const fit = async (maxMicrousd: bigint) => {
    const { db } = reads();
    return db.transaction((tx) =>
      counting([allowance, image]).checkFit(
        tx,
        {
          accountId: ACCOUNT,
          mode: 'live',
          allocations: [
            { source: 'llm', provider: 'openrouter', item: 'm', maxMicrousd },
          ],
        },
        AT,
      ),
    );
  };
  const within = await fit(650n);
  assert.ok('counted' in within);
  assert.deepEqual(
    within.counted.map((c) => c.limit.id),
    [allowance.id],
  );
  assert.deepEqual(await fit(651n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
});
