// The platform's totals in parts (USG-327 to USG-329). This release writes part 0 only, and its
// database holds no other part; a case with more parts first leaves the database as the release that
// writes them does, without the old key and the checks on totals. Needs DB_TEST_ADMIN_URL (a
// disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import type { Client } from 'pg';
import { readPlatformLimits } from '../fixtures/administration.js';
import { correctAttempt, settleAttempt } from '../fixtures/funded.js';
import {
  ROUTE_A,
  alloc,
  open,
  opening,
  openBoundTo,
  rows,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { meterOf } from '../fixtures/stored-money.js';
import {
  authorized,
  fundedAccount,
  run,
  setPlatformLimit,
} from '../fixtures/usage.js';

/** The last migration of the release before. */
const SCHEMA_BEFORE = '0084_model_call_inputs';

async function ownDatabase(
  body: (own: TestDatabase) => Promise<void>,
  options: Parameters<typeof createTestDatabase>[0] = {},
): Promise<void> {
  const own = await createTestDatabase(options);
  try {
    await body(own);
  } finally {
    await own.close();
  }
}

async function leaveAsTheReleaseThatWritesParts(admin: Client): Promise<void> {
  await admin.query(`
    ALTER TABLE usage_meter
    DROP CONSTRAINT usage_meter_scope_unique,
    DROP CONSTRAINT usage_meter_amounts_check
  `);
  await admin.query(`
    ALTER TABLE usage_meter_day
    DROP CONSTRAINT usage_meter_day_amount_check
  `);
}

/** Moves `amount` of every total of the platform, and of its days, from part 0 to `part`. */
async function moveToPart(
  admin: Client,
  part: number,
  amount: bigint,
): Promise<void> {
  await admin.query(
    `
      INSERT INTO
        usage_meter (id, mode, source, provider, item, part, settled_microusd)
      SELECT
        gen_random_uuid(),
        mode,
        source,
        provider,
        item,
        $1::smallint,
        $2::bigint
      FROM
        usage_meter
      WHERE
        account_id IS NULL
        AND part = 0
    `,
    [part, amount],
  );
  await admin.query(
    `
      INSERT INTO
        usage_meter_day (meter_id, "day", settled_microusd)
      SELECT
        moved.id,
        meter_day."day",
        $2::bigint
      FROM
        usage_meter AS moved
        INNER JOIN usage_meter AS first ON first.account_id IS NULL
        AND first.part = 0
        AND first.scope_key = moved.scope_key
        AND first.mode = moved.mode
        INNER JOIN usage_meter_day AS meter_day ON meter_day.meter_id = first.id
      WHERE
        moved.account_id IS NULL
        AND moved.part = $1
    `,
    [part, amount],
  );
  await admin.query(
    `
      UPDATE usage_meter
      SET
        settled_microusd = settled_microusd - $1::bigint
      WHERE
        account_id IS NULL
        AND part = 0
    `,
    [amount],
  );
  await admin.query(
    `
      UPDATE usage_meter_day AS meter_day
      SET
        settled_microusd = meter_day.settled_microusd - $1::bigint
      FROM
        usage_meter AS meter
      WHERE
        meter.id = meter_day.meter_id
        AND meter.account_id IS NULL
        AND meter.part = 0
    `,
    [amount],
  );
}

/** What each part of the platform's total over everything holds. */
async function listParts(admin: Client): Promise<readonly string[]> {
  const found = await rows<{ part: string }>(
    admin,
    `
      SELECT
        part || ':' || settled_microusd AS part
      FROM
        usage_meter
      WHERE
        account_id IS NULL
        AND scope_key = chr(31) || chr(31)
      ORDER BY
        usage_meter.part
    `,
  );
  return found.map(({ part }) => part);
}

/** A settled call of a new account that cost `microusd`, which is below 100. */
async function settle(
  own: TestDatabase,
  microusd: number,
  basis: 'reported' | 'estimated' = 'reported',
): Promise<string> {
  const { accountId } = await fundedAccount(own);
  const operationId = await openBoundTo(own.db, accountId, [
    alloc(ROUTE_A, 100n),
  ]);
  const attemptId = await authorized(own.db, operationId, 100n);
  const settled = await run(own.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        costUsd: `0.0000${String(microusd)}`,
        effectId: null,
        basis,
      },
    }),
  );
  assert.equal(settled.kind, 'settled');
  return attemptId;
}

async function listSpent(own: TestDatabase): Promise<readonly bigint[]> {
  const { limits } = await readPlatformLimits(own.db, { mode: 'scripted' });
  return limits.map(({ settledMicrousd }) => settledMicrousd);
}

test('USG-38 USG-327 a platform limit has spent the sum of all parts, one of them below zero, and an opening is decided by that sum', async () => {
  await ownDatabase(async (own) => {
    await settle(own, 40);
    await leaveAsTheReleaseThatWritesParts(own.admin);
    await moveToPart(own.admin, 1, -10n);
    await moveToPart(own.admin, 15, 25n);
    await setPlatformLimit(own, 'scripted', 'day', 1000n);
    await setPlatformLimit(own, 'scripted', 'lifetime', 40n);

    assert.deepEqual(await listParts(own.admin), ['0:25', '1:-10', '15:25']);
    assert.deepEqual(await listSpent(own), [40n, 40n]);
    await assertReconciled(own.admin);

    const { accountId } = await fundedAccount(own);
    const refused = await open(
      own.db,
      opening(accountId, [alloc(ROUTE_A, 100n)]),
    );
    assert.equal(refused.code, 'platform_limit_exceeded');
    await setPlatformLimit(own, 'scripted', 'lifetime', 41n);
    const opened = await open(
      own.db,
      opening(accountId, [alloc(ROUTE_A, 100n)]),
    );
    assert.equal(opened.kind, 'opened');
  });
});

test('USG-38 a part that holds money without a record fails the comparison with the records', async () => {
  await ownDatabase(async (own) => {
    await settle(own, 40);
    await leaveAsTheReleaseThatWritesParts(own.admin);
    await moveToPart(own.admin, 1, 15n);
    await assertReconciled(own.admin);

    await own.admin.query(`
      UPDATE usage_meter
      SET
        settled_microusd = settled_microusd + 1
      WHERE
        part = 1
    `);

    await assert.rejects(assertReconciled(own.admin), /not reconciled/);
  });
});

test('USG-328 a settlement and a downward correction write part 0 alone, which may then be below zero', async () => {
  await ownDatabase(async (own) => {
    const estimated = await settle(own, 40, 'estimated');
    await leaveAsTheReleaseThatWritesParts(own.admin);
    await moveToPart(own.admin, 1, 40n);

    await settle(own, 20);
    assert.deepEqual(await listParts(own.admin), ['0:20', '1:40']);

    const corrected = await run(own.db, (tx, fin) =>
      correctAttempt(tx, fin, {
        attemptId: estimated,
        costUsd: '0.000005',
      }),
    );
    assert.equal(corrected.kind, 'corrected');
    assert.deepEqual(await listParts(own.admin), ['0:-15', '1:40']);
    assert.equal((await meterOf(own.admin, null, {}))?.settled, '25');
    await assertReconciled(own.admin);
  });
});

/** As the next release leaves a scope that no account of part 0 has spent on. */
async function dropPartZero(admin: Client): Promise<void> {
  await admin.query(`
    DELETE FROM usage_meter_day AS meter_day USING usage_meter AS meter
    WHERE
      meter.id = meter_day.meter_id
      AND meter.account_id IS NULL
      AND meter.part = 0
  `);
  await admin.query(`
    DELETE FROM usage_meter
    WHERE
      account_id IS NULL
      AND part = 0
  `);
}

test('USG-327 USG-328 a platform total that is only in another part gets part 0 when this release settles, and is corrected downwards there', async () => {
  await ownDatabase(async (own) => {
    await settle(own, 40);
    await leaveAsTheReleaseThatWritesParts(own.admin);
    await moveToPart(own.admin, 1, 40n);
    await dropPartZero(own.admin);
    await setPlatformLimit(own, 'scripted', 'day', 1000n);
    assert.deepEqual(await listParts(own.admin), ['1:40']);

    const estimated = await settle(own, 20, 'estimated');
    assert.deepEqual(await listParts(own.admin), ['0:20', '1:40']);
    assert.deepEqual(await listSpent(own), [60n, 60n]);

    const corrected = await run(own.db, (tx, fin) =>
      correctAttempt(tx, fin, { attemptId: estimated, costUsd: '0.000005' }),
    );
    assert.equal(corrected.kind, 'corrected');
    assert.deepEqual(await listParts(own.admin), ['0:5', '1:40']);
    assert.deepEqual(await listSpent(own), [45n, 45n]);
    await assertReconciled(own.admin);
  });
});

test.each([
  { of: 'an account', part: 1, account: true },
  { of: 'the platform, above the sixteenth', part: 16, account: false },
  { of: 'the platform, below the first', part: -1, account: false },
])('USG-328 the database refuses a part of $of', async ({ part, account }) => {
  await ownDatabase(async (own) => {
    const { accountId } = await fundedAccount(own);
    await assert.rejects(
      own.admin.query(
        `
          INSERT INTO
            usage_meter (id, mode, account_id, part, settled_microusd)
          VALUES
            (gen_random_uuid(), 'scripted', $1, $2, 0)
        `,
        [account ? accountId : null, part],
      ),
      /usage_meter_part_check/,
    );
  });
});

/** The release before names no part and no key. */
async function insertAsTheReleaseBefore(admin: Client): Promise<void> {
  await admin.query(`
    INSERT INTO
      usage_meter (
        id,
        mode,
        account_id,
        source,
        provider,
        item,
        settled_microusd
      )
    VALUES
      (gen_random_uuid(), 'scripted', NULL, NULL, NULL, NULL, 0)
    ON CONFLICT DO NOTHING
  `);
}

/** The release before adds to every row of the platform's total over everything. */
async function addAsTheReleaseBefore(
  admin: Client,
  microusd: bigint,
): Promise<void> {
  await admin.query(
    `
      UPDATE usage_meter
      SET
        settled_microusd = settled_microusd + $1::bigint
      WHERE
        account_id IS NULL
        AND scope_key = chr(31) || chr(31)
    `,
    [microusd],
  );
}

/**
 * This release's statements name the part, so what is under way while the schema changes is written
 * here as the release before writes it: the schema is there before this release runs.
 */
test('USG-329 the schema changes while the release before adds to a total: what it holds becomes part 0, and that release goes on adding to it', async () => {
  await ownDatabase(
    async (own) => {
      await insertAsTheReleaseBefore(own.admin);
      await own.admin.query('BEGIN');
      await addAsTheReleaseBefore(own.admin, 40n);
      const migration = own.migrate();
      await own.waitUntilBlocked(1);
      await own.admin.query('COMMIT');
      await migration;

      assert.deepEqual(await listParts(own.admin), ['0:40']);
      await insertAsTheReleaseBefore(own.admin);
      await addAsTheReleaseBefore(own.admin, 10n);
      assert.deepEqual(await listParts(own.admin), ['0:50']);
    },
    { upTo: SCHEMA_BEFORE },
  );
});
