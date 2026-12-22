// The metering migration (0028) on a seeded pre-metering database (USG-66, USG-38, USG-39):
// each precondition refuses and leaves the database as it was, and a clean database carries
// costs, flags, settlements and limit history, maps provider and host, and gets meters equal to
// the old running totals. Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDatabase } from '../fixtures/database.js';
import {
  seedAccount,
  seedLimits,
  seedOldTotals,
  seedOperation,
  type OldAttempt,
} from '../fixtures/pre-metering.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { rows } from '../fixtures/provisional.js';
import { show } from '../fixtures/usage.js';

const BEFORE = '0027_text_store_cutover';

/** The PostgreSQL message of a failed migration: the deepest error in its cause chain. */
function databaseMessage(error: unknown): string {
  let message = String(error);
  for (let layer = error, depth = 0; depth < 6; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      break;
    }
    if (Reflect.get(layer, 'severity') !== undefined) {
      message = String(Reflect.get(layer, 'message'));
    }
    layer = Reflect.get(layer, 'cause');
  }
  return message;
}

const settled = (
  provider: string,
  cost: bigint,
  effectId: string,
): OldAttempt => ({
  provider,
  state: 'settled',
  amount: 300n,
  cost,
  effectId,
});

async function refuses(
  seed: (
    db: Awaited<ReturnType<typeof createTestDatabase>>['admin'],
  ) => Promise<void>,
  expected: RegExp,
): Promise<void> {
  const old = await createTestDatabase(BEFORE);
  try {
    await seed(old.admin);
    await assert.rejects(old.migrate(), (error: unknown) => {
      assert.match(databaseMessage(error), expected);
      return true;
    });
    // One transaction: nothing of the migration remains.
    const [found] = await rows<{ metered: boolean; total: boolean }>(
      old.admin,
      `select to_regclass('usage_meter') is not null as metered, to_regclass('usage_total') is not null as total`,
    );
    assert.deepEqual(found, { metered: false, total: true });
  } finally {
    await old.close();
  }
}

test('USG-66 the migration refuses while an operation is open', async () => {
  await refuses(async (db) => {
    const accountId = await seedAccount(db);
    await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 100n,
      closed: false,
    });
  }, /operation\(s\) are still open/);
});

test('USG-66 the migration refuses an operation with attempts on more than one route', async () => {
  await refuses(async (db) => {
    const accountId = await seedAccount(db);
    await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 1_000n,
      closed: true,
      attempts: [
        { provider: 'e2e-provider', state: 'released', amount: 100n },
        {
          provider: 'e2e-provider',
          item: 'model-b',
          state: 'released',
          amount: 100n,
        },
      ],
    });
  }, /more than one route/);
});

test('USG-66 the migration refuses a provider outside the frozen mapping and lists the attempts', async () => {
  const ids: string[] = [];
  await refuses(async (db) => {
    const accountId = await seedAccount(db);
    const fine = await seedOperation(db, {
      accountId,
      mode: 'live',
      cap: 1_000n,
      closed: true,
      attempts: [settled('openai', 100n, 'gen-1')],
    });
    const odd = await seedOperation(db, {
      accountId,
      mode: 'live',
      cap: 1_000n,
      closed: true,
      attempts: [settled('deepinfra', 100n, 'gen-2')],
    });
    // A scripted attempt under the live provider name is also outside the mapping.
    const swapped = await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 1_000n,
      closed: true,
      attempts: [settled('openai', 100n, 'gen-3')],
    });
    assert.equal(fine.attemptIds.length, 1);
    ids.push(...odd.attemptIds, ...swapped.attemptIds);
  }, /outside the frozen mapping/);
  assert.equal(ids.length, 2);
});

test('USG-66 the migration lists the unmapped attempt ids in its error', async () => {
  const old = await createTestDatabase(BEFORE);
  try {
    const accountId = await seedAccount(old.admin);
    const odd = await seedOperation(old.admin, {
      accountId,
      mode: 'live',
      cap: 1_000n,
      closed: true,
      attempts: [settled('deepinfra', 100n, 'gen-9')],
    });
    await assert.rejects(old.migrate(), (error: unknown) => {
      assert.ok(databaseMessage(error).includes(odd.attemptIds.join(', ')));
      return true;
    });
  } finally {
    await old.close();
  }
});

test('USG-38 USG-39 USG-66 a clean database keeps costs, flags, settlements and limit history, maps provider and host, and gets meters equal to the old totals', async () => {
  const old = await createTestDatabase(BEFORE);
  try {
    const db = old.admin;
    const accountId = await seedAccount(db);
    await seedLimits(db, accountId);
    const live = await seedOperation(db, {
      accountId,
      mode: 'live',
      cap: 1_000n,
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
    const costs = () =>
      rows(
        db,
        `select id, effect_id, cost_usd::text, cost_microusd::text, state, measurements from usage_attempt order by id`,
      );
    const before = {
      costs: await costs(),
      flags: await rows(
        db,
        'select attempt_id, kind from usage_flag order by 1, 2',
      ),
      settlements: await rows(
        db,
        'select id, attempt_id, kind, effect_id, cost_usd::text, reporter from usage_settlement order by id',
      ),
      limits: await rows(
        db,
        'select id, mode, account_id, "window", amount_microusd::text, version from usage_limit order by id',
      ),
      changes: await rows(
        db,
        'select change_id, limit_id, version, previous_microusd::text, amount_microusd::text, operator_id, reason from usage_limit_change order by change_id',
      ),
      totals: await rows(
        db,
        `select mode, account_id, day::text, settled_microusd::text as settled, held_microusd::text as held
         from usage_total where settled_microusd <> 0 or held_microusd <> 0 order by 1, 2 nulls first, 3 nulls first`,
      ),
    };

    await old.migrate();

    const after = await costs();
    assert.deepEqual(after, before.costs);
    assert.deepEqual(
      await rows(db, 'select attempt_id, kind from usage_flag order by 1, 2'),
      before.flags,
    );
    assert.deepEqual(
      await rows(
        db,
        'select id, attempt_id, kind, effect_id, cost_usd::text, reporter from usage_settlement order by id',
      ),
      before.settlements,
    );
    // A settled attempt's charge is the record of its cost, the first entry of its ledger, also when
    // another cost was kept before it (USG-40).
    assert.deepEqual(
      await rows(
        db,
        `select a.id from usage_attempt a left join usage_settlement s on s.attempt_id = a.id and s.seq = 1 and s.cost_usd = a.cost_usd
         where a.state = 'settled' and (s.seq, s.delta_microusd, s.basis) is distinct from (1, a.cost_microusd, 'reported')`,
      ),
      [],
    );
    assert.deepEqual(
      await rows(
        db,
        'select id, mode, account_id, "window", amount_microusd::text, version from usage_limit order by id',
      ),
      before.limits,
    );
    const changes = await rows<{ kind: string }>(
      db,
      'select change_id, limit_id, version, previous_microusd::text, amount_microusd::text, operator_id, reason, kind from usage_limit_change order by change_id',
    );
    assert.ok(changes.every((c) => c.kind === 'set'));
    assert.deepEqual(
      changes.map(({ kind: _kind, ...rest }) => rest),
      before.changes,
    );
    const limit = (
      await rows(
        db,
        'select source, provider, item, duration_minutes, retired_at from usage_limit',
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
    }>(db, 'select operation_id, provider, host from usage_attempt');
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
      'select operation_id, cap_microusd::text as cap, settled_microusd::text as settled, reserved_microusd::text as reserved from usage_allocation order by cap_microusd desc',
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
          'select 1 from usage_allocation where operation_id = $1',
          [empty.operationId],
        )
      ).length,
      0,
    );

    // The all-scope meters and days equal the old totals; every scope reconciles.
    assert.deepEqual(
      await rows(
        db,
        `select m.mode, m.account_id, null::text as day, m.settled_microusd::text as settled, m.held_microusd::text as held
         from usage_meter m where m.source is null and m.provider is null and m.item is null and (m.settled_microusd <> 0 or m.held_microusd <> 0)
         union all
         select m.mode, m.account_id, d.day::text, d.settled_microusd::text, '0' from usage_meter_day d
         join usage_meter m on m.id = d.meter_id where m.source is null and m.provider is null and m.item is null and d.settled_microusd <> 0
         order by 1, 2 nulls first, 3 nulls first`,
      ),
      before.totals,
    );
    await assertReconciled(db, { migratedHistory: true });

    // The old projection and the operation's money columns are gone.
    assert.deepEqual(
      await rows(db, `select to_regclass('usage_total') is null as gone`),
      [{ gone: true }],
    );
    assert.deepEqual(
      await rows(
        db,
        `select column_name from information_schema.columns where table_name = 'usage_operation' and column_name in ('settled_microusd', 'reserved_microusd')`,
      ),
      [],
    );
  } finally {
    await old.close();
  }
});
