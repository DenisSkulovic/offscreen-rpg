import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { readAccountUsage } from '../../src/account-administration.js';
import {
  closeOperation,
  readOperation,
  settleAttempt,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  reserved,
  run,
} from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const effect = () => `gen-${randomUUID()}`;

test('USG-35 readOperation finds one operation by id or task key, with its attempts and totals', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 300n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        kind: 'charged',
        costUsd: '0.0001',
        effectId: effect(),
        measurements: { output_tokens: 10 },
      },
    }),
  );
  const byId = must(await readOperation(t.db, { operationId }));
  assert.deepEqual(await readOperation(t.db, { taskKey: byId.taskKey }), byId);
  assert.equal(byId.attempts.length, 1);
  assert.equal(must(byId.attempts[0]).settledBy, 'runtime');
  assert.equal(byId.settledUsd, '0.0001');
  assert.deepEqual(
    [
      byId.settledMicrousd,
      byId.reservedMicrousd,
      byId.unreservedMicrousd,
      byId.heldMicrousd,
    ],
    [100n, 0n, 900n, 900n],
  );
  assert.equal(
    await readOperation(t.db, { operationId: randomUUID() }),
    undefined,
  );
});

test('USG-36 readAccountUsage reports each limit of the account and the platform; the meters hold the settled cost by source', async () => {
  assert.deepEqual(
    await readAccountUsage(t.db, { userId: 'nobody', mode: 'scripted' }),
    {
      status: 'account_missing',
    },
  );
  const { userId, accountId } = await fundedAccount(t, { account: 2_000n });
  const operationId = await openBound(t.db, accountId, {
    allocations: [
      {
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 600n,
      },
      {
        source: 'image',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 400n,
      },
    ],
  });
  const text = await authorized(t.db, operationId, 300n, 'llm');
  const image = await authorized(t.db, operationId, 300n, 'image');
  await authorized(t.db, operationId, 100n, 'llm');
  for (const [attemptId, cost] of [
    [text, '0.0001'],
    [image, '0.00025'],
  ] as const) {
    await run(t.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: { kind: 'charged', costUsd: cost, effectId: effect() },
      }),
    );
  }
  const usage = await readAccountUsage(t.db, { userId, mode: 'scripted' });
  assert.equal(usage.status, 'account');
  assert.equal(usage.accountId, accountId);
  assert.deepEqual(usage.freeze, { account: null, platform: null });
  const { rows: bySource } = await t.admin.query<{
    source: string;
    settled: string;
  }>(
    'select source, settled_microusd::text as settled from usage_meter where account_id = $1 and source is not null and provider is null',
    [accountId],
  );
  assert.deepEqual(
    Object.fromEntries(bySource.map((r) => [r.source, r.settled])),
    { llm: '100', image: '250' },
  );
  const account = must(usage.limits[0]);
  assert.deepEqual(
    [
      account.accountId,
      account.window,
      account.limitMicrousd,
      account.version,
      account.settledMicrousd,
      account.heldMicrousd,
      account.countedMicrousd,
      account.remainingMicrousd,
    ],
    [accountId, 'lifetime', 2_000n, 1, 350n, 650n, 1_000n, 1_000n],
  );
  assert.deepEqual(
    usage.limits
      .slice(1)
      .map((l) => [l.accountId, l.window])
      .sort(),
    [
      [null, 'day'],
      [null, 'lifetime'],
    ],
  );
  assert.equal(
    (await readAccountUsage(t.db, { userId, mode: 'live' })).status,
    'account',
  );
});

test('USG-37 the schema keeps one account per user and one attempt per key in an operation', async () => {
  const { userId, accountId } = await fundedAccount(t);
  await assert.rejects(
    t.admin.query('insert into usage_account (id, user_id) values ($1, $2)', [
      randomUUID(),
      userId,
    ]),
    /usage_account_user_unique/,
  );
  const operationId = await openBound(t.db, accountId);
  await reserved(t.db, operationId, 10n, 'call-1');
  await assert.rejects(
    t.admin.query(
      `insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state)
       values ($1, $2, 'call-1', 'llm', 'p', 'i', 1, 'reserved')`,
      [randomUUID(), operationId],
    ),
    /usage_attempt_key_unique/,
  );
});

/** Totals recomputed from the operations, as the migration and USG-38 define them. */
const RECOMPUTED = `
  select o.mode, v.account_id, v.day, sum(v.settled)::text as settled, sum(v.held)::text as held
  from (
    select mode, account_id, opened_day, settled_microusd,
      case when outcome = 'failed' then 0 else settled_microusd end as account_settled,
      case when closed_at is null
        then greatest(cap_microusd - settled_microusd - reserved_microusd, 0) + reserved_microusd
        else reserved_microusd end as op_held
    from usage_operation
  ) o,
  lateral (values
    (null::uuid, null::date, o.settled_microusd, o.op_held),
    (null::uuid, o.opened_day, o.settled_microusd, 0::bigint),
    (o.account_id, null::date, o.account_settled, o.op_held),
    (o.account_id, o.opened_day, o.account_settled, 0::bigint)
  ) as v(account_id, day, settled, held)
  group by o.mode, v.account_id, v.day
  having sum(v.settled) <> 0 or sum(v.held) <> 0
  order by 1, 2 nulls first, 3 nulls first`;
const STORED = `
  select mode, account_id, day, settled_microusd::text as settled, held_microusd::text as held
  from usage_total where settled_microusd <> 0 or held_microusd <> 0
  order by 1, 2 nulls first, 3 nulls first`;

test('USG-38 the meters and meter days always equal the totals computed from operations, allocations and attempts', async () => {
  const { accountId } = await fundedAccount(t);
  const delivered = await openBound(t.db, accountId, {
    cap: 1_000n,
    maxAttempts: 4,
  });
  const a = await authorized(t.db, delivered, 200n);
  const b = await authorized(t.db, delivered, 200n);
  await reserved(t.db, delivered, 100n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: a,
      outcome: { kind: 'charged', costUsd: '0.00031', effectId: effect() },
    }),
  );
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, { attemptId: b, outcome: { kind: 'unknown' } }),
  );
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: delivered,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  const failed = await openBound(t.db, accountId, { cap: 500n });
  const c = await authorized(t.db, failed, 200n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: c,
      outcome: { kind: 'charged', costUsd: '0.0001', effectId: effect() },
    }),
  );
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: failed,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: b,
      outcome: { kind: 'charged', costUsd: '0.0005', effectId: effect() },
    }),
  );
  await openBound(t.db, accountId, { cap: 50n });
  await assertReconciled(t.admin);
});

test('USG-39 the runtime role cannot delete Usage records or rewrite its change records', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 10n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { kind: 'not_charged', effectId: effect() },
    }),
  );
  await t.admin.query('set role game_runtime');
  try {
    for (const table of [
      'usage_account',
      'usage_limit',
      'usage_limit_change',
      'usage_meter',
      'usage_meter_day',
      'usage_allocation',
      'usage_limit_window',
      'usage_operation_window',
      'usage_operation',
      'usage_attempt',
      'usage_settlement',
      'usage_flag',
    ]) {
      await assert.rejects(
        t.admin.query(`delete from ${table}`),
        /permission denied/,
        table,
      );
    }
    await assert.rejects(
      t.admin.query("update usage_settlement set reason = 'x'"),
      /permission denied/,
    );
    await assert.rejects(
      t.admin.query("update usage_limit_change set reason = 'x'"),
      /permission denied/,
    );
  } finally {
    await t.admin.query('reset role');
  }
});

test('USG-40 a settlement record holds only the effect identity, cost, measurements, price list and who reported it when', async () => {
  const { rows } = await t.admin.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'usage_settlement' order by column_name",
  );
  assert.deepEqual(
    rows.map((r) => r.column_name),
    [
      'attempt_id',
      'cost_usd',
      'effect_id',
      'id',
      'kind',
      'measurements',
      'price_list',
      'reason',
      'recorded_at',
      'reporter',
    ],
  );
});

test('USG-39 migration 0019 archives every old record and carries accounts, limits and money forward', async () => {
  const old = await createTestDatabase('0018_usage_policy_lane');
  try {
    const db = old.admin;
    // The old tables' CHECKs describe digests and evidence this test does not need.
    await db.query(`
      do $$ declare c record; begin
        for c in select conrelid::regclass as t, conname from pg_constraint
                 where contype = 'c' and conrelid::regclass::text like 'usage\\_%' loop
          execute format('alter table %s drop constraint %I', c.t, c.conname);
        end loop;
      end $$`);
    const ids = {
      scripted: randomUUID(),
      live: randomUUID(),
      account: randomUUID(),
      open: randomUUID(),
      closed: randomUUID(),
      settled: randomUUID(),
      uncertain: randomUUID(),
      reserved: randomUUID(),
      done: randomUUID(),
      observation: randomUUID(),
    };
    await db.query(
      `insert into usage_lane (id, issuer, billing_namespace, transport, mode, revision, last_resume_revision, route_approvals, changed_at)
       values ($1, 'synthetic', 'local', 'scripted', 'synthetic_only', 1, 0, '[]', now()),
              ($2, 'openrouter', 'acct', 'live', 'live_enabled', 1, 0, '[]', now())`,
      [ids.scripted, ids.live],
    );
    await db.query(
      `insert into usage_account (id, account_key, owner_user_id, enabled, revision, created_at)
       values ($1, 'key', 'user-1', true, 1, now())`,
      [ids.account],
    );
    const rules = (scope: 'platform' | 'account') =>
      JSON.stringify(
        scope === 'platform'
          ? [
              {
                key: 'lifetime',
                limitMicrousd: '1000000',
                window: { kind: 'lifetime' },
              },
              {
                key: 'day',
                limitMicrousd: '500000',
                window: { kind: 'local_day', zone: 'Europe/Vilnius' },
              },
              {
                key: 'route',
                limitMicrousd: '1',
                window: { kind: 'lifetime' },
                selector: { routeId: 'r' },
              },
            ]
          : [
              {
                key: 'sponsored-lifetime',
                limitMicrousd: '20000',
                window: { kind: 'lifetime' },
              },
            ],
      );
    await db.query(
      `insert into usage_policy_revision (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       values ($1, 'platform', 'platform', 1, '[]', 'd', 'a', 'e', now()),
              ($1, 'platform', 'platform', 2, $3, 'd', 'a', 'e', now()),
              ($1, 'account', $2, 1, $4, 'd', 'a', 'e', now()),
              ($1, 'story', 'story-1', 1, $4, 'd', 'a', 'e', now())`,
      [ids.live, ids.account, rules('platform'), rules('account')],
    );
    const operation = (id: string, closed: boolean) =>
      db.query(
        `insert into usage_operation (id, task_namespace, task_id, account_id, lane_id, actor_id, beneficiary_user_id, purpose, story_id,
           capability, route_id, route_version, provider_id, model_id, price_digest, admission_digest, scope_revisions, execution_binding,
           cap_microusd, max_physical_dispatches, expires_at, created_at, closed_to_new_at, close_reason, close_digest,
           run_namespace, run_workflow_id, run_id)
         values ($1::uuid, 'story-play', $1::text, $2, $3, 'user-1', 'user-1', 'opening', 'story-1', 'play', 'route', '1', 'openrouter', 'model-a',
           'p', 'a', '[]', '{}', 1000, 3, now() + interval '1 day', now(), $4, $5, $6, 'default', 'wf', 'run')`,
        [
          id,
          ids.account,
          ids.live,
          closed ? new Date().toISOString() : null,
          closed ? 'done' : null,
          closed ? 'c' : null,
        ],
      );
    await operation(ids.open, false);
    await operation(ids.closed, true);
    const attempt = (
      id: string,
      op: string,
      state: string,
      actual: string | null,
      effectId: string | null,
      ordinal: number,
    ) =>
      db.query(
        `insert into usage_attempt (id, operation_id, lane_id, logical_attempt_id, physical_dispatch_key, execution_binding,
           wire_digest, quote_digest, quote_evidence, reserved_microusd, ordinal, created_at, quote_expires_at, state,
           provider_effect_id, actual_usd)
         values ($1::uuid, $2, $3, '1', $1::text, '{}', 'w', 'q', '{}', 300, $4, now(), now(), $5, $6, $7)`,
        [id, op, ids.live, ordinal, state, effectId, actual],
      );
    await attempt(ids.settled, ids.open, 'settled', '0.0001234', 'gen-1', 1);
    await attempt(ids.uncertain, ids.open, 'uncertain', null, null, 2);
    await attempt(ids.reserved, ids.open, 'reserved', null, null, 3);
    await attempt(ids.done, ids.closed, 'settled', '0.0005', 'gen-2', 1);
    await db.query(
      `insert into usage_observation (id, attempt_id, kind, evidence, digest, actor_id, source, observed_at, requires_hold)
       values ($1, $2, 'final_charge', $3, 'd', 'a', 'runtime', now(), false)`,
      [
        ids.observation,
        ids.settled,
        JSON.stringify({
          measurements: [
            { state: 'known', name: 'input_tokens', value: '1200' },
            { state: 'unavailable', name: 'output_tokens' },
          ],
        }),
      ],
    );
    await db.query(
      'update usage_attempt set final_observation_id = $1 where id = $2',
      [ids.observation, ids.settled],
    );

    await old.migrate('0024_entitlements_retire_daily_steps');

    const archived = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'usage_archive' order by 1",
    );
    assert.deepEqual(
      archived.rows.map((r) => r.table_name),
      [
        'usage_account',
        'usage_admin_action',
        'usage_attempt',
        'usage_lane',
        'usage_observation',
        'usage_operation',
        'usage_policy_revision',
      ],
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          'select count(*)::int as n from usage_archive.usage_attempt',
        )
      ).rows[0]?.n,
      4,
    );

    const limits = await db.query(
      `select mode, account_id, "window", amount_microusd::text as amount, version from usage_limit order by account_id nulls first, "window"`,
    );
    assert.deepEqual(
      limits.rows,
      [
        {
          mode: 'live',
          account_id: null,
          window: 'day',
          amount: '500000',
          version: 1,
        },
        {
          mode: 'live',
          account_id: null,
          window: 'lifetime',
          amount: '1',
          version: 1,
        },
        {
          mode: 'live',
          account_id: ids.account,
          window: 'lifetime',
          amount: '20000',
          version: 1,
        },
      ].map((row) =>
        row.window === 'lifetime' && row.account_id === null
          ? { ...row, amount: '1000000' }
          : row,
      ),
    );

    const operationOf = async (operationId: string) =>
      must(
        (
          await db.query<{
            mode: string;
            task_key: string;
            execution: string | null;
            outcome: string | null;
            settled: string;
            reserved: string;
          }>(
            `select mode, task_key, execution, outcome, settled_microusd::text as settled, reserved_microusd::text as reserved
             from usage_operation where id = $1`,
            [operationId],
          )
        ).rows[0],
      );
    const open = await operationOf(ids.open);
    assert.equal(open.mode, 'live');
    assert.equal(open.task_key, `story-play/${ids.open}`);
    assert.equal(open.execution, JSON.stringify(['default', 'wf', 'run']));
    const attempts = await db.query<{
      id: string;
      state: string;
      cost: string | null;
      measurements: unknown;
      flags: string[];
    }>(
      `select id, state, cost_microusd::text as cost, measurements,
              (select coalesce(array_agg(kind), '{}') from usage_flag f where f.attempt_id = a.id) as flags
       from usage_attempt a where operation_id = $1 order by created_at, id`,
      [ids.open],
    );
    type Row = [string, string, string | null, unknown, string[]];
    const byId = (x: Row, y: Row) => x[0].localeCompare(y[0]);
    const expected: Row[] = [
      [ids.reserved, 'reserved', null, null, []],
      [ids.settled, 'settled', '124', { input_tokens: 1200 }, []],
      [ids.uncertain, 'authorized', null, null, ['unknown_outcome']],
    ];
    assert.deepEqual(
      attempts.rows
        .map((a): Row => [a.id, a.state, a.cost, a.measurements, a.flags])
        .sort(byId),
      expected.sort(byId),
    );
    assert.deepEqual([open.settled, open.reserved], ['124', '600']);
    const closed = await operationOf(ids.closed);
    assert.deepEqual(
      [closed.outcome, closed.settled, closed.reserved],
      ['delivered', '500', '0'],
    );
    assert.deepEqual(
      (await db.query(STORED)).rows,
      (await db.query(RECOMPUTED)).rows,
    );
  } finally {
    await old.close();
  }
});
