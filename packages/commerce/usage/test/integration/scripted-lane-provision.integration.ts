// The development scripted-lane setup, run as the real infra functions against a real database:
// the scripted lane has its own simulated policy, a live lane's policy is never touched, and
// scripted-first and live-first setup give one payer one policy per lane.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { executeAdminCommand } from '../../src/admin.js';
import { operatorAuthority } from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  provision,
  withClient,
  type FixtureAdmin,
} from '../fixtures/postgres.js';

interface Row {
  scope_kind: string;
  scope_key: string;
  rules: Array<{ limitMicrousd: string }>;
  [column: string]: unknown;
}
interface Operator {
  execute(command: Record<string, unknown>): Promise<{ status: string }>;
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rowCount: number | null; rows: Array<Record<string, unknown>> }>;
  operatorId: string;
  reason: string;
}
// build/test/integration -> package -> commerce -> packages -> repository root.
const { assertCustodyReady } = createRequire(__filename)(
  join(__dirname, '../../../../../../infra/development/live-funding.mjs'),
) as {
  assertCustodyReady(
    client: { query: Operator['query'] },
    userId: string,
  ): Promise<void>;
};
const { ensureScriptedGameplayLane, ensureScriptedPolicies } = createRequire(
  __filename,
)(
  join(__dirname, '../../../../../../infra/development/synthetic-funding.mjs'),
) as {
  ensureScriptedGameplayLane(
    operator: Operator,
    route: Record<string, string>,
  ): Promise<{ laneId: string; created: boolean }>;
  ensureScriptedPolicies(operator: Operator, laneId: string): Promise<void>;
};

const scriptedRoute = {
  issuer: 'e2e-issuer',
  billingNamespace: 'e2e',
  routeId: 'e2e-route',
  routeVersion: '1',
  providerId: 'e2e-provider',
  modelId: 'e2e/scripted',
};

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

async function setup(t: { after(fn: () => unknown): void }) {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await p.grantSynthetic();
  const db = p.open(FX_OPERATOR, 'fx-op', 3).db;
  const url = p.urlOf(FX_OPERATOR);
  const query = (text: string, params?: unknown[]) =>
    withClient(url, (c) => c.query(text, params));
  const operator: Operator = {
    operatorId: 'operator-1',
    reason: 'scripted-lane-provision',
    execute: (command) =>
      executeAdminCommand(db, operatorAuthority, command as never),
    query,
  };
  const live = (command: Record<string, unknown>) =>
    operator.execute({
      operatorId: operator.operatorId,
      reason: operator.reason,
      evidenceDigest: 'e'.repeat(64),
      commandId: randomUUID(),
      ...command,
    });
  return { p, operator, live, query };
}

/** A live lane with its own platform policy, as `provision-live` leaves it. */
async function createLiveLane(
  live: (c: Record<string, unknown>) => Promise<{ status: string }>,
) {
  const laneId = randomUUID();
  const applied = async (command: Record<string, unknown>) =>
    assert.equal((await live(command)).status, 'applied');
  await applied({
    kind: 'create_lane',
    commandId: laneId,
    issuer: 'live-issuer',
    billingNamespace: 'live-billing',
    transport: 'live',
  });
  await applied({
    kind: 'configure_lane',
    laneId,
    expectedRevision: '1',
    routeApprovals: [
      {
        routeId: 'live-route',
        routeVersion: '1',
        providerId: 'provider',
        modelId: 'model',
        priceDigest: 'a'.repeat(64),
      },
    ],
    disable: true,
  });
  await applied({
    kind: 'publish_policy',
    laneId,
    scopeKind: 'platform',
    scopeKey: 'platform',
    expectedRevision: '0',
    rules: [
      { key: 'p-life', limitMicrousd: '1000000', window: { kind: 'lifetime' } },
      {
        key: 'p-day',
        limitMicrousd: '1000000',
        window: { kind: 'local_day', zone: 'Europe/Vilnius' },
      },
    ],
  });
  return { laneId, applied };
}

/** The one payer for a user, with a zero live allowance. */
async function createLivePayer(
  lane: Awaited<ReturnType<typeof createLiveLane>>,
  ownerUserId = randomUUID(),
): Promise<string> {
  const accountId = randomUUID();
  await lane.applied({
    kind: 'create_account',
    commandId: accountId,
    accountKey: `acct-${accountId}`,
    ownerUserId,
    laneId: lane.laneId,
  });
  await lane.applied({
    kind: 'control_account',
    accountId,
    laneId: lane.laneId,
    expectedRevision: '1',
    enabled: true,
  });
  await lane.applied({
    kind: 'publish_policy',
    laneId: lane.laneId,
    scopeKind: 'account',
    scopeKey: accountId,
    expectedRevision: '0',
    rules: [
      {
        key: 'sponsored-lifetime',
        limitMicrousd: '0',
        window: { kind: 'lifetime' },
      },
    ],
  });
  return accountId;
}

const policies = async (
  query: (text: string, params?: unknown[]) => Promise<{ rows: Row[] }>,
  laneId: string,
) =>
  (
    await query(
      `SELECT scope_kind, scope_key, revision::text, rules FROM usage_policy_revision
       WHERE lane_id = $1 ORDER BY scope_kind, scope_key, revision`,
      [laneId],
    )
  ).rows;

const limitOf = (rows: Row[], kind: string, key: string): string[] =>
  rows
    .filter((r) => r.scope_kind === kind && r.scope_key === key)
    .flatMap((r) => r.rules.map((rule) => rule.limitMicrousd));

test('live first: scripted setup adds its own policy and never touches the live one', async (t) => {
  const { operator, live, query } = await setup(t);
  const liveLane = await createLiveLane(live);
  const accountId = await createLivePayer(liveLane);
  const liveBefore = await policies(query, liveLane.laneId);

  const first = await ensureScriptedGameplayLane(operator, scriptedRoute);
  const second = await ensureScriptedGameplayLane(operator, scriptedRoute);
  assert.deepEqual(
    [first.created, second.created, second.laneId],
    [true, false, first.laneId],
  );

  assert.deepEqual(await policies(query, liveLane.laneId), liveBefore);
  const scripted = await policies(query, first.laneId);
  assert.deepEqual(limitOf(scripted, 'platform', 'platform'), [
    '1000000000',
    '1000000000',
  ]);
  assert.deepEqual(limitOf(scripted, 'account', accountId), ['20000000']);
  assert.deepEqual(
    limitOf(await policies(query, liveLane.laneId), 'account', accountId),
    ['0'],
    'the real allowance stays zero',
  );
  const lanes = await query(`SELECT mode FROM usage_lane WHERE id = $1`, [
    first.laneId,
  ]);
  assert.equal(lanes.rows[0].mode, 'synthetic_only');
});

test('scripted first: a payer created later receives its scripted policy once, and no policy is replaced', async (t) => {
  const { operator, live, query } = await setup(t);
  const scripted = await ensureScriptedGameplayLane(operator, scriptedRoute);
  const scriptedAtStart = await policies(query, scripted.laneId);
  assert.deepEqual(
    scriptedAtStart.map((r) => r.scope_kind),
    ['platform'],
  );

  const liveLane = await createLiveLane(live);
  const accountId = await createLivePayer(liveLane);
  await ensureScriptedPolicies(operator, scripted.laneId);
  await ensureScriptedPolicies(operator, scripted.laneId);
  assert.deepEqual(
    limitOf(await policies(query, scripted.laneId), 'account', accountId),
    ['20000000'],
  );
  assert.equal(
    (await query(`SELECT count(*)::int AS n FROM usage_account`)).rows[0].n,
    1,
    'one payer, no scripted duplicate',
  );

  // A later scripted allowance is an existing policy: setup must keep it.
  assert.equal(
    (
      await live({
        kind: 'publish_policy',
        laneId: scripted.laneId,
        scopeKind: 'account',
        scopeKey: accountId,
        expectedRevision: '1',
        rules: [
          {
            key: 'sponsored-lifetime',
            limitMicrousd: '7',
            window: { kind: 'lifetime' },
          },
        ],
      })
    ).status,
    'applied',
  );
  const before = await policies(query, scripted.laneId);
  await ensureScriptedPolicies(operator, scripted.laneId);
  assert.deepEqual(await policies(query, scripted.laneId), before);
  assert.deepEqual(
    limitOf(before, 'account', accountId).at(-1),
    '7',
    'the existing scripted policy is not overwritten',
  );
});

test('live bootstrap accepts a scripted lane and other payers, and refuses real conflicts', async (t) => {
  const { operator, live, p } = await setup(t);
  const user = randomUUID();
  const check = (who: string) =>
    withClient(p.urlOf(FX_OPERATOR), (client) =>
      assertCustodyReady(client, who),
    );
  await check(user);
  await ensureScriptedGameplayLane(operator, scriptedRoute);
  await check(user);

  const lane = await createLiveLane(live);
  await createLivePayer(lane, randomUUID());
  await check(user);
  await createLivePayer(lane, user);
  await check(user);
});
