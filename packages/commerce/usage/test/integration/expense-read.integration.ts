// Native qualification of the T03c selected-operation expense read. SOURCE ONLY: needs a
// separately authorized, owned, fresh disposable PostgreSQL. Serial; no provider network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import {
  readOperationExpense,
  type ExpenseScope,
} from '../../src/composition/expense-read.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import type { Admission } from '../../src/schemas.js';
import { openOperation, reserveAttempt } from '../../src/operations.js';
import { observeAttempt } from '../../src/settlement.js';
import {
  AUTH,
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  observationFor,
  setupWorld,
  type World,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_OWNER,
  FX_RUNTIME,
  provision,
  urlFor,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

const STORY = 'story-expense-1';
const FINANCE_LOCK = 'SELECT pg_advisory_xact_lock(714092631::bigint)';
let admin: FixtureAdmin;
let p: Profile;
let rt: Database['db'];
let w: World;
const authority = createAuthority();

const asSuperuser = <T>(work: Parameters<typeof withClient<T>>[1]) =>
  withClient(urlFor(p.admin, 'postgres', p.admin.password, p.db), work);

/** One repeatable-read snapshot, as the Story Play inspector opens it. */
const read = (scope: ExpenseScope, after?: number) =>
  rt.transaction((tx) => readOperationExpense(tx, scope, after), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });

interface Op {
  readonly operationId: string;
  readonly scope: ExpenseScope;
  readonly admission: Admission;
  readonly settle: (
    n: number,
    bound: string,
    amount: string,
    tokens?: [string, string],
  ) => Promise<string>;
}

/** Opens an operation and returns helpers that reserve, authorize and settle numbered attempts. */
async function open(taskId: string, cap: string): Promise<Op> {
  const admission = admissionFor(w, taskId, cap, {
    storyId: STORY,
    taskNamespace: 'story-play',
    capability: 'chat',
    maxPhysicalDispatches: 60,
  });
  const opened = await openOperation(rt, authority, admission);
  assert.equal(opened.status, 'opened', JSON.stringify(opened));
  const operationId = (opened as { operationId: string }).operationId;
  const scope: ExpenseScope = {
    operationId,
    taskNamespace: 'story-play',
    taskId,
    storyId: STORY,
    purpose: admission.purpose,
    capability: 'chat',
    actorId: w.actorId,
    beneficiaryUserId: w.beneficiaryUserId,
  };
  const settle = async (
    n: number,
    bound: string,
    amount: string,
    tokens?: [string, string],
  ) => {
    const inputs = attemptInputs(admission, operationId, n, bound);
    const reserved = await reserveAttempt(
      rt,
      authority,
      operationId,
      inputs.binding,
      inputs.quote,
    );
    assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
    const attemptId = (reserved as { attemptId: string }).attemptId;
    const authorized = await authorizeDispatch(
      rt,
      authority,
      attemptId,
      inputs.binding,
      new AbortController().signal,
      new Date(Date.now() + 60_000).toISOString(),
    );
    assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
    const settled = await observeAttempt(
      rt,
      evidenceSource,
      attemptId,
      correlationOf(inputs.binding),
      observationFor(inputs.binding, {
        amount,
        effectId: `effect-${taskId}-${n}`,
        measurements:
          tokens === undefined
            ? []
            : [
                { state: 'known', name: 'input_tokens', value: tokens[0] },
                { state: 'known', name: 'output_tokens', value: tokens[1] },
              ],
      }),
    );
    assert.equal(settled.status, 'applied', JSON.stringify(settled));
    return attemptId;
  };
  return { operationId, scope, admission, settle };
}

before(async () => {
  globalThis.fetch = (() => {
    throw new Error('fetch is forbidden in the expense suite');
  }) as typeof fetch;
  admin = await connectAdmin();
  p = await provision(admin, 'dev');
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  w = await setupWorld(p, p.open(FX_OPERATOR, 'fx-op', 3).db, {
    platformLifetime: '500000000',
    accountLifetime: '50000000',
    storyId: STORY,
  });
  // The account belongs to the beneficiary, so the authorized actor must be that user.
  await withClient(p.urlOf(FX_OWNER), (c) =>
    c.query(`UPDATE ${AUTH}.actor_root SET actor_id = $1 WHERE actor_id = $2`, [
      w.beneficiaryUserId,
      w.actorId,
    ]),
  );
  w = { ...w, actorId: w.beneficiaryUserId };
});
after(async () => {
  await p?.cleanup();
  await admin?.close();
});

test('rows match the ledger: per-attempt ceil, exact booked USD, tokens, allowance at admission', async () => {
  const op = await open('t-ledger', '5000000');
  await op.settle(1, '100000', '0.0000011', ['10', '0']);
  await op.settle(2, '100000', '0.0000011', ['5', '7']);
  await op.settle(3, '100000', '0.0000000000001', ['0', '0']);
  const result = await read(op.scope);
  assert.ok(result.status === 'ok', JSON.stringify(result));
  assert.equal(result.summary.bookedUsd, '0.0000022000001');
  // ceil(1.1) per attempt, then sum; the 1e-13 attempt books one whole micro-USD.
  assert.equal(result.summary.settledMicrousd, '5');
  assert.deepEqual(
    result.rows.map((r) => r.ordinal),
    [1, 2, 3],
  );
  assert.equal(result.rows[0]?.actualUsd, '0.0000011');
  assert.deepEqual(result.summary.inputTokens, {
    measured: 15,
    known: 3,
    unknown: 0,
    notFinal: 0,
  });
  assert.deepEqual(result.summary.outputTokens, {
    measured: 7,
    known: 3,
    unknown: 0,
    notFinal: 0,
  });
  // The fixture's account rule is not the sponsored-lifetime key; the limit parse is unit-tested.
  assert.deepEqual(result.summary.allowance, { status: 'not-recorded' });
  assert.equal(result.summary.transport, 'scripted');
  assert.equal(result.next, null);
  // Open operation: zero or partial subtotal is not final expense.
  assert.equal(result.summary.closedToNew, false);
});

test('every scope field must match; missing and mismatched are the same unavailable', async () => {
  const op = await open('t-scope', '1000000');
  const base = op.scope;
  for (const change of [
    { operationId: '00000000-0000-4000-8000-000000000000' },
    { taskNamespace: 'other' },
    { taskId: 'other' },
    { storyId: 'other-story' },
    { purpose: 'other' },
    { capability: 'other' },
    { actorId: 'someone-else' },
    { beneficiaryUserId: 'someone-else' },
  ]) {
    assert.deepEqual(await read({ ...base, ...change }), {
      status: 'unavailable',
    });
  }
  assert.deepEqual(await read(base, -1), { status: 'unavailable' });
  assert.deepEqual(await read({ ...base, extra: 'x' } as ExpenseScope), {
    status: 'unavailable',
  });
  // Valid scope, but beyond the admitted dispatch bound: not an empty success.
  assert.deepEqual(await read(base, 61), { status: 'invalid-after' });
});

test('an exact operation whose account belongs to another actor is unavailable', async () => {
  const op = await open('t-owner', '1000000');
  await asSuperuser(async (c) => {
    await c.query(
      `update usage_account set owner_user_id = 'other-owner' where id = $1`,
      [w.accountId],
    );
    try {
      assert.deepEqual(await read(op.scope), { status: 'unavailable' });
    } finally {
      await c.query(
        `update usage_account set owner_user_id = $2 where id = $1`,
        [w.accountId, w.beneficiaryUserId],
      );
    }
  });
  assert.ok((await read(op.scope)).status === 'ok');
});

test('no account-wide totals: another operation of the same account is not included', async () => {
  const a = await open('t-iso-a', '1000000');
  const b = await open('t-iso-b', '1000000');
  await a.settle(1, '100000', '0.01');
  const result = await read(b.scope);
  assert.ok(result.status === 'ok');
  assert.equal(result.summary.bookedUsd, '0');
  assert.equal(result.rows.length, 0);
});

test('late settlement: one attempt is no booked amount until its attributable final charge', async () => {
  const op = await open('t-late', '1000000');
  const inputs = attemptInputs(op.admission, op.operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    authority,
    op.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
  const { attemptId } = reserved as { attemptId: string };
  const pending = await read(op.scope);
  assert.ok(pending.status === 'ok');
  assert.equal(pending.rows[0]?.state, 'reserved');
  assert.equal(pending.rows[0]?.actualUsd, null);
  assert.equal(pending.summary.bookedUsd, '0');
  assert.deepEqual(pending.summary.inputTokens, {
    measured: 0,
    known: 0,
    unknown: 0,
    notFinal: 1,
  });
  const authorized = await authorizeDispatch(
    rt,
    authority,
    attemptId,
    inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
  const uncertain = await observeAttempt(
    rt,
    evidenceSource,
    attemptId,
    correlationOf(inputs.binding),
    observationFor(inputs.binding, {
      kind: 'uncertain',
      amount: null,
      effectId: null,
      final: false,
    }),
  );
  assert.equal(uncertain.status, 'applied', JSON.stringify(uncertain));
  const unknown = await read(op.scope);
  assert.ok(unknown.status === 'ok');
  assert.equal(unknown.rows[0]?.state, 'uncertain');
  assert.equal(unknown.rows[0]?.actualUsd, null);
  assert.equal(unknown.summary.bookedUsd, '0');
  assert.equal(unknown.summary.pendingMicrousd, '100000');
  const charged = await observeAttempt(
    rt,
    evidenceSource,
    attemptId,
    correlationOf(inputs.binding),
    observationFor(inputs.binding, {
      amount: '0.02',
      effectId: 'effect-t-late-1',
      measurements: [
        { state: 'known', name: 'input_tokens', value: '9' },
        { state: 'known', name: 'output_tokens', value: '3' },
      ],
    }),
  );
  assert.equal(charged.status, 'applied', JSON.stringify(charged));
  const booked = await read(op.scope);
  assert.ok(booked.status === 'ok');
  assert.equal(booked.rows[0]?.state, 'settled');
  assert.equal(booked.rows[0]?.actualUsd, '0.02');
  assert.equal(booked.summary.bookedUsd, '0.02');
  assert.equal(booked.summary.settledMicrousd, '20000');
  assert.equal(booked.summary.pendingMicrousd, '0');
  assert.equal(booked.summary.inputTokens.measured, 9);
});

test('unresolved hold is held, and resolves only after acknowledgement and a later resume', async () => {
  const op = await open('t-hold', '1000000');
  const attemptId = await op.settle(1, '100000', '0.01');
  await asSuperuser(async (c) => {
    const lane = (
      await c.query(`select revision::text r from usage_lane where id = $1`, [
        w.laneId,
      ])
    ).rows[0].r as string;
    const hold = (
      await c.query(
        `insert into usage_observation (id, attempt_id, kind, evidence, digest, actor_id, source, observed_at, requires_hold, hold_lane_revision)
       select gen_random_uuid(), attempt_id, 'conflict', evidence, repeat('a', 64), actor_id, source, now(), true, $2::bigint
       from usage_observation where attempt_id = $1 limit 1 returning id`,
        [attemptId, lane],
      )
    ).rows[0].id as string;
    const held = await read(op.scope);
    assert.ok(
      held.status === 'ok' &&
        held.rows[0]?.held &&
        held.rows[0].disposition === 'conflict',
    );
    assert.equal(
      held.rows[0]?.actualUsd,
      '0.01',
      'known money stays booked while held',
    );
    await c.query(
      `insert into usage_admin_action (id, kind, operator_id, lane_id, attempt_id, incident_id, command_digest, evidence_digest, resolution_evidence, reason, created_at)
       values (gen_random_uuid(), 'acknowledge_incident', 'operator-1', $1, $2, $3, repeat('b', 64), repeat('c', 64), '{}'::jsonb, 'fixture', now())`,
      [w.laneId, attemptId, hold],
    );
    const acknowledged = await read(op.scope);
    assert.ok(
      acknowledged.status === 'ok' && acknowledged.rows[0]?.held,
      'acknowledged but not resumed stays held',
    );
    await c.query(
      `update usage_lane set revision = revision + 1, last_resume_revision = revision + 1 where id = $1`,
      [w.laneId],
    );
    const resumed = await read(op.scope);
    assert.ok(resumed.status === 'ok' && !resumed.rows[0]?.held);
  });
});

test('50+ attempts page by ordinal and totals cover every attempt', async () => {
  const op = await open('t-page', '2000000');
  for (let n = 1; n <= 52; n += 1) {
    await op.settle(n, '10000', '0.000001', ['1', '1']);
  }
  const first = await read(op.scope);
  assert.ok(first.status === 'ok');
  assert.equal(first.rows.length, 50);
  assert.equal(first.next, 50);
  assert.equal(first.summary.attemptCount, 52);
  assert.equal(first.summary.inputTokens.measured, 52);
  const second = await read(op.scope, 50);
  assert.ok(second.status === 'ok');
  assert.deepEqual(
    second.rows.map((r) => r.ordinal),
    [51, 52],
  );
  assert.equal(second.next, null);
});

test('the read neither waits for the finance lock nor writes, and sees one snapshot', async () => {
  const op = await open('t-snapshot', '1000000');
  await op.settle(1, '100000', '0.01');
  const before = await asSuperuser(
    async (c) =>
      (await c.query(`select count(*)::int n from usage_attempt`)).rows[0].n,
  );
  await asSuperuser(async (holder) => {
    await holder.query('BEGIN');
    await holder.query(FINANCE_LOCK);
    const bounded = await Promise.race([
      read(op.scope),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('read blocked on finance lock')),
          4000,
        ),
      ),
    ]);
    assert.ok(bounded.status === 'ok');
    await holder.query('COMMIT');
  });
  // A settlement committed on another connection between two reads is not in that snapshot.
  const seen = await rt.transaction(
    async (tx) => {
      const first = await readOperationExpense(tx, op.scope);
      await op.settle(2, '100000', '0.02');
      const second = await readOperationExpense(tx, op.scope);
      return { first, second };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  assert.ok(seen.first.status === 'ok' && seen.second.status === 'ok');
  assert.equal(seen.first.summary.attemptCount, 1);
  assert.deepEqual(seen.second, seen.first);
  const latest = await read(op.scope);
  assert.ok(latest.status === 'ok');
  assert.equal(latest.summary.attemptCount, 2);
  assert.equal(latest.summary.bookedUsd, '0.03');
  assert.equal(latest.summary.settledMicrousd, '30000');
  assert.equal(
    await asSuperuser(
      async (c) =>
        (await c.query(`select count(*)::int n from usage_attempt`)).rows[0].n,
    ),
    before + 1,
  );
});

test('operation reads its stored account and lane even when the account is disabled', async () => {
  const op = await open('t-history', '1000000');
  await op.settle(1, '100000', '0.01');
  await asSuperuser(async (c) => {
    await c.query(`update usage_account set enabled = false where id = $1`, [
      w.accountId,
    ]);
  });
  const result = await read(op.scope);
  assert.ok(result.status === 'ok');
  // The fixture's account rule is not the sponsored-lifetime key; the limit parse is unit-tested.
  assert.deepEqual(result.summary.allowance, { status: 'not-recorded' });
});
