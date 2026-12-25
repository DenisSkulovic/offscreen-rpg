// Migration 0019 on the rows of the schema before it (USG-39). The cases only read what it left.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { seedOldLedger } from '../fixtures/pre-ledger.js';
import type { OldLedger } from '../fixtures/pre-ledger.js';
import { rows } from '../fixtures/provisional.js';

let t: TestDatabase;
let old: OldLedger;
beforeAll(async () => {
  t = await createTestDatabase({ upTo: '0018_usage_policy_lane' });
  old = await seedOldLedger(t.admin);
  await t.migrate('0019_usage_ledger');
});
afterAll(async () => {
  await t.close();
});

test('USG-39 migration 0019 keeps every old record in the archive', async () => {
  const kept = await rows(
    t.admin,
    `
      SELECT
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_account
        ) AS accounts,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_lane
        ) AS lanes,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_policy_revision
        ) AS policies,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_operation
        ) AS operations,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_attempt
        ) AS attempts,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_observation
        ) AS observations,
        (
          SELECT
            count(*)::int
          FROM
            usage_archive.usage_admin_action
        ) AS actions
    `,
  );
  assert.deepEqual(kept, [
    {
      accounts: 1,
      lanes: 1,
      policies: 4,
      operations: 2,
      attempts: 4,
      observations: 2,
      actions: 0,
    },
  ]);
});

test('USG-39 migration 0019 carries the latest limits of the platform and the account, and none of a single route', async () => {
  const limits = await rows(
    t.admin,
    `
      SELECT
        mode,
        account_id,
        "window",
        amount_microusd::text AS amount,
        version
      FROM
        usage_limit
      ORDER BY
        account_id NULLS FIRST,
        "window"
    `,
  );
  const live = { mode: 'live', version: 1 };
  const platform = { ...live, account_id: null };
  assert.deepEqual(limits, [
    { ...platform, window: 'day', amount: '500000' },
    { ...platform, window: 'lifetime', amount: '1000000' },
    {
      ...live,
      account_id: old.accountId,
      window: 'lifetime',
      amount: '20000',
    },
  ]);
});

test('USG-39 migration 0019 carries every operation with what it spent and still reserves', async () => {
  const operations = await rows(
    t.admin,
    `
      SELECT
        id,
        account_id,
        mode,
        task_key,
        execution,
        opened_day::text AS day,
        outcome,
        settled_microusd::int AS settled,
        reserved_microusd::int AS reserved
      FROM
        usage_operation
      ORDER BY
        settled
    `,
  );
  const common = {
    account_id: old.accountId,
    mode: 'live',
    day: '2026-06-15',
    execution: '["default","wf","run"]',
  };
  assert.deepEqual(operations, [
    {
      ...common,
      id: old.openId,
      task_key: `story-play/${old.openId}`,
      outcome: null,
      settled: 124,
      reserved: 600,
    },
    {
      ...common,
      id: old.closedId,
      task_key: `story-play/${old.closedId}`,
      outcome: 'delivered',
      settled: 500,
      reserved: 0,
    },
  ]);
});

test('USG-39 migration 0019 carries every call with its cost, and one of unknown outcome stays authorized', async () => {
  const attempts = await rows<{ id: string }>(
    t.admin,
    `
      SELECT
        id,
        state,
        effect_id,
        cost_usd::text AS usd,
        cost_microusd::int AS cost,
        measurements
      FROM
        usage_attempt
      WHERE
        operation_id = $1
    `,
    [old.openId],
  );
  const unsettled = {
    effect_id: null,
    usd: null,
    cost: null,
    measurements: null,
  };
  const find = (id: string) => attempts.find((a) => a.id === id);
  assert.equal(attempts.length, 3);
  assert.deepEqual(find(old.settledId), {
    id: old.settledId,
    state: 'settled',
    effect_id: `gen-${old.settledId}`,
    usd: '0.0001234',
    cost: 124,
    measurements: { input_tokens: 1200 },
  });
  assert.deepEqual(find(old.uncertainId), {
    id: old.uncertainId,
    state: 'authorized',
    ...unsettled,
  });
  assert.deepEqual(find(old.reservedId), {
    id: old.reservedId,
    state: 'reserved',
    ...unsettled,
  });
});

test('USG-39 migration 0019 totals the settled and held money of the platform and the account', async () => {
  const totals = await rows(
    t.admin,
    `
      SELECT
        account_id,
        day::text,
        settled_microusd::int AS settled,
        held_microusd::int AS held
      FROM
        usage_total
      ORDER BY
        account_id NULLS FIRST,
        day NULLS FIRST
    `,
  );
  // 124 and 500 are settled; the open operation holds the 876 left of its cap of 1,000.
  const lifetime = { day: null, settled: 624, held: 876 };
  const day = { day: '2026-06-15', settled: 624, held: 0 };
  assert.deepEqual(totals, [
    { account_id: null, ...lifetime },
    { account_id: null, ...day },
    { account_id: old.accountId, ...lifetime },
    { account_id: old.accountId, ...day },
  ]);
});
