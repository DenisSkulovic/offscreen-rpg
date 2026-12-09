// Operations funded under the retired mission permission: replay and release stay possible,
// new spending does not (disposable PostgreSQL).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { findUsageLane } from '../../src/composition/admission.js';
import { readOperationIdentity } from '../../src/db/queries.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import {
  closeOperation,
  openOperation,
  reserveAttempt,
} from '../../src/operations.js';
import { admissionDigest, canonicalDigest } from '../../src/schemas.js';
import {
  admissionFor,
  attemptInputs,
  createAuthority,
  createAuthoritySchema,
  ISSUER,
  NAMESPACE,
  setupWorld,
  sha,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  MIGRATOR,
  provision,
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

const mission = () => ({
  livePermissionId: randomUUID(),
  livePermissionDigest: sha('permission'),
  liveMissionKey: sha('mission'),
});

async function world(t: { after(fn: () => unknown): void }) {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  const op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  const rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  const w = await setupWorld(p, op, {
    platformLifetime: '1000000',
    accountLifetime: '500000',
  });
  return { p, rt, w, auth: createAuthority() };
}

/** Rewrites an ordinary operation into the shape the retired mission flow stored. */
async function markBound(
  p: Awaited<ReturnType<typeof world>>['p'],
  operationId: string,
  admission: ReturnType<typeof admissionFor>,
) {
  const bound = { ...admission, ...mission() };
  await withClient(p.urlOf(MIGRATOR), (c) =>
    c.query(
      `update usage_operation set live_permission_id = $2, live_permission_digest = $3,
              live_mission_key = $4, admission_digest = $5 where id = $1`,
      [
        operationId,
        bound.livePermissionId,
        bound.livePermissionDigest,
        bound.liveMissionKey,
        admissionDigest(bound),
      ],
    ),
  );
  return bound;
}

test('a historical mission-bound operation replays exactly but new mission admissions are refused', async (t) => {
  const { p, rt, w, auth } = await world(t);
  const admission = admissionFor(w, 'hist-1', '1000');
  const opened = await openOperation(rt, auth, admission);
  assert.equal(opened.status, 'opened');
  const bound = await markBound(
    p,
    (opened as { operationId: string }).operationId,
    admission,
  );
  assert.equal((await openOperation(rt, auth, bound)).status, 'sameOperation');
  const fresh = { ...admissionFor(w, 'hist-2', '1000'), ...mission() };
  assert.deepEqual(await openOperation(rt, auth, fresh), {
    status: 'denied',
    reason: 'live_permission_retired',
  });
});

test('a historical bound operation gets no new reservation, and no dispatch for an old one, but still closes', async (t) => {
  const { p, rt, w, auth } = await world(t);
  const admission = admissionFor(w, 'hist-3', '500000');
  const opened = await openOperation(rt, auth, admission);
  const operationId = (opened as { operationId: string }).operationId;
  const first = attemptInputs(admission, operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    auth,
    operationId,
    first.binding,
    first.quote,
  );
  assert.equal(reserved.status, 'reserved');
  await markBound(p, operationId, admission);

  const second = attemptInputs(admission, operationId, 2, '100000');
  assert.deepEqual(
    await reserveAttempt(rt, auth, operationId, second.binding, second.quote),
    { status: 'denied', reason: 'live_permission_retired' },
  );
  assert.deepEqual(
    await authorizeDispatch(
      rt,
      auth,
      (reserved as { attemptId: string }).attemptId,
      first.binding,
      new AbortController().signal,
      new Date(Date.now() + 60_000).toISOString(),
    ),
    { status: 'denied', reason: 'live_permission_retired' },
  );

  const stored = await withClient(
    p.urlOf(MIGRATOR),
    async (c) =>
      (
        await c.query(
          `select execution_binding as b from usage_operation where id = $1`,
          [operationId],
        )
      ).rows[0].b,
  );
  const closed = await closeOperation(
    rt,
    {
      executionInvocationId: stored.executionInvocationId,
      expectedBindingDigest: canonicalDigest(stored),
    },
    operationId,
    'historical release',
  );
  assert.deepEqual(closed, {
    status: 'closed',
    operationId,
    releasedAttempts: 1,
  });
});

test('operation identity and lane lookup report stored metadata, and no invented identity', async (t) => {
  const { p, rt, w, auth } = await world(t);
  const admission = admissionFor(w, 'identity-1', '1000');
  const opened = await openOperation(rt, auth, admission);
  const { operationId } = opened as { operationId: string };
  const identity = await readOperationIdentity(rt, operationId);
  assert.deepEqual(
    { ...identity, expiresAt: undefined },
    {
      transport: 'scripted',
      routeId: admission.routeId,
      routeVersion: admission.routeVersion,
      priceDigest: admission.priceDigest,
      actorId: admission.actorId,
      accountId: admission.accountId,
      purpose: admission.purpose,
      expiresAt: undefined,
      executionInvocationId: admission.executionInvocationId,
      missionAdmitted: false,
    },
  );
  assert.equal(
    Date.parse(identity?.expiresAt ?? ''),
    Date.parse(admission.expiresAt),
  );
  assert.equal(await readOperationIdentity(rt, randomUUID()), undefined);

  await markBound(p, operationId, admission);
  assert.equal(
    (await readOperationIdentity(rt, operationId))?.missionAdmitted,
    true,
  );
  await withClient(p.urlOf(MIGRATOR), (c) =>
    c.query(
      `update usage_operation set execution_binding = '{"executionInvocationId":"not-a-uuid"}'
       where id = $1`,
      [operationId],
    ),
  );
  const malformed = await readOperationIdentity(rt, operationId);
  assert.equal(malformed?.executionInvocationId, undefined);
  assert.equal(malformed?.actorId, admission.actorId);

  await rt.transaction(async (tx) => {
    assert.deepEqual(
      await findUsageLane(tx, { issuer: ISSUER, billingNamespace: NAMESPACE }),
      { status: 'found', laneId: w.laneId },
    );
    assert.deepEqual(
      await findUsageLane(tx, { issuer: ISSUER, billingNamespace: 'absent' }),
      { status: 'denied', reason: 'lane_missing' },
    );
  });
});
