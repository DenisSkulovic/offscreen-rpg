// Specification tests of the metering statements about limits and their reads: scopes
// (USG-62), setting and retiring limits (USG-4, USG-61), bounds (USG-67), the account reads
// (USG-36, USG-65) and the scope key (USG-38).
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import {
  ROUTE_A,
  alloc,
  count,
  entries,
  open,
  opening,
  openBoundTo,
  operation,
  records,
  retireScoped,
  rows,
  scopeParts,
  scopesOf,
  setScoped,
  spend,
  type Route,
} from '../fixtures/provisional.js';
import { must } from '../fixtures/must.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, setPlatformLimit, show } from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});

const ROUTE: Route = ROUTE_A;
const SEPARATOR = '\u001f';

test('USG-62 a limit has one of five scopes, a route belongs to exactly those five, and an item without its source and provider is refused', async () => {
  const { accountId } = await fundedAccount(t);
  for (const scope of scopesOf(ROUTE)) {
    const set = await setScoped(t.owner, {
      accountId,
      scope,
      window: 'day',
      amountMicrousd: 1_000n,
    });
    assert.equal(set.status, 'set', `${show(scope)}: ${show(set)}`);
  }
  for (const scope of [
    { item: 'model-a' },
    { source: 'llm', item: 'model-a' },
    { provider: 'openrouter', item: 'model-a' },
  ]) {
    assert.deepEqual(
      await setScoped(t.owner, {
        accountId,
        scope,
        window: 'day',
        amountMicrousd: 1_000n,
      }),
      { status: 'denied', reason: 'invalid_input' },
      show(scope),
    );
  }
  await spend(t.db, accountId, ROUTE, 100n);
  const meters = await rows<{
    source: string | null;
    provider: string | null;
    item: string | null;
  }>(
    t.admin,
    'select source, provider, item from usage_meter where account_id = $1 order by 1, 2, 3',
    [accountId],
  );
  assert.deepEqual(
    meters.map((m) => show([m.source, m.provider, m.item])).sort(),
    scopesOf(ROUTE)
      .map((scope) => {
        const { source, provider, item } = scopeParts(scope);
        return show([source, provider, item]);
      })
      .sort(),
  );
  await assertReconciled(t.admin);
});

test('USG-4 setLimit names a limit by mode, payer, scope, window and duration, checks the version, records the change and replays by change identity', async () => {
  const { accountId } = await fundedAccount(t);
  const changeId = randomUUID();
  const spec = {
    accountId,
    scope: { provider: 'openrouter' },
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 5_000n,
    changeId,
    operatorId: 'operator-1',
    reason: 'five hour budget',
  };
  assert.deepEqual(await setScoped(t.owner, spec), {
    status: 'set',
    version: 1,
  });
  const [change] = await rows<{
    version: number;
    previous: string | null;
    amount: string;
    operator_id: string;
    reason: string;
  }>(
    t.admin,
    'select version, previous_microusd::text as previous, amount_microusd::text as amount, operator_id, reason from usage_limit_change where change_id = $1',
    [changeId],
  );
  assert.deepEqual(change, {
    version: 1,
    previous: null,
    amount: '5000',
    operator_id: 'operator-1',
    reason: 'five hour budget',
  });
  assert.deepEqual(await setScoped(t.owner, spec), {
    status: 'existing',
    version: 1,
  });
  assert.deepEqual(
    await setScoped(t.owner, { ...spec, amountMicrousd: 6_000n }),
    { status: 'conflict' },
  );
  // The same scope and window with another duration is another limit.
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      durationMinutes: 60,
    }),
    { status: 'set', version: 1 },
  );
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      amountMicrousd: 7_000n,
      expectedVersion: 1,
    }),
    { status: 'set', version: 2 },
  );
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      amountMicrousd: 8_000n,
      expectedVersion: 1,
    }),
    { status: 'denied', reason: 'version_mismatch' },
  );
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      scope: { source: 'llm' },
      expectedVersion: 3,
    }),
    { status: 'denied', reason: 'version_mismatch' },
  );
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      accountId: randomUUID(),
    }),
    { status: 'denied', reason: 'account_missing' },
  );
  assert.deepEqual(
    await setScoped(t.owner, {
      ...spec,
      changeId: randomUUID(),
      accountId: null,
    }),
    { status: 'denied', reason: 'invalid_input' },
  );
  await assertReconciled(t.admin);
});

test('USG-61 retireLimit retires any limit, the allowance and a platform cap included, and setting it again keeps its identity and its current window', async () => {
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
  // The platform's cap can go, and so can the allowance: then there is none to spend.
  for (const [owner, window, amountMicrousd] of [
    [null, 'day', 1n],
    [accountId, 'lifetime', 100_000n],
  ] as const) {
    const retired = await retireScoped(t.owner, {
      accountId: owner,
      window,
      amountMicrousd,
      expectedVersion: 1,
    });
    assert.deepEqual(retired, { status: 'retired', version: 2 });
  }
  assert.deepEqual(await open(t.db, opening(accountId, [alloc(ROUTE, 1n)])), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  // Other tests of this file share the platform's limits.
  await setPlatformLimit(t, 'scripted', 'day', 1_000_000_000n);
  await assertReconciled(t.admin);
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

test('USG-67 at most 32 active limits per mode and payer, elapsed durations of 60 to 527040 minutes and 1 to 8 allocations', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const elapsed = (durationMinutes: number, extra = {}) => ({
    accountId,
    window: 'elapsed',
    durationMinutes,
    amountMicrousd: 1_000n,
    ...extra,
  });
  assert.equal((await setScoped(t.owner, elapsed(527_040))).status, 'set');
  for (const bad of [59, 527_041]) {
    assert.equal(
      (await setScoped(t.owner, elapsed(bad))).status,
      'denied',
      String(bad),
    );
  }
  for (let minutes = 60; minutes < 90; minutes += 1) {
    assert.equal((await setScoped(t.owner, elapsed(minutes))).status, 'set');
  }
  // The funded lifetime limit and 31 elapsed limits are active: 32.
  assert.deepEqual(await setScoped(t.owner, elapsed(90)), {
    status: 'denied',
    reason: 'limit_bound',
  });
  assert.equal(
    (await retireScoped(t.owner, elapsed(61, { expectedVersion: 1 }))).status,
    'retired',
  );
  assert.equal((await setScoped(t.owner, elapsed(90))).status, 'set');
  // The other mode has its own 32.
  assert.equal(
    (await setScoped(t.owner, elapsed(91, { mode: 'live' }))).status,
    'set',
  );
  assert.deepEqual(
    await setScoped(t.owner, elapsed(61, { expectedVersion: 2 })),
    { status: 'denied', reason: 'limit_bound' },
  );
  // The platform has its own 32 per mode: the two the fixture sets and 30 more.
  for (let i = 0; i < 30; i += 1) {
    assert.equal(
      (
        await setScoped(t.owner, {
          accountId: null,
          scope: { source: `source-${String(i)}` },
          window: 'month',
          amountMicrousd: 1_000n,
        })
      ).status,
      'set',
    );
  }
  assert.deepEqual(
    await setScoped(t.owner, {
      accountId: null,
      scope: { source: 'one-too-many' },
      window: 'month',
      amountMicrousd: 1_000n,
    }),
    { status: 'denied', reason: 'limit_bound' },
  );
  const routes = Array.from({ length: 9 }, (_, i) => ({
    ...ROUTE,
    item: `model-${String(i)}`,
  }));
  const eight = await open(
    t.db,
    opening(
      accountId,
      routes.slice(0, 8).map((r) => alloc(r, 10n)),
    ),
  );
  assert.equal(eight.status, 'opened', show(eight));
  const operationsBefore = await count(t.admin, 'from usage_operation');
  for (const allocations of [routes.map((r) => alloc(r, 10n)), []]) {
    assert.equal(
      (await open(t.db, opening(accountId, allocations))).status,
      'denied',
    );
  }
  assert.equal(await count(t.admin, 'from usage_operation'), operationsBefore);
  await assertReconciled(t.admin);
});

test('USG-36 readAccountUsage reports each active limit with its scope, window, version, period and what it counts', async () => {
  const readAccountUsage = operation(
    entries.administration,
    'readAccountUsage',
  );
  const { userId, accountId } = await fundedAccount(t, { account: 5_000n });
  for (const spec of [
    {
      accountId,
      scope: { source: 'llm' },
      window: 'day',
      amountMicrousd: 2_000n,
    },
    {
      accountId,
      window: 'elapsed',
      durationMinutes: 60,
      amountMicrousd: 3_000n,
    },
    {
      accountId,
      scope: { source: 'image' },
      window: 'elapsed',
      durationMinutes: 300,
      amountMicrousd: 3_000n,
    },
  ]) {
    assert.equal((await setScoped(t.owner, spec)).status, 'set');
  }
  await spend(t.db, accountId, ROUTE, 300n);
  await openBoundTo(t.db, accountId, [alloc(ROUTE, 200n)]);
  const usage = await readAccountUsage(t.db, { userId, mode: 'scripted' });
  assert.equal(usage.status, 'account', show(usage));
  const limits = records(usage.limits);
  const find = (window: string, accountScoped: boolean) =>
    limits.find(
      (l) => l.window === window && (l.accountId !== null) === accountScoped,
    );
  const bounds = (
    await rows<{ start: Date; end: Date }>(
      t.admin,
      `select (date_trunc('day', now() at time zone 'Europe/Vilnius')) at time zone 'Europe/Vilnius' as start,
                (date_trunc('day', now() at time zone 'Europe/Vilnius') + interval '1 day') at time zone 'Europe/Vilnius' as "end"`,
    )
  )[0];
  const day = must(find('day', true));
  assert.deepEqual(day.scope, scopeParts({ source: 'llm' }));
  assert.deepEqual(
    [day.version, day.settledMicrousd, day.heldMicrousd, day.remainingMicrousd],
    [1, 300n, 200n, 1_500n],
  );
  assert.deepEqual(
    [new Date(String(day.periodStart)), new Date(String(day.periodEnd))],
    [bounds?.start, bounds?.end],
  );
  const lifetime = must(find('lifetime', true));
  assert.equal(lifetime.periodStart, null);
  assert.equal(lifetime.periodEnd, null);
  // The route's admissions opened the all-usage elapsed window: it starts at the first one.
  const [window] = await rows<{ starts: Date; ends: Date }>(
    t.admin,
    `select w.starts_at as starts, w.ends_at as ends from usage_limit_window w
       join usage_limit l on l.id = w.limit_id where l.account_id = $1 and l."window" = 'elapsed'`,
    [accountId],
  );
  const [first] = await rows<{ opened: Date }>(
    t.admin,
    'select min(opened_at) as opened from usage_operation where account_id = $1',
    [accountId],
  );
  const elapsed = must(limits.find((l) => l.durationMinutes === 60));
  assert.equal(elapsed.durationMinutes, 60);
  assert.deepEqual(
    [
      new Date(String(elapsed.periodStart)),
      new Date(String(elapsed.periodEnd)),
    ],
    [first?.opened, new Date(Number(first?.opened) + 60 * 60_000)],
  );
  assert.deepEqual(
    [window?.starts, window?.ends],
    [first?.opened, new Date(Number(first?.opened) + 60 * 60_000)],
  );
  // A limit on a scope the route does not touch has no window of its own.
  const untouched = must(limits.find((l) => l.durationMinutes === 300));
  assert.equal(untouched.periodStart, null);
  assert.equal(untouched.periodEnd, null);
  assert.deepEqual(
    await readAccountUsage(t.db, { userId: 'nobody', mode: 'scripted' }),
    { status: 'account_missing' },
  );
  await assertReconciled(t.admin);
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

test("USG-65 readAccountSpending returns the account's scopes in stable pages of at most 100, each scope once", async () => {
  const readAccountSpending = operation(
    entries.administration,
    'readAccountSpending',
  );
  const { userId, accountId } = await fundedAccount(t);
  // 250 scopes: everything, 5 sources, 4 providers, 20 source and provider pairs, 220 items.
  const scopes: (string | null)[][] = [[null, null, null]];
  for (let s = 0; s < 5; s += 1) {
    scopes.push([`s${String(s)}`, null, null]);
  }
  for (let p = 0; p < 4; p += 1) {
    scopes.push([null, `p${String(p)}`, null]);
  }
  for (let s = 0; s < 5; s += 1) {
    for (let p = 0; p < 4; p += 1) {
      scopes.push([`s${String(s)}`, `p${String(p)}`, null]);
    }
  }
  for (let i = 0; scopes.length < 250; i += 1) {
    scopes.push([
      `s${String(i % 5)}`,
      `p${String(i % 4)}`,
      `item-${String(i).padStart(3, '0')}`,
    ]);
  }
  for (const [source, provider, item] of scopes) {
    await t.admin.query(
      `insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd, held_microusd)
         values ($1, 'scripted', $2, $3, $4, $5, 7, 3)`,
      [randomUUID(), accountId, source, provider, item],
    );
  }
  // The other mode's money is in no page.
  await t.admin.query(
    `insert into usage_meter (id, mode, account_id, settled_microusd, held_microusd)
       values ($1, 'live', $2, 9, 9)`,
    [randomUUID(), accountId],
  );
  const seen: string[] = [];
  let cursor: unknown = null;
  let pages = 0;
  for (;;) {
    const page = await readAccountSpending(t.db, {
      userId,
      mode: 'scripted',
      after: cursor,
      limit: 100,
    });
    assert.equal(page.status, 'page', show(page));
    const items = records(page.scopes);
    if (items.length === 0) {
      break;
    }
    assert.ok(items.length <= 100);
    pages += 1;
    for (const scope of items) {
      assert.equal(scope.settledMicrousd, 7n);
      assert.equal(scope.heldMicrousd, 3n);
      seen.push(show([scope.source, scope.provider, scope.item]));
    }
    const last = items.at(-1);
    cursor = {
      source: last?.source ?? null,
      provider: last?.provider ?? null,
      item: last?.item ?? null,
    };
    if (items.length < 100) {
      break;
    }
  }
  assert.equal(pages, 3);
  assert.equal(seen.length, 250);
  assert.equal(new Set(seen).size, 250);
  const expected = scopes
    .map((s) => show(s))
    .sort((a, b) => {
      const x: unknown = JSON.parse(a);
      const y: unknown = JSON.parse(b);
      assert.ok(Array.isArray(x) && Array.isArray(y));
      for (let i = 0; i < 3; i += 1) {
        if (x[i] === y[i]) {
          continue;
        }
        if (x[i] === null) {
          return -1;
        }
        if (y[i] === null) {
          return 1;
        }
        return String(x[i]) < String(y[i]) ? -1 : 1;
      }
      return 0;
    });
  assert.deepEqual(
    seen,
    expected,
    'source, provider, item with absent parts first',
  );
  for (const limit of [0, 101]) {
    assert.deepEqual(
      await readAccountSpending(t.db, {
        userId,
        mode: 'scripted',
        after: null,
        limit,
      }),
      { status: 'denied', reason: 'invalid_input' },
    );
  }
  assert.deepEqual(
    await readAccountSpending(t.db, {
      userId: 'nobody',
      mode: 'scripted',
      after: null,
      limit: 10,
    }),
    { status: 'account_missing' },
  );
});

test('USG-71 an account is listed with neither a narrower limit nor a narrower scope as its allowance or spending', async () => {
  const { userId, accountId } = await fundedAccount(t);
  const mode = 'live';
  const listed = async () =>
    records(
      await operation(entries.administration, 'listUsageAccounts')(t.db, {
        after: null,
        limit: 100,
      }),
    ).find((row) => row.userId === userId)?.modes;
  const spent = { spentMicrousd: 0n, provisionalMicrousd: 0n };
  const scripted = { allowanceMicrousd: 1_000_000n, ...spent };
  const none = { allowanceMicrousd: null, ...spent };
  const narrower = [
    { window: 'month' },
    { scope: { source: 'llm' } },
    { scope: { provider: 'openrouter' } },
  ];
  for (const limit of narrower) {
    const amountMicrousd = 4_000n;
    await setScoped(t.owner, { accountId, mode, amountMicrousd, ...limit });
  }
  for (const [source, provider] of [
    ['llm', null],
    [null, 'openrouter'],
  ]) {
    await t.admin.query(
      `insert into usage_meter (id, mode, account_id, source, provider, settled_microusd, held_microusd)
         values ($1, 'live', $2, $3, $4, 7, 3)`,
      [randomUUID(), accountId, source, provider],
    );
  }
  assert.deepEqual(await listed(), { scripted, live: none });
  const amountMicrousd = 5_000n;
  await setScoped(t.owner, { accountId, mode, amountMicrousd });
  assert.deepEqual(await listed(), {
    scripted,
    live: { ...none, allowanceMicrousd: 5_000n },
  });
  await retireScoped(t.owner, {
    accountId,
    mode,
    amountMicrousd,
    expectedVersion: 1,
  });
  assert.deepEqual(await listed(), { scripted, live: none });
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
