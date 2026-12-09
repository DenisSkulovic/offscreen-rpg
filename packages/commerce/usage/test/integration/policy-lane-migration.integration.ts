// Migration 0018 gives every policy revision the lane of its one publish receipt, and
// existing operations keep their custody when their lane has no policy of its own.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { policyDigest } from '../../src/admin.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import {
  closeOperation,
  openOperation,
  reserveAttempt,
} from '../../src/operations.js';
import { canonicalDigest, type MoneyRule } from '../../src/schemas.js';
import { observeAttempt } from '../../src/settlement.js';
import {
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  LIFETIME,
  observationFor,
  setupWorld,
  sha,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  MIGRATOR,
  migrationHistoryThrough,
  provision,
  urlFor,
  withClient,
  type FixtureAdmin,
} from '../fixtures/postgres.js';

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const LEGACY = '0017_vengeful_next_avengers';
const created = '2024-06-01T12:00:00.000Z';

interface Legacy {
  readonly scripted: string;
  readonly live: string;
  readonly account: string;
}

/** A database as it was before lanes owned policy: one policy per scope, receipts name the lane. */
async function legacyDatabase(t: { after(fn: () => unknown): void }) {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate(migrationHistoryThrough(p, LEGACY));
  const ids: Legacy = {
    scripted: randomUUID(),
    live: randomUUID(),
    account: randomUUID(),
  };
  const run = <T = Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ) =>
    withClient(
      p.urlOf(MIGRATOR),
      async (c) => (await c.query(text, values)).rows as T[],
    );
  for (const [id, transport] of [
    [ids.scripted, 'scripted'],
    [ids.live, 'live'],
  ] as const) {
    await run(
      `INSERT INTO usage_lane (id, issuer, billing_namespace, transport, mode, revision,
         last_resume_revision, route_approvals, changed_at)
       VALUES ($1::uuid, $2, $2, $3, 'disabled', 1, 0, '[]'::jsonb, $4::timestamptz)`,
      [id, `issuer-${transport}`, transport, created],
    );
  }
  /** One revision of one scope, and the receipt of the lane that published it. */
  const publish = async (
    lane: string | undefined,
    kind: 'platform' | 'account' | 'story',
    key: string,
    revision: bigint,
    rules: MoneyRule[],
  ) => {
    await run(
      `INSERT INTO usage_policy_revision
         (scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, 'operator-1', $6, $7::timestamptz)
       ON CONFLICT DO NOTHING`,
      [
        kind,
        key,
        revision.toString(),
        JSON.stringify(rules),
        policyDigest(kind, key, revision, rules),
        sha(`${kind}:${key}:${revision}`),
        created,
      ],
    );
    if (lane !== undefined) {
      await receipt(lane, kind, key, revision);
    }
  };
  const receipt = (lane: string, kind: string, key: string, revision: bigint) =>
    run(
      `INSERT INTO usage_admin_action
         (id, kind, operator_id, lane_id, scope_kind, scope_key, expected_revision,
          result_revision, command_digest, evidence_digest, resolution_evidence, reason, created_at)
       VALUES ($1::uuid, 'publish_policy', 'operator-1', $2::uuid, $3, $4, $5, $6,
               $7, $7, '{}'::jsonb, 'legacy', $8::timestamptz)`,
      [
        randomUUID(),
        lane,
        kind,
        key,
        (revision - 1n).toString(),
        revision.toString(),
        sha(randomUUID()),
        created,
      ],
    );
  return { p, ids, run, publish, receipt };
}

const policyRows = (run: Awaited<ReturnType<typeof legacyDatabase>>['run']) =>
  run(
    `SELECT scope_kind, scope_key, revision::text, rules, digest, actor_id,
            evidence_digest, created_at::text FROM usage_policy_revision
     ORDER BY scope_kind, scope_key, revision`,
  );

test('0018 gives each revision its publisher lane and changes nothing else', async (t) => {
  const { p, ids, run, publish } = await legacyDatabase(t);
  await publish(ids.scripted, 'platform', 'platform', 1n, [LIFETIME('p', '9')]);
  await publish(ids.live, 'platform', 'platform', 2n, [LIFETIME('p', '3')]);
  await publish(ids.live, 'account', ids.account, 1n, [LIFETIME('a', '0')]);
  await publish(ids.scripted, 'story', 'story-1', 1n, [LIFETIME('s', '5')]);
  const before = await policyRows(run);
  const receiptsBefore = await run(
    `SELECT * FROM usage_admin_action ORDER BY id`,
  );

  await p.migrate();

  assert.deepEqual(
    await policyRows(run),
    before,
    'revisions, rules and digests are kept',
  );
  assert.deepEqual(
    await run(`SELECT * FROM usage_admin_action ORDER BY id`),
    receiptsBefore,
    'receipts are kept',
  );
  const lanes = await run<{
    scope_kind: string;
    revision: string;
    lane_id: string;
  }>(
    `SELECT scope_kind, revision::text, lane_id::text FROM usage_policy_revision
     ORDER BY scope_kind, scope_key, revision`,
  );
  assert.deepEqual(
    lanes.map((r) => [r.scope_kind, r.revision, r.lane_id]),
    [
      ['account', '1', ids.live],
      ['platform', '1', ids.scripted],
      ['platform', '2', ids.live],
      ['story', '1', ids.scripted],
    ],
  );
  await assert.rejects(
    run(
      `INSERT INTO usage_policy_revision
         (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       VALUES ($1::uuid, 'platform', 'platform', 9, '[]', $2, 'o', $2, now())`,
      [randomUUID(), sha('x')],
    ),
    (error: { code?: string }) => error.code === '23503',
  );
});

test('0018 refuses a revision with no publish receipt, and changes nothing', async (t) => {
  const missing = await legacyDatabase(t);
  await missing.publish(undefined, 'platform', 'platform', 1n, [
    LIFETIME('p', '9'),
  ]);
  await assert.rejects(missing.p.migrate(), /lane backfill refused/);
  assert.equal(
    (
      await missing.run(
        `SELECT count(*)::int AS n FROM information_schema.columns
         WHERE table_name = 'usage_policy_revision' AND column_name = 'lane_id'`,
      )
    )[0]!.n,
    0,
    'the failed migration changed nothing',
  );
});

test('0018 refuses a revision whose receipts name two lanes', async (t) => {
  const ambiguous = await legacyDatabase(t);
  await ambiguous.publish(ambiguous.ids.scripted, 'platform', 'platform', 1n, [
    LIFETIME('p', '9'),
  ]);
  await ambiguous.receipt(ambiguous.ids.live, 'platform', 'platform', 1n);
  await assert.rejects(ambiguous.p.migrate(), /lane backfill refused/);
});

test('0018 refuses to make an older live policy with different rules effective again', async (t) => {
  const revived = await legacyDatabase(t);
  await revived.publish(revived.ids.live, 'platform', 'platform', 1n, [
    LIFETIME('p', '9000'),
  ]);
  await revived.publish(revived.ids.scripted, 'platform', 'platform', 2n, [
    LIFETIME('p', '3'),
  ]);
  await assert.rejects(
    revived.p.migrate(),
    (error: Error & { cause?: Error }) =>
      /older live policy would take effect again: platform\/platform live revision 1, superseded by revision 2/.test(
        error.cause?.message ?? error.message,
      ),
  );
  assert.equal(
    (
      await revived.run(
        `SELECT count(*)::int AS n FROM information_schema.columns
         WHERE table_name = 'usage_policy_revision' AND column_name = 'lane_id'`,
      )
    )[0]!.n,
    0,
    'the refused migration changed nothing',
  );
});

test('0018 keeps a superseded live policy whose rules equal the later revision', async (t) => {
  const same = await legacyDatabase(t);
  await same.publish(same.ids.live, 'platform', 'platform', 1n, [
    LIFETIME('p', '3'),
  ]);
  await same.publish(same.ids.scripted, 'platform', 'platform', 2n, [
    LIFETIME('p', '3'),
  ]);
  await same.p.migrate();
  assert.equal(
    (await same.run(`SELECT count(*)::int AS n FROM usage_policy_revision`))[0]!
      .n,
    2,
  );
});

test('an operation whose lane lost its policy still settles and closes, and spends nothing new', async (t) => {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  const rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  const op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  const w = await setupWorld(p, op, {
    platformLifetime: '10000000',
    accountLifetime: '500000',
  });
  const auth = createAuthority();
  const admission = admissionFor(w, 'story-a', '400000');
  const opened = await openOperation(rt, auth, admission);
  assert.equal(opened.status, 'opened');
  const inputs = attemptInputs(admission, opened.operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    auth,
    opened.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved');
  const attemptId = (reserved as { attemptId: string }).attemptId;
  const authorized = await authorizeDispatch(
    rt,
    auth,
    attemptId,
    inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));

  // The state a migrated database can hold: the lane's policy now belongs to another lane.
  const otherLane = randomUUID();
  const superuser = urlFor(p.admin, 'postgres', p.admin.password, p.db);
  await withClient(superuser, async (c) => {
    await c.query(
      `INSERT INTO usage_lane (id, issuer, billing_namespace, transport, mode, revision,
         last_resume_revision, route_approvals, changed_at)
       VALUES ($1::uuid, 'other', 'other', 'live', 'disabled', 1, 0, '[]'::jsonb, now())`,
      [otherLane],
    );
    await c.query(`SET session_replication_role = replica`);
    await c.query(`UPDATE usage_policy_revision SET lane_id = $1::uuid`, [
      otherLane,
    ]);
    await c.query(
      `UPDATE usage_admin_action SET lane_id = $1::uuid WHERE kind = 'publish_policy'`,
      [otherLane],
    );
  });

  const next = await openOperation(
    rt,
    auth,
    admissionFor(w, 'story-b', '1000'),
  );
  assert.equal(next.status, 'denied');

  // Settlement and closure do not read policy.
  const binding = (
    await withClient(p.urlOf(MIGRATOR), (c) =>
      c.query(
        `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
        [opened.operationId],
      ),
    )
  ).rows[0].b;
  const trust = {
    executionInvocationId: binding.executionInvocationId,
    expectedBindingDigest: canonicalDigest(binding),
  };
  const final = observationFor(inputs.binding, {
    amount: '0.000001',
    effectId: `eff-${inputs.binding.physicalDispatchKey}`,
  });
  const settle = () =>
    observeAttempt(
      rt,
      evidenceSource,
      attemptId,
      correlationOf(inputs.binding),
      final,
    );
  const attemptRow = async () =>
    (
      await withClient(p.urlOf(MIGRATOR), (c) =>
        c.query(
          `SELECT state, actual_usd::text, dispatch_committed_at::text AS sent_at,
                  (SELECT count(*)::int FROM usage_attempt) AS attempts,
                  (SELECT count(*)::int FROM usage_observation) AS observations
           FROM usage_attempt WHERE id = $1`,
          [attemptId],
        ),
      )
    ).rows[0];
  const sent = await attemptRow();
  assert.equal(sent.state, 'dispatch_committed');

  const settled = await settle();
  assert.equal(settled.status, 'applied', JSON.stringify(settled));
  const booked = await attemptRow();
  assert.equal(booked.state, 'settled');
  assert.equal(
    Number(booked.actual_usd),
    0.000001,
    'the final charge is booked',
  );
  assert.equal(booked.sent_at, sent.sent_at);
  assert.equal(booked.attempts, 1, 'settling dispatches nothing new');

  const replay = await settle();
  assert.equal(replay.status, 'applied', JSON.stringify(replay));
  assert.deepEqual(await attemptRow(), booked, 'the replay changes nothing');
  const close = await closeOperation(rt, trust, opened.operationId, 'done');
  assert.equal(close.status, 'closed', JSON.stringify(close));
  assert.equal(
    (await closeOperation(rt, trust, opened.operationId, 'done')).status,
    'sameClose',
  );
});
