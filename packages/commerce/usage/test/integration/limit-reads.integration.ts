// Reading limits and spending on the real database: periods, what each limit counts, the platform's
// limits, and pages of scopes. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  alloc,
  entries,
  later,
  openBoundTo,
  operation,
  records,
  rows,
  scopeParts,
  setScoped,
  spend,
} from '../fixtures/provisional.js';
import { insertMeter } from '../fixtures/seeded-rows.js';
import type { Route } from '../fixtures/provisional.js';
import { must } from '../fixtures/must.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, show } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const ROUTE: Route = ROUTE_A;

test('USG-36 USG-214 an account’s limits are read with their current period and what they count in it', async () => {
  const { userId, accountId } = await fundedAccount(t);
  const amountMicrousd = 2000n;
  const scope = { source: 'llm' };
  const day = { accountId, scope, window: 'day', amountMicrousd };
  const elapsed = { accountId, window: 'elapsed', durationMinutes: 60 };
  await setScoped(t.owner, day);
  await setScoped(t.owner, { ...elapsed, amountMicrousd });
  const first = await spend(t.db, accountId, ROUTE, 300n);
  await openBoundTo(t.db, accountId, [alloc(ROUTE, 200n)]);
  const usage = await operation(entries.administration, 'readAccountUsage')(
    t.db,
    { userId, mode: 'scripted' },
  );
  const limits = records(usage.limits).filter((l) => l.accountId !== null);
  const periodOf = (window: string) => {
    const limit = must(limits.find((l) => l.window === window));
    return {
      start: new Date(String(limit.periodStart)),
      end: new Date(String(limit.periodEnd)),
      counted: [
        limit.settledMicrousd,
        limit.heldMicrousd,
        limit.remainingMicrousd,
      ],
    };
  };
  const [periods] = await rows<Record<'opened' | 'midnight' | 'next', Date>>(
    t.admin,
    `
      SELECT
        opened_at AS opened,
        opened_day::timestamp AT TIME ZONE 'Europe/Vilnius' AS midnight,
        (opened_day + 1)::timestamp AT TIME ZONE 'Europe/Vilnius' AS next
      FROM
        usage_operation
      WHERE
        id = $1
    `,
    [first],
  );
  const { opened, midnight, next } = must(periods);
  const counted = [300n, 200n, 1500n];
  assert.deepEqual(periodOf('day'), { start: midnight, end: next, counted });
  assert.deepEqual(periodOf('elapsed'), {
    start: opened,
    end: later(opened, 60),
    counted,
  });
});

test("USG-217 readPlatformLimits reports the platform's limits alone, as the account read reports them", async () => {
  const readAccountUsage = operation(
    entries.administration,
    'readAccountUsage',
  );
  const readPlatformLimits = operation(
    entries.administration,
    'readPlatformLimits',
  );
  const { userId } = await fundedAccount(t);
  const platform = await readPlatformLimits(t.db, { mode: 'scripted' });
  const limits = records(Reflect.get(platform, 'limits'));
  assert.ok(limits.length >= 2, show(platform));
  assert.ok(
    limits.every((l) => l.accountId === null),
    'only platform limits',
  );
  const usage = await readAccountUsage(t.db, { userId, mode: 'scripted' });
  assert.equal(usage.kind, 'account', show(usage));
  assert.deepEqual(
    limits,
    records(usage.limits).filter((l) => l.accountId === null),
    "the same figures as the account read's platform part",
  );
  await assertReconciled(t.admin);
});

test('USG-65 USG-222 USG-223 pages of an account’s spending go on after the last scope and return each scope once, in one order', async () => {
  const { userId, accountId } = await fundedAccount(t);
  // Three of them read alike to a language's order, which passes over the separator of the parts.
  const scopes = [
    {},
    { source: 'ab' },
    { provider: 'ab' },
    { source: 'a', provider: 'b' },
    { source: 'a', provider: 'b', item: 'i' },
    { source: 'a' },
  ];
  for (const scope of scopes) {
    await insertMeter(t.admin, accountId, 'scripted', scope);
  }
  await insertMeter(t.admin, accountId, 'live', { source: 'c' });
  const read = async (after: unknown, limit: number) => {
    const page = await operation(entries.administration, 'readAccountSpending')(
      t.db,
      { userId, mode: 'scripted', after, limit },
    );
    return records(page.scopes);
  };
  const all = await read(null, 100);
  const byText = (list: readonly unknown[]) => list.map(show).sort();
  assert.deepEqual(
    byText(all),
    byText(
      scopes.map((scope) => ({
        ...scopeParts(scope),
        settledMicrousd: 7n,
        heldMicrousd: 3n,
      })),
    ),
  );
  const paged: Record<string, unknown>[] = [];
  let page;
  do {
    const last = paged.at(-1);
    const { source, provider, item } = last ?? {};
    page = await read(last ? { source, provider, item } : null, 2);
    paged.push(...page);
  } while (page.length === 2);
  assert.deepEqual(paged, all);
});
