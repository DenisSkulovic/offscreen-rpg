// The metering migration (0028) on a seeded pre-metering database (USG-66, USG-38, USG-39): a clean
// database carries costs, settlements and limit history, maps provider and host, and gets meters equal
// to the old running totals. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import {
  seedAccount,
  seedLimits,
  seedOldTotals,
  seedOperation,
} from '../fixtures/pre-metering.js';
import type { OldAttempt } from '../fixtures/pre-metering.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { rows } from '../fixtures/provisional.js';
import { show } from '../fixtures/usage.js';

const BEFORE = '0027_text_store_cutover';

function settled(provider: string, cost: bigint, effectId: string): OldAttempt {
  return { provider, state: 'settled', amount: 300n, cost, effectId };
}

/** Every record the migration must keep as it was, in the columns it had. */
async function keptRecords(db: Client) {
  return {
    costs: await rows(
      db,
      `
        SELECT
          id,
          effect_id,
          cost_usd::text,
          cost_microusd::text,
          state,
          measurements
        FROM
          usage_attempt
        ORDER BY
          id
      `,
    ),
    settlements: await rows(
      db,
      `
        SELECT
          id,
          attempt_id,
          effect_id,
          cost_usd::text,
          reporter
        FROM
          usage_settlement
        ORDER BY
          id
      `,
    ),
    limits: await rows(
      db,
      `
        SELECT
          id,
          mode,
          account_id,
          "window",
          amount_microusd::text,
          version
        FROM
          usage_limit
        ORDER BY
          id
      `,
    ),
    changes: await rows(
      db,
      `
        SELECT
          change_id,
          limit_id,
          version,
          previous_microusd::text,
          amount_microusd::text,
          operator_id,
          reason
        FROM
          usage_limit_change
        ORDER BY
          change_id
      `,
    ),
  };
}

test('USG-38 USG-39 USG-66 USG-243 a clean database keeps costs, settlements and limit history, maps provider and host, and gets meters equal to the old totals', async () => {
  const old = await createTestDatabase({ upTo: BEFORE });
  try {
    const db = old.admin;
    const accountId = await seedAccount(db);
    await seedLimits(db, accountId);
    const live = await seedOperation(db, {
      accountId,
      mode: 'live',
      cap: 1000n,
      closed: true,
      outcome: 'delivered',
      openedDay: '2026-06-14',
      attempts: [
        { ...settled('openai', 124n, 'gen-a'), keptCost: 90n },
        { provider: 'openai', state: 'released', amount: 200n },
        {
          provider: 'openai',
          state: 'authorized',
          amount: 300n,
          flag: 'unknown_outcome',
        },
      ],
    });
    const scripted = await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 500n,
      closed: true,
      outcome: 'failed',
      openedDay: '2026-06-15',
      attempts: [
        { ...settled('e2e-provider', 900n, 'gen-b'), flag: 'overrun' },
      ],
    });
    const empty = await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 100n,
      closed: true,
      outcome: 'failed',
      openedDay: '2026-06-15',
    });
    await seedOldTotals(db);
    const before = await keptRecords(db);
    const totals = await rows(
      db,
      `
        SELECT
          mode,
          account_id,
          day::text,
          settled_microusd::text AS settled,
          held_microusd::text AS held
        FROM
          usage_total
        WHERE
          settled_microusd <> 0
          OR held_microusd <> 0
        ORDER BY
          1,
          2 NULLS FIRST,
          3 NULLS FIRST
      `,
    );

    await old.migrate();

    assert.deepEqual(await keptRecords(db), before);
    // A settled attempt's charge is the record of its cost, the first entry of its ledger, also when
    // another cost was kept before it (USG-40).
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT
            attempt.id
          FROM
            usage_attempt AS attempt
            LEFT JOIN usage_settlement AS settlement ON settlement.attempt_id = attempt.id
            AND settlement.seq = 1
            AND settlement.cost_usd = attempt.cost_usd
          WHERE
            attempt.state = 'settled'
            AND (
              settlement.seq,
              settlement.delta_microusd,
              settlement.basis
            ) IS DISTINCT FROM (1, attempt.cost_microusd, 'reported')
        `,
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT DISTINCT
            kind
          FROM
            usage_limit_change
        `,
      ),
      [{ kind: 'set' }],
    );
    const limit = (
      await rows(
        db,
        `
          SELECT
            source,
            provider,
            item,
            duration_minutes,
            retired_at
          FROM
            usage_limit
        `,
      )
    )[0];
    assert.deepEqual(limit, {
      source: null,
      provider: null,
      item: null,
      duration_minutes: null,
      retired_at: null,
    });

    // Provider is the billing supplier and the former value moved to host.
    const attempts = await rows<{
      operation_id: string;
      provider: string;
      host: string;
    }>(
      db,
      `
        SELECT
          operation_id,
          provider,
          host
        FROM
          usage_attempt
      `,
    );
    assert.deepEqual(
      [
        ...new Set(
          attempts
            .filter((a) => a.operation_id === live.operationId)
            .map((a) => `${a.provider}/${a.host}`),
        ),
      ],
      ['openrouter/openai'],
    );
    assert.deepEqual(
      attempts
        .filter((a) => a.operation_id === scripted.operationId)
        .map((a) => `${a.provider}/${a.host}`),
      ['scripted/e2e-provider'],
    );

    // One allocation per operation with attempts; none for the operation without.
    const allocations = await rows<{
      operation_id: string;
      cap: string;
      settled: string;
      reserved: string;
    }>(
      db,
      `
        SELECT
          operation_id,
          cap_microusd::text AS cap,
          settled_microusd::text AS settled,
          reserved_microusd::text AS reserved
        FROM
          usage_allocation
        ORDER BY
          cap_microusd DESC
      `,
    );
    assert.deepEqual(
      allocations,
      [
        {
          operation_id: live.operationId,
          cap: '1000',
          settled: '124',
          reserved: '300',
        },
        {
          operation_id: scripted.operationId,
          cap: '500',
          settled: '900',
          reserved: '0',
        },
      ],
      show(allocations),
    );
    assert.equal(
      (
        await rows(
          db,
          `
            SELECT
              1
            FROM
              usage_allocation
            WHERE
              operation_id = $1
          `,
          [empty.operationId],
        )
      ).length,
      0,
    );

    // The all-scope meters and days equal the old totals; every scope reconciles.
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT
            meter.mode,
            meter.account_id,
            NULL::text AS day,
            meter.settled_microusd::text AS settled,
            meter.held_microusd::text AS held
          FROM
            usage_meter AS meter
          WHERE
            meter.source IS NULL
            AND meter.provider IS NULL
            AND meter.item IS NULL
            AND (
              meter.settled_microusd <> 0
              OR meter.held_microusd <> 0
            )
          UNION ALL
          SELECT
            meter.mode,
            meter.account_id,
            meter_day.day::text,
            meter_day.settled_microusd::text,
            '0'
          FROM
            usage_meter_day AS meter_day
            INNER JOIN usage_meter AS meter ON meter.id = meter_day.meter_id
          WHERE
            meter.source IS NULL
            AND meter.provider IS NULL
            AND meter.item IS NULL
            AND meter_day.settled_microusd <> 0
          ORDER BY
            1,
            2 NULLS FIRST,
            3 NULLS FIRST
        `,
      ),
      totals,
    );
    await assertReconciled(db, { migratedHistory: true });

    // The old projection and the operation's money columns are gone.
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT
            to_regclass('usage_total') IS NULL AS gone
        `,
      ),
      [{ gone: true }],
    );
    // So are the flags; every record a flag came from is kept above (0044).
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT
            to_regclass('usage_flag') IS NULL AS gone
        `,
      ),
      [{ gone: true }],
    );
    assert.deepEqual(
      await rows(
        db,
        `
          SELECT
            column_name
          FROM
            information_schema.columns
          WHERE
            table_name = 'usage_operation'
            AND column_name IN ('settled_microusd', 'reserved_microusd')
        `,
      ),
      [],
    );
  } finally {
    await old.close();
  }
});
