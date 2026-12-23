import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAdminServices, errorCode } from '@offscreen/admin';
import { scriptedDatabase } from '@offscreen/db/testing';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';

const grants = (expiresAt: string) =>
  (
    [
      ['control.enter', null],
      ['account.summary.read', 'player'],
      ['platform.freeze.set', null],
    ] as const
  ).map(([action, resourceUserId]) => ({
    designationId: ID,
    actorUserId: 'staff',
    action,
    resourceUserId,
    environment: ENVIRONMENT,
    purpose: 'local-development-administration' as const,
    expiresAt,
  }));

const caller = {
  actorId: 'staff',
  recheckSession: () => Promise.resolve('current' as const),
};

const player = {
  statement: 'from "user"',
  answer: [{ id: 'player', name: 'Ada', createdAt: new Date(0) }],
};

test('AD-4 AD-22 AD-29 the runtime login serves AuthN and the audit, the allowance login Usage and the grant clock', async () => {
  const runtime = scriptedDatabase([
    player,
    { statement: 'insert into "admin"."access_audit"', values: [ENVIRONMENT] },
  ]);
  const allowance = scriptedDatabase([
    { statement: 'clock_timestamp() <', answer: [{ current: true }] },
    { statement: 'from "usage_freeze_change"' },
  ]);
  const operations = createAdminServices({
    db: runtime.db,
    usageDb: allowance.db,
    environment: ENVIRONMENT,
    grants: grants('2999-01-01T00:00:00.000Z'),
  });
  assert.ok((await operations.readAccount(caller, 'player')).ok);
  assert.ok((await operations.readPlatformFreeze(caller)).ok);
});

test('AD-20 the given clock decides when a grant expired, the machine’s when none is given', async () => {
  const past = grants('2000-01-01T00:00:00.000Z');
  const services = (now?: () => Date) =>
    createAdminServices({
      db: scriptedDatabase().db,
      usageDb: scriptedDatabase().db,
      environment: ENVIRONMENT,
      grants: past,
      ...(now && { now }),
    });
  assert.equal((await services().me(caller)).ok, false);
  assert.ok((await services(() => new Date(0)).me(caller)).ok);
});

test('AD-31 a failure is told to the given reporter, and is only a refusal without one', async () => {
  const down = () =>
    scriptedDatabase([
      {
        statement: 'from "user"',
        answer: Object.assign(new Error('secret'), { code: '08006' }),
      },
    ]).db;
  const reported: string[] = [];
  const given = {
    usageDb: scriptedDatabase().db,
    environment: ENVIRONMENT,
    grants: grants('2999-01-01T00:00:00.000Z'),
  };
  const refused = { ok: false, code: 'unavailable' };
  const telling = createAdminServices({
    ...given,
    db: down(),
    reportFailure: (step, error) =>
      reported.push(`${step} ${errorCode(error)}`),
  });
  assert.deepEqual(await telling.readAccount(caller, 'player'), refused);
  assert.deepEqual(reported, ['account-lookup 08006']);
  const silent = createAdminServices({ ...given, db: down() });
  assert.deepEqual(await silent.readAccount(caller, 'player'), refused);
});
