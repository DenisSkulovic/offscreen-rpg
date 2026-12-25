// Reading accounts on the real database: the list of accounts, its pages, and that what a read shows
// is one state of the database (USG-36, USG-71, USG-213).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createAccount,
  listUsageAccounts,
} from '../fixtures/administration.js';
import { correctAttempt, settleAttempt } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { freeze } from '../fixtures/freeze.js';
import {
  ROUTE_A,
  ROUTE_IMAGE,
  retireScoped,
  setScoped,
  spend,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  run,
  usageOf,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

/** An account with one call settled at an estimate of 200. */
async function estimatedAccount() {
  const { userId, accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        costUsd: '0.0002',
        effectId: `e-${randomUUID()}`,
        basis: 'estimated',
      },
    }),
  );
  return { userId, accountId, attemptId };
}

/** Starts a read that has its totals and waits for the attempts while their estimate is corrected to 50. */
async function readDuringCorrection<T>(
  attemptId: string,
  read: () => Promise<T>,
): Promise<T> {
  const { reading } = await run(t.owner, async (tx, fin) => {
    // Holds the read between the totals it counted and the attempts it reads next.
    await tx.execute(sql`LOCK TABLE usage_attempt IN ACCESS EXCLUSIVE MODE`);
    const reading = read();
    await t.waitUntilBlocked();
    const corrected = await correctAttempt(tx, fin, {
      attemptId,
      costUsd: '0.00005',
    });
    assert.equal(corrected.kind, 'corrected');
    return { reading };
  });
  return await reading;
}

test('USG-71 accounts are listed by user identifier, a page at a time', async () => {
  const own = await createTestDatabase();
  try {
    // Names that byte order and a language's order sort differently.
    const names = ['b', 'A', 'a-1', 'a1', 'B', 'a'];
    for (const name of names) {
      await run(own.db, (tx, fin) => createAccount(tx, fin, name));
    }
    const listed: string[] = [];
    let page;
    do {
      const after = listed.at(-1) ?? null;
      page = await listUsageAccounts(own.db, { after, limit: 2 });
      listed.push(...page.map((row) => row.userId));
    } while (page.length === 2);
    const stored = await own.admin.query<{ user_id: string }>(`
      SELECT
        user_id
      FROM
        usage_account
      ORDER BY
        user_id
    `);
    assert.deepEqual(
      listed,
      stored.rows.map((row) => row.user_id),
    );
    assert.equal(listed.length, names.length);
  } finally {
    await own.close();
  }
});

test('USG-225 USG-226 an account is listed with its freeze, its allowance and all it spent, never a narrower limit or scope', async () => {
  const { userId, accountId } = await fundedAccount(t, { account: 5000n });
  // In the other mode it has narrower limits only, and an allowance that was retired.
  const live = { accountId, mode: 'live', amountMicrousd: 4000n } as const;
  for (const narrower of [
    { window: 'month' },
    { scope: { source: 'llm' } },
    { scope: { provider: 'openrouter' } },
    {},
  ]) {
    await setScoped(t.owner, { ...live, ...narrower });
  }
  await retireScoped(t.owner, { ...live, expectedVersion: 1 });
  await spend(t.db, accountId, ROUTE_A, 300n);
  await spend(t.db, accountId, ROUTE_IMAGE, 200n);
  await freeze(t, accountId);
  const listed = (
    await listUsageAccounts(t.db, { after: null, limit: 100 })
  ).find((row) => row.userId === userId);
  assert.partialDeepStrictEqual(listed, {
    frozen: true,
    modes: {
      scripted: {
        allowanceMicrousd: 5000n,
        spentMicrousd: 500n,
        provisionalMicrousd: 0n,
      },
      live: {
        allowanceMicrousd: null,
        spentMicrousd: 0n,
        provisionalMicrousd: 0n,
      },
    },
  });
  assert.ok(Date.parse(must(listed).createdAt) > 0);
});

test('USG-227 a page of accounts shorter than its limit is the last', async () => {
  const own = await createTestDatabase();
  try {
    for (const name of ['a', 'b', 'c']) {
      await run(own.db, (tx, fin) => createAccount(tx, fin, name));
    }

    const page = async (after: string | null) =>
      (await listUsageAccounts(own.db, { after, limit: 2 })).map(
        ({ userId }) => userId,
      );

    assert.deepEqual(await page(null), ['a', 'b']);
    assert.deepEqual(await page('b'), ['c']);
    assert.deepEqual(await page('c'), []);
  } finally {
    await own.close();
  }
});

test('USG-36 USG-213 an account’s limits and its estimates are read as of one moment, though a correction commits between', async () => {
  const { accountId, attemptId } = await estimatedAccount();
  const read = async () => {
    const { limits, provisionalMicrousd } = await usageOf(
      t,
      accountId,
      'scripted',
    );
    const own = must(limits.find((l) => l.accountId === accountId));
    return [own.settledMicrousd, provisionalMicrousd];
  };

  const during = await readDuringCorrection(attemptId, read);

  assert.deepEqual(during, [200n, 200n]);
  assert.deepEqual(await read(), [50n, 0n]);
});

test('USG-213 a page of accounts shows what was spent and its estimates as of one moment, though a correction commits between', async () => {
  const { userId, attemptId } = await estimatedAccount();
  const read = async () => {
    const page = await listUsageAccounts(t.db, { after: null, limit: 100 });
    const { scripted } = must(page.find((row) => row.userId === userId)).modes;
    return [scripted.spentMicrousd, scripted.provisionalMicrousd];
  };

  const during = await readDuringCorrection(attemptId, read);

  assert.deepEqual(during, [200n, 200n]);
  assert.deepEqual(await read(), [50n, 0n]);
});
