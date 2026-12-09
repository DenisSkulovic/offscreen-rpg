// Native witnesses for USG-SIMP-01: exact incident facts beyond any list bound, SQL
// operation totals against the independent arithmetic oracle, and trusted policy at
// lane resume. SOURCE ONLY: needs a separately authorized, owned, fresh disposable
// PostgreSQL. Serial; no provider network.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { deriveTotals, type AttemptState } from '../../src/budgets.js';
import {
  financeTransaction,
  publicationClearance,
} from '../../src/composition/index.js';
import {
  readOperationExpense,
  type ExpenseScope,
} from '../../src/composition/expense-read.js';
import { readTotals } from '../../src/db/queries.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import { parseDecimal } from '../../src/money.js';
import {
  closeOperation,
  inspectOperation,
  openOperation,
  releaseReservedIn,
  reserveAttempt,
} from '../../src/operations.js';
import { canonicalDigest, type Admission } from '../../src/schemas.js';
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
  operatorAuthority,
  setupWorld,
  sha,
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

const STORY = 'story-integrity-1';
const LAST_ID = 'ffffffff-ffff-4fff-bfff-ffffffffffff';
let admin: FixtureAdmin;
let p: Profile;
let rt: Database['db'];
let op: Database['db'];
let w: World;
const authority = createAuthority();

const asSuperuser = <T>(work: Parameters<typeof withClient<T>>[1]) =>
  withClient(urlFor(p.admin, 'postgres', p.admin.password, p.db), work);

const query = async <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  asSuperuser(async (c) => (await c.query(text, params)).rows as T[]);

interface Op {
  readonly operationId: string;
  readonly admission: Admission;
  readonly scope: ExpenseScope;
}

async function open(taskId: string, cap: string): Promise<Op> {
  const admission = admissionFor(w, taskId, cap, {
    storyId: STORY,
    taskNamespace: 'story-play',
    capability: 'chat',
    maxPhysicalDispatches: 10,
  });
  const opened = await openOperation(rt, authority, admission);
  assert.equal(opened.status, 'opened', JSON.stringify(opened));
  const operationId = (opened as { operationId: string }).operationId;
  return {
    operationId,
    admission,
    scope: {
      operationId,
      taskNamespace: 'story-play',
      taskId,
      storyId: STORY,
      purpose: admission.purpose,
      capability: 'chat',
      actorId: w.actorId,
      beneficiaryUserId: w.beneficiaryUserId,
    },
  };
}

async function reserve(o: Op, n: number, bound: string) {
  const inputs = attemptInputs(o.admission, o.operationId, n, bound);
  const reserved = await reserveAttempt(
    rt,
    authority,
    o.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
  return { inputs, attemptId: (reserved as { attemptId: string }).attemptId };
}

async function settle(
  a: Awaited<ReturnType<typeof reserve>>,
  amount: string,
): Promise<void> {
  const authorized = await authorizeDispatch(
    rt,
    authority,
    a.attemptId,
    a.inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
  const settled = await observeAttempt(
    rt,
    evidenceSource,
    a.attemptId,
    correlationOf(a.inputs.binding),
    observationFor(a.inputs.binding, {
      amount,
      effectId: `effect-${a.attemptId}`,
    }),
  );
  assert.equal(settled.status, 'applied', JSON.stringify(settled));
}

async function close(o: Op): Promise<void> {
  const [row] = await query<{ b: { executionInvocationId: string } }>(
    `select execution_binding b from usage_operation where id = $1`,
    [o.operationId],
  );
  const closed = await closeOperation(
    rt,
    {
      executionInvocationId: row!.b.executionInvocationId,
      expectedBindingDigest: canonicalDigest(row!.b),
    },
    o.operationId,
    'fixture close',
  );
  assert.equal(closed.status, 'closed', JSON.stringify(closed));
}

/** The three readers of incident resolution, for one single-attempt operation. */
async function readers(o: Op) {
  const cleared = await financeTransaction(rt, (tx, fin) =>
    publicationClearance(tx, fin, o.operationId),
  );
  assert.equal(cleared.status, 'committed');
  const inspected = await inspectOperation(
    rt,
    { by: 'id', operationId: o.operationId },
    {
      actorId: w.actorId,
      accountId: w.accountId,
      purpose: o.admission.purpose,
    },
  );
  const expense = await rt.transaction(
    (tx) => readOperationExpense(tx, o.scope),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  assert.ok(expense.status === 'ok', JSON.stringify(expense));
  return {
    clearance: (cleared as { value: unknown }).value,
    inspectedHeld: inspected?.held,
    inspectedDisposition: inspected?.attempts[0]?.disposition,
    expenseHeld: expense.rows[0]?.held,
    expenseDisposition: expense.rows[0]?.disposition,
  };
}

const laneRevision = async (): Promise<string> =>
  (
    await query<{ r: string }>(
      `select revision::text r from usage_lane where id = $1`,
      [w.laneId],
    )
  )[0]!.r;

const resumeByOwner = () =>
  query(
    `update usage_lane set revision = revision + 1, last_resume_revision = revision + 1 where id = $1`,
    [w.laneId],
  );

const resume = async () =>
  executeAdminCommand(op, operatorAuthority, {
    kind: 'resume_lane',
    commandId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'fixture',
    evidenceDigest: sha(randomUUID()),
    laneId: w.laneId,
    expectedRevision: await laneRevision(),
  });

before(async () => {
  globalThis.fetch = (() => {
    throw new Error('fetch is forbidden in the integrity suite');
  }) as typeof fetch;
  admin = await connectAdmin();
  p = await provision(admin, 'dev');
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  w = await setupWorld(p, op, {
    platformLifetime: '500000000',
    accountLifetime: '50000000',
    storyId: STORY,
  });
  // The expense read needs the account to belong to the actor: authorize the beneficiary.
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

test('a stored policy whose rules do not match its digest cannot authorize lane resume', async () => {
  const [latest] = await query<{ revision: string; digest: string }>(
    `select revision::text revision, digest from usage_policy_revision
     where lane_id = $1 and scope_kind = 'platform' order by revision desc limit 1`,
    [w.laneId],
  );
  await query(
    `update usage_policy_revision set digest = repeat('0', 64)
     where lane_id = $1 and scope_kind = 'platform' and revision = $2::bigint`,
    [w.laneId, latest!.revision],
  );
  const refused = await resume();
  assert.notEqual(refused.status, 'applied', JSON.stringify(refused));
  await query(
    `update usage_policy_revision set digest = $3
     where lane_id = $1 and scope_kind = 'platform' and revision = $2::bigint`,
    [w.laneId, latest!.revision, latest!.digest],
  );
  const applied = await resume();
  assert.equal(applied.status, 'applied', JSON.stringify(applied));
});

test('an unresolved incident past 5000 resolved ones still blocks clearance, inspection and expense', async () => {
  const o = await open('t-many', '1000000');
  const a = await reserve(o, 1, '100000');
  await settle(a, '0.01');
  await close(o);
  const before = await laneRevision();
  // 5000 resolved holds: each acknowledged, then the lane resumes past their revision.
  await query(
    `insert into usage_observation (id, attempt_id, kind, evidence, digest, actor_id, source, observed_at, requires_hold, hold_lane_revision)
     select gen_random_uuid(), f.attempt_id, 'conflict', f.evidence,
       encode(sha256(convert_to('resolved-' || g, 'UTF8')), 'hex'), f.actor_id, f.source, now(), true, $2::bigint
     from usage_observation f cross join generate_series(1, 5000) g
     where f.attempt_id = $1 and not f.requires_hold`,
    [a.attemptId, before],
  );
  await query(
    `insert into usage_admin_action (id, kind, operator_id, lane_id, attempt_id, incident_id, command_digest, evidence_digest, resolution_evidence, reason, created_at)
     select gen_random_uuid(), 'acknowledge_incident', 'operator-1', $2, h.attempt_id, h.id,
       encode(sha256(convert_to(h.id::text, 'UTF8')), 'hex'), repeat('c', 64), '{}'::jsonb, 'fixture', now()
     from usage_observation h where h.attempt_id = $1 and h.requires_hold`,
    [a.attemptId, w.laneId],
  );
  await resumeByOwner();
  assert.deepEqual(await readers(o), {
    clearance: { status: 'cleared' },
    inspectedHeld: false,
    inspectedDisposition: 'settled',
    expenseHeld: false,
    expenseDisposition: 'settled',
  });

  // One unresolved hold whose id orders after every resolved one.
  const now = await laneRevision();
  await query(
    `insert into usage_observation (id, attempt_id, kind, evidence, digest, actor_id, source, observed_at, requires_hold, hold_lane_revision)
     select $3::uuid, f.attempt_id, 'conflict', f.evidence, repeat('e', 64), f.actor_id, f.source, now(), true, $2::bigint
     from usage_observation f where f.attempt_id = $1 and not f.requires_hold`,
    [a.attemptId, now, LAST_ID],
  );
  const held = {
    clearance: { status: 'blocked', reason: 'open_incident' },
    inspectedHeld: true,
    inspectedDisposition: 'conflict',
    expenseHeld: true,
    expenseDisposition: 'conflict',
  };
  assert.deepEqual(await readers(o), held);

  // Acknowledged but not yet resumed past its revision: still held everywhere.
  await query(
    `insert into usage_admin_action (id, kind, operator_id, lane_id, attempt_id, incident_id, command_digest, evidence_digest, resolution_evidence, reason, created_at)
     values (gen_random_uuid(), 'acknowledge_incident', 'operator-1', $1, $2, $3, repeat('d', 64), repeat('c', 64), '{}'::jsonb, 'fixture', now())`,
    [w.laneId, a.attemptId, LAST_ID],
  );
  assert.deepEqual(await readers(o), held);

  // The protected resume clears it, and the conclusively resolved operation clears.
  const resumed = await resume();
  assert.equal(resumed.status, 'applied', JSON.stringify(resumed));
  assert.deepEqual(await readers(o), {
    clearance: { status: 'cleared' },
    inspectedHeld: false,
    inspectedDisposition: 'settled',
    expenseHeld: false,
    expenseDisposition: 'settled',
  });
});

const authorize = (a: Awaited<ReturnType<typeof reserve>>) =>
  authorizeDispatch(
    rt,
    authority,
    a.attemptId,
    a.inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );

test('dispatch authorization reuses the operation authority check: expiry, integrity and permit bound', async () => {
  const o = await open('t-authority', '1000000');
  const a = await reserve(o, 1, '100000');
  const setValidity = (at: string) =>
    query(
      `update ${AUTH}.ent_root set valid_until = ${at} where account_id = $1`,
      [w.accountId],
    );
  const [stored] = await query<{ valid: string }>(
    `select valid_until::text valid from ${AUTH}.ent_root where account_id = $1`,
    [w.accountId],
  );

  // Lapsed authority, then authority that ends before the operation does.
  await setValidity(`now() - interval '1 second'`);
  assert.deepEqual(await authorize(a), {
    status: 'denied',
    reason: 'authority_expired',
  });
  await setValidity(
    `(select expires_at - interval '1 second' from usage_operation where id = '${o.operationId}')`,
  );
  assert.deepEqual(await authorize(a), {
    status: 'denied',
    reason: 'authority_expired',
  });
  await setValidity(`'${stored!.valid}'::timestamptz`);

  // A stored admission that no longer matches its digest is refused, never re-derived.
  const [digest] = await query<{ d: string }>(
    `select admission_digest d from usage_operation where id = $1`,
    [o.operationId],
  );
  await query(
    `update usage_operation set admission_digest = repeat('0', 64) where id = $1`,
    [o.operationId],
  );
  assert.deepEqual(await authorize(a), {
    status: 'denied',
    reason: 'operation_integrity',
  });
  await query(
    `update usage_operation set admission_digest = $2 where id = $1`,
    [o.operationId, digest!.d],
  );

  const granted = await authorize(a);
  assert.equal(granted.status, 'authorized', JSON.stringify(granted));
  const [bound] = await query<{ within: boolean }>(
    `select t.permit_expires_at <= e.valid_until and t.permit_expires_at <= o.expires_at as within
     from usage_attempt t join usage_operation o on o.id = t.operation_id
     join ${AUTH}.ent_root e on e.account_id = o.account_id where t.id = $1`,
    [a.attemptId],
  );
  assert.equal(bound!.within, true);
  // A replay of the same authorization never mints a second permit.
  const again = await authorize(a);
  assert.notEqual(again.status, 'authorized', JSON.stringify(again));
  // Settle the sent attempt: the lane admits one possibly sent attempt at a time (E1).
  const settled = await observeAttempt(
    rt,
    evidenceSource,
    a.attemptId,
    correlationOf(a.inputs.binding),
    observationFor(a.inputs.binding, {
      amount: '0.01',
      effectId: `effect-${a.attemptId}`,
    }),
  );
  assert.equal(settled.status, 'applied', JSON.stringify(settled));
});

// Runs last: its deliberate overrun leaves an unacknowledged hold on the lane.
test('SQL operation totals equal the independent oracle: overrun, partial reservation, release, closed', async () => {
  const o = await open('t-oracle', '500000');
  const first = await reserve(o, 1, '400000');
  const second = await reserve(o, 2, '100000');
  const released = await financeTransaction(rt, (tx, fin) =>
    releaseReservedIn(tx, fin, undefined, second.attemptId, 'fixture'),
  );

  assert.equal(released.status, 'committed', JSON.stringify(released));
  await reserve(o, 3, '100000');
  // The settled charge exceeds the cap: the overrun is booked and U is zero.
  await settle(first, '0.7000001');

  const compareEvery = async (expected: Record<string, bigint>) => {
    const ops = await query<{ id: string; cap: string; open: boolean }>(
      `select id, cap_microusd::text cap, closed_to_new_at is null as open from usage_operation`,
    );
    assert.ok(ops.some((row) => row.id === o.operationId));
    for (const row of ops) {
      const attempts = await query<{
        state: AttemptState;
        reserved: string;
        actual: string | null;
      }>(
        `select state, reserved_microusd::text reserved, actual_usd::text actual
         from usage_attempt where operation_id = $1`,
        [row.id],
      );
      const oracle = deriveTotals({
        capMicrousd: BigInt(row.cap),
        open: row.open,
        attempts: attempts.map((item) => ({
          state: item.state,
          reservedMicrousd: BigInt(item.reserved),
          ...(item.actual === null
            ? {}
            : { actualUsd: parseDecimal(item.actual) }),
        })),
      });
      const sql = await rt.transaction((tx) => readTotals(tx, row.id));
      assert.deepEqual(
        {
          settled: sql?.settled,
          pending: sql?.pending,
          unreserved: sql?.unreserved,
          hold: sql?.hold,
        },
        oracle,
        row.id,
      );
    }
    const mine = await rt.transaction((tx) => readTotals(tx, o.operationId));
    assert.deepEqual(
      {
        settled: mine?.settled,
        pending: mine?.pending,
        unreserved: mine?.unreserved,
      },
      expected,
    );
  };
  // Open: the reserved third attempt is pending; the overrun leaves no unreserved cap.
  await compareEvery({ settled: 700001n, pending: 100000n, unreserved: 0n });
  // Closing releases the unsent reservation; the overrun stays booked in full.
  await close(o);
  await compareEvery({ settled: 700001n, pending: 0n, unreserved: 0n });
});
