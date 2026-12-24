// Specification tests of the metering statements about limits and their reads: scopes
// (USG-62), setting and retiring limits (USG-4, USG-61), bounds (USG-67), the account reads
// (USG-36, USG-65) and the scope key (USG-38).
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import {
  ROUTE_A,
  alloc,
  count,
  entries,
  fillLimits,
  insertMeter,
  later,
  open,
  opening,
  openBoundTo,
  operation,
  records,
  retireScoped,
  rows,
  scopeParts,
  setScoped,
  spend,
  type Route,
} from '../fixtures/provisional.js';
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
const SEPARATOR = '\u001f';

test('USG-4 a limit is named by its scope and its duration too: another of either is another limit', async () => {
  const { accountId } = await fundedAccount(t);
  const provider = { provider: 'openrouter' };
  const set = (
    scope: Partial<Route>,
    durationMinutes: number,
    amountMicrousd: bigint,
    expectedVersion: number | null = null,
  ) =>
    setScoped(t.owner, {
      accountId,
      scope,
      window: 'elapsed',
      durationMinutes,
      amountMicrousd,
      expectedVersion,
    });
  const first = { status: 'set', version: 1 };
  assert.deepEqual(await set(provider, 300, 5_000n), first);
  assert.deepEqual(await set(provider, 60, 1_000n), first);
  assert.deepEqual(await set({ source: 'llm' }, 300, 2_000n), first);
  assert.deepEqual(await set(provider, 300, 7_000n, 1), {
    status: 'set',
    version: 2,
  });
  assert.deepEqual(
    await rows(
      t.admin,
      `select provider, duration_minutes as minutes, amount_microusd::int as amount, version from usage_limit
       where account_id = $1 and "window" = 'elapsed' order by amount`,
      [accountId],
    ),
    [
      { provider: 'openrouter', minutes: 60, amount: 1_000, version: 1 },
      { provider: null, minutes: 300, amount: 2_000, version: 1 },
      { provider: 'openrouter', minutes: 300, amount: 7_000, version: 2 },
    ],
  );
});

test('USG-4 a change of a limit is recorded once, however often it is repeated', async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const change = {
    accountId,
    amountMicrousd: 6_000n,
    expectedVersion: 1,
    changeId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'a larger budget',
  };
  assert.deepEqual(await setScoped(t.owner, change), {
    status: 'set',
    version: 2,
  });
  assert.deepEqual(await setScoped(t.owner, change), {
    status: 'existing',
    version: 2,
  });
  assert.deepEqual(
    await rows(
      t.admin,
      `select c.version, c.kind, c.previous_microusd::int as previous, c.amount_microusd::int as amount, c.operator_id, c.reason
       from usage_limit_change c join usage_limit l on l.id = c.limit_id where l.account_id = $1 and c.version > 1`,
      [accountId],
    ),
    [
      {
        version: 2,
        kind: 'set',
        previous: 1_000,
        amount: 6_000,
        operator_id: 'operator-1',
        reason: 'a larger budget',
      },
    ],
  );
});

test('USG-61 a retired limit refuses nothing, and setting it again keeps its identity', async () => {
  operation(entries.administration, 'retireLimit');
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const sourceLimit = {
    accountId,
    scope: { source: 'llm' },
    window: 'lifetime',
    amountMicrousd: 300n,
  };
  assert.deepEqual(await setScoped(t.owner, sourceLimit), {
    status: 'set',
    version: 1,
  });
  assert.deepEqual(await open(t.db, opening(accountId, [alloc(ROUTE, 500n)])), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  const changeId = randomUUID();
  const retire = { ...sourceLimit, changeId, expectedVersion: 1 };
  assert.deepEqual(await retireScoped(t.owner, retire), {
    status: 'retired',
    version: 2,
  });
  assert.deepEqual(await retireScoped(t.owner, retire), {
    status: 'existing',
    version: 2,
  });
  assert.deepEqual(
    await retireScoped(t.owner, { ...retire, reason: 'another reason' }),
    { status: 'conflict' },
  );
  assert.deepEqual(
    await retireScoped(t.owner, {
      ...sourceLimit,
      changeId: randomUUID(),
      expectedVersion: 1,
    }),
    { status: 'denied', reason: 'version_mismatch' },
  );
  const [change] = await rows<{ kind: string }>(
    t.admin,
    'select kind from usage_limit_change where change_id = $1',
    [changeId],
  );
  assert.equal(change?.kind, 'retire');
  // Retired: it applies to no new operation and counts nothing toward admission.
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 500n)]))).status,
    'opened',
  );
  // Setting it again reactivates the same limit under the next version.
  assert.deepEqual(
    await setScoped(t.owner, {
      ...sourceLimit,
      changeId: randomUUID(),
      expectedVersion: 2,
    }),
    { status: 'set', version: 3 },
  );
  assert.equal(
    await count(
      t.admin,
      'from usage_limit where account_id = $1 and source = $2 and "window" = $3',
      [accountId, 'llm', 'lifetime'],
    ),
    1,
  );
  await assertReconciled(t.admin);
});

test('USG-61 a retired platform cap refuses nothing, and a retired allowance admits nothing', async () => {
  const own = await createTestDatabase();
  try {
    const { accountId } = await fundedAccount(own, { platformDay: 10n });
    const opens = () => open(own.db, opening(accountId, [alloc(ROUTE, 500n)]));
    assert.deepEqual(await opens(), {
      status: 'denied',
      reason: 'platform_limit_exceeded',
    });
    const retired = { status: 'retired', version: 2 };
    assert.deepEqual(
      await retireScoped(own.owner, {
        accountId: null,
        window: 'day',
        amountMicrousd: 10n,
        expectedVersion: 1,
      }),
      retired,
    );
    assert.equal((await opens()).status, 'opened');
    assert.deepEqual(
      await retireScoped(own.owner, {
        accountId,
        amountMicrousd: 1_000_000n,
        expectedVersion: 1,
      }),
      retired,
    );
    assert.deepEqual(await opens(), {
      status: 'denied',
      reason: 'account_limit_exceeded',
    });
  } finally {
    await own.close();
  }
});

test('USG-61 retiring and setting an elapsed limit again inside its current window does not reset what the window counts', async () => {
  operation(entries.administration, 'retireLimit');
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const elapsed = {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1_000n,
  };
  assert.equal((await setScoped(t.owner, elapsed)).status, 'set');
  await spend(t.db, accountId, ROUTE, 600n);
  assert.equal(
    (await retireScoped(t.owner, { ...elapsed, expectedVersion: 1 })).status,
    'retired',
  );
  assert.deepEqual(
    await setScoped(t.owner, { ...elapsed, expectedVersion: 2 }),
    { status: 'set', version: 3 },
  );
  assert.deepEqual(await open(t.db, opening(accountId, [alloc(ROUTE, 500n)])), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 400n)]))).status,
    'opened',
  );
  await assertReconciled(t.admin);
});

test('USG-67 a payer has at most 32 active limits in one mode; retired ones, the other mode and other payers do not count', async () => {
  const { accountId } = await fundedAccount(t);
  const other = await fundedAccount(t);
  // With the lifetime limit it is funded by, 31 are active.
  await fillLimits(t.admin, accountId, 30);
  const month = { accountId, window: 'month', amountMicrousd: 1_000n };
  const set = { status: 'set', version: 1 };
  assert.deepEqual(await setScoped(t.owner, month), set);
  const week = { ...month, window: 'week' };
  assert.deepEqual(await setScoped(t.owner, week), {
    status: 'denied',
    reason: 'limit_bound',
  });
  assert.deepEqual(await setScoped(t.owner, { ...week, mode: 'live' }), set);
  assert.deepEqual(
    await setScoped(t.owner, { ...week, accountId: other.accountId }),
    set,
  );
});

test('USG-36 an account’s limits are read with their current period and what they count in it', async () => {
  const { userId, accountId } = await fundedAccount(t);
  const amountMicrousd = 2_000n;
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
    `select opened_at as opened, opened_day::timestamp at time zone 'Europe/Vilnius' as midnight,
       (opened_day + 1)::timestamp at time zone 'Europe/Vilnius' as next from usage_operation where id = $1`,
    [first],
  );
  const { opened, midnight, next } = must(periods);
  const counted = [300n, 200n, 1_500n];
  assert.deepEqual(periodOf('day'), { start: midnight, end: next, counted });
  assert.deepEqual(periodOf('elapsed'), {
    start: opened,
    end: later(opened, 60),
    counted,
  });
});

test("USG-36 readPlatformLimits reports the platform's limits alone, as the account read reports them", async () => {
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
  assert.equal(usage.status, 'account', show(usage));
  assert.deepEqual(
    limits,
    records(usage.limits).filter((l) => l.accountId === null),
    "the same figures as the account read's platform part",
  );
  await assertReconciled(t.admin);
});

test('USG-65 pages of an account’s spending go on after the last scope and return each scope once, in one order', async () => {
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

test('USG-38 distinct scopes never share a scope key: a part holding the separator U+001F is refused by the database', async () => {
  const { accountId } = await fundedAccount(t);
  const meter = (
    source: string | null,
    provider: string | null,
    item: string | null,
  ) =>
    t.admin.query(
      `insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd, held_microusd)
         values ($1, 'scripted', $2, $3, $4, $5, 0, 0)`,
      [randomUUID(), accountId, source, provider, item],
    );
  const limit = (
    source: string | null,
    provider: string | null,
    item: string | null,
  ) =>
    t.admin.query(
      `insert into usage_limit (id, mode, account_id, source, provider, item, "window", amount_microusd, version)
         values ($1, 'scripted', $2, $3, $4, $5, 'lifetime', 1, 1)`,
      [randomUUID(), accountId, source, provider, item],
    );
  await meter('a', 'b', null);
  await limit('a', 'b', null);
  const refused = (code: string) => (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    Reflect.get(error, 'code') === code;
  for (const [source, provider, item] of [
    [`a${SEPARATOR}b`, null, null],
    ['a', `b${SEPARATOR}c`, null],
    ['a', 'b', `c${SEPARATOR}d`],
    [SEPARATOR, SEPARATOR, SEPARATOR],
  ] as const) {
    await assert.rejects(meter(source, provider, item), refused('23514'));
    await assert.rejects(limit(source, provider, item), refused('23514'));
  }
  const keys = await rows<{ scope_key: string }>(
    t.admin,
    'select scope_key from usage_meter where account_id = $1',
    [accountId],
  );
  assert.equal(keys.length, 1);
  assert.equal(
    new Set(keys.map((k) => k.scope_key)).size,
    keys.length,
    'one key per scope',
  );
});
