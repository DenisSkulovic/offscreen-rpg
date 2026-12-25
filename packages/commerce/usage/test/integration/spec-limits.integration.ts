// Setting and retiring limits on the real database: their identity, versions and  their bound,
// and the scope key. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  alloc,
  count,
  entries,
  open,
  opening,
  operation,
  retireScoped,
  rows,
  setScoped,
  spend,
} from '../fixtures/provisional.js';
import { fillLimits } from '../fixtures/seeded-rows.js';
import type { Route } from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const ROUTE: Route = ROUTE_A;
const SEPARATOR = '\u001f';

test('USG-85 a limit is named by its scope and its duration too: another of either is another limit', async () => {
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
  const first = { kind: 'set', version: 1 };
  assert.deepEqual(await set(provider, 300, 5000n), first);
  assert.deepEqual(await set(provider, 60, 1000n), first);
  assert.deepEqual(await set({ source: 'llm' }, 300, 2000n), first);
  assert.deepEqual(await set(provider, 300, 7000n, 1), {
    kind: 'set',
    version: 2,
  });
  assert.deepEqual(
    await rows(
      t.admin,
      `
        SELECT
          provider,
          duration_minutes AS minutes,
          amount_microusd::int AS amount,
          version
        FROM
          usage_limit
        WHERE
          account_id = $1
          AND "window" = 'elapsed'
        ORDER BY
          amount
      `,
      [accountId],
    ),
    [
      { provider: 'openrouter', minutes: 60, amount: 1000, version: 1 },
      { provider: null, minutes: 300, amount: 2000, version: 1 },
      { provider: 'openrouter', minutes: 300, amount: 7000, version: 2 },
    ],
  );
});

test('USG-4 USG-86 USG-88 a change of a limit is recorded once, however often it is repeated', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const change = {
    accountId,
    amountMicrousd: 6000n,
    expectedVersion: 1,
    changeId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'a larger budget',
  };
  assert.deepEqual(await setScoped(t.owner, change), {
    kind: 'set',
    version: 2,
  });
  assert.deepEqual(await setScoped(t.owner, change), {
    kind: 'existing',
    version: 2,
  });
  assert.deepEqual(
    await rows(
      t.admin,
      `
        SELECT
          change.version,
          change.kind,
          change.previous_microusd::int AS previous,
          change.amount_microusd::int AS amount,
          change.operator_id,
          change.reason
        FROM
          usage_limit_change AS change
          INNER JOIN usage_limit AS spending_limit ON spending_limit.id = change.limit_id
        WHERE
          spending_limit.account_id = $1
          AND change.version > 1
      `,
      [accountId],
    ),
    [
      {
        version: 2,
        kind: 'set',
        previous: 1000,
        amount: 6000,
        operator_id: 'operator-1',
        reason: 'a larger budget',
      },
    ],
  );
});

test('USG-61 USG-93 USG-94 USG-95 USG-97 a retired limit refuses nothing, and setting it again keeps its identity', async () => {
  operation(entries.administration, 'retireLimit');
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const sourceLimit = {
    accountId,
    scope: { source: 'llm' },
    window: 'lifetime',
    amountMicrousd: 300n,
  };
  assert.deepEqual(await setScoped(t.owner, sourceLimit), {
    kind: 'set',
    version: 1,
  });
  assert.deepEqual(await open(t.db, opening(accountId, [alloc(ROUTE, 500n)])), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  const changeId = randomUUID();
  const retire = { ...sourceLimit, changeId, expectedVersion: 1 };
  assert.deepEqual(await retireScoped(t.owner, retire), {
    kind: 'retired',
    version: 2,
  });
  assert.deepEqual(await retireScoped(t.owner, retire), {
    kind: 'existing',
    version: 2,
  });
  assert.deepEqual(
    await retireScoped(t.owner, { ...retire, reason: 'another reason' }),
    { kind: 'conflict' },
  );
  assert.deepEqual(
    await retireScoped(t.owner, {
      ...sourceLimit,
      changeId: randomUUID(),
      expectedVersion: 1,
    }),
    { kind: 'refused', code: 'version_mismatch' },
  );
  const [change] = await rows<{ kind: string }>(
    t.admin,
    `
      SELECT
        kind
      FROM
        usage_limit_change
      WHERE
        change_id = $1
    `,
    [changeId],
  );
  assert.equal(change?.kind, 'retire');
  // Retired: it applies to no new operation and counts nothing toward admission.
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 500n)]))).kind,
    'opened',
  );
  // Setting it again reactivates the same limit under the next version.
  assert.deepEqual(
    await setScoped(t.owner, {
      ...sourceLimit,
      changeId: randomUUID(),
      expectedVersion: 2,
    }),
    { kind: 'set', version: 3 },
  );
  assert.equal(
    await count(
      t.admin,
      'FROM usage_limit WHERE account_id = $1 AND source = $2 AND "window" = $3',
      [accountId, 'llm', 'lifetime'],
    ),
    1,
  );
  await assertReconciled(t.admin);
});

test('USG-10 USG-95 USG-117 a retired platform cap refuses nothing, and a retired allowance admits nothing', async () => {
  const own = await createTestDatabase();
  try {
    const { accountId } = await fundedAccount(own, { platformDay: 10n });
    const opens = () => open(own.db, opening(accountId, [alloc(ROUTE, 500n)]));
    assert.deepEqual(await opens(), {
      kind: 'refused',
      code: 'platform_limit_exceeded',
    });
    const retired = { kind: 'retired', version: 2 };
    assert.deepEqual(
      await retireScoped(own.owner, {
        accountId: null,
        window: 'day',
        amountMicrousd: 10n,
        expectedVersion: 1,
      }),
      retired,
    );
    assert.equal((await opens()).kind, 'opened');
    assert.deepEqual(
      await retireScoped(own.owner, {
        accountId,
        amountMicrousd: 1_000_000n,
        expectedVersion: 1,
      }),
      retired,
    );
    assert.deepEqual(await opens(), {
      kind: 'refused',
      code: 'account_limit_exceeded',
    });
  } finally {
    await own.close();
  }
});

test('USG-98 retiring and setting an elapsed limit again inside its current window does not reset what the window counts', async () => {
  operation(entries.administration, 'retireLimit');
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const elapsed = {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1000n,
  };
  assert.equal((await setScoped(t.owner, elapsed)).kind, 'set');
  await spend(t.db, accountId, ROUTE, 600n);
  assert.equal(
    (await retireScoped(t.owner, { ...elapsed, expectedVersion: 1 })).kind,
    'retired',
  );
  assert.deepEqual(
    await setScoped(t.owner, { ...elapsed, expectedVersion: 2 }),
    { kind: 'set', version: 3 },
  );
  assert.deepEqual(await open(t.db, opening(accountId, [alloc(ROUTE, 500n)])), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 400n)]))).kind,
    'opened',
  );
  await assertReconciled(t.admin);
});

test('USG-67 a payer has at most 32 active limits in one mode; retired ones, the other mode and other payers do not count', async () => {
  const { accountId } = await fundedAccount(t);
  const other = await fundedAccount(t);
  // With the lifetime limit it is funded by, 31 are active.
  await fillLimits(t.admin, accountId, 30);
  const month = { accountId, window: 'month', amountMicrousd: 1000n };
  const set = { kind: 'set', version: 1 };
  assert.deepEqual(await setScoped(t.owner, month), set);
  const week = { ...month, window: 'week' };
  assert.deepEqual(await setScoped(t.owner, week), {
    kind: 'refused',
    code: 'limit_bound',
  });
  assert.deepEqual(await setScoped(t.owner, { ...week, mode: 'live' }), set);
  assert.deepEqual(
    await setScoped(t.owner, { ...week, accountId: other.accountId }),
    set,
  );
});

test('USG-38 distinct scopes never share a scope key: a part holding the separator U+001F is refused by the database', async () => {
  const { accountId } = await fundedAccount(t);
  const meter = (
    source: string | null,
    provider: string | null,
    item: string | null,
  ) =>
    t.admin.query(
      `
        INSERT INTO
          usage_meter (
            id,
            mode,
            account_id,
            source,
            provider,
            item,
            settled_microusd,
            held_microusd
          )
        VALUES
          ($1, 'scripted', $2, $3, $4, $5, 0, 0)
      `,
      [randomUUID(), accountId, source, provider, item],
    );
  const limit = (
    source: string | null,
    provider: string | null,
    item: string | null,
  ) =>
    t.admin.query(
      `
        INSERT INTO
          usage_limit (
            id,
            mode,
            account_id,
            source,
            provider,
            item,
            "window",
            amount_microusd,
            version
          )
        VALUES
          ($1, 'scripted', $2, $3, $4, $5, 'lifetime', 1, 1)
      `,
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
    `
      SELECT
        scope_key
      FROM
        usage_meter
      WHERE
        account_id = $1
    `,
    [accountId],
  );
  assert.equal(keys.length, 1);
  assert.equal(
    new Set(keys.map((k) => k.scope_key)).size,
    keys.length,
    'one key per scope',
  );
});
