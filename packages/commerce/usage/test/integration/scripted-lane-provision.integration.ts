// The development scripted-lane setup, run as the real infra functions against a real database:
// the scripted lane has its own simulated policy, a live lane's policy is never touched, and
// scripted-first and live-first setup give one payer one policy per lane.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  executeAdminCommand,
  type OperatorAuthority,
} from '../../src/admin.js';
import { canonicalDigest } from '../../src/schemas.js';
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
const live = createRequire(__filename)(
  join(__dirname, '../../../../../../infra/development/live-funding.mjs'),
) as {
  readLiveSetupState(
    client: { query: Operator['query'] },
    userId: string,
  ): Promise<unknown>;
  planLiveProvisioning(input: Record<string, unknown>): {
    ids: Record<string, string>;
    reusesAccount: boolean;
    initializesLane: boolean;
    commands: Array<Record<string, unknown>>;
  };
  LIVE_OPERATOR_ID: string;
  LIVE_OPERATOR_REASON: string;
  manifestOperatorAuthority(digests: string[]): OperatorAuthority;
  runManifest(
    execute: (command: never) => Promise<{ status: string }>,
    commands: unknown[],
  ): Promise<unknown>;
};
const { stampCommand } = createRequire(__filename)(
  join(__dirname, '../../../../../../infra/development/live-operator.mjs'),
) as {
  stampCommand(
    command: Record<string, unknown>,
    operatorId: string,
    reason: string,
  ): Record<string, unknown> & { commandId: string };
};
const {
  createSponsoredAccount,
  ensureScriptedGameplayLane,
  ensureScriptedPolicies,
} = createRequire(__filename)(
  join(__dirname, '../../../../../../infra/development/synthetic-funding.mjs'),
) as {
  ensureScriptedGameplayLane(
    operator: Operator,
    route: Record<string, string>,
  ): Promise<{ laneId: string; created: boolean }>;
  ensureScriptedPolicies(operator: Operator, laneId: string): Promise<void>;
  createSponsoredAccount(
    operator: Operator,
    account: { accountId: string; userId: string; laneId: string },
  ): Promise<void>;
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
  return { p, db, operator, live, query };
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

const liveRoute = {
  ...scriptedRoute,
  issuer: 'live-issuer',
  billingNamespace: 'live',
};
const PRICE = 'a'.repeat(64);

type Setup = Awaited<ReturnType<typeof setup>>;
type PlanOptions = {
  receipt?: Record<string, unknown>;
  route?: typeof liveRoute;
};

/** The real state read and plan of `provision-live`, without its file and prompt. */
async function planLive(
  ctx: Setup,
  email: string,
  userId: string,
  { receipt, route = liveRoute }: PlanOptions = {},
) {
  return live.planLiveProvisioning({
    state: await live.readLiveSetupState({ query: ctx.query }, userId),
    receipt,
    email,
    userId,
    route,
    priceDigest: PRICE,
    newId: randomUUID,
  });
}

/** The approved, protected run of a plan; `stopAfter` models an interruption. */
async function runPlan(
  ctx: Setup,
  plan: Awaited<ReturnType<typeof planLive>>,
  stopAfter = Infinity,
) {
  const stamped = plan.commands.map((command) =>
    stampCommand(command, live.LIVE_OPERATOR_ID, live.LIVE_OPERATOR_REASON),
  );
  const authority = live.manifestOperatorAuthority(
    stamped.map((command) => canonicalDigest(command as never)),
  );
  const results = (await live.runManifest(
    (command) => executeAdminCommand(ctx.db, authority, command),
    stamped.slice(0, stopAfter),
  )) as Array<{ result: { status: string } }>;
  return results.map((r) => r.result.status);
}

async function provisionLive(
  ctx: Setup,
  email: string,
  userId: string,
  options: PlanOptions & { stopAfter?: number } = {},
) {
  const plan = await planLive(ctx, email, userId, options);
  const statuses = await runPlan(ctx, plan, options.stopAfter);
  return {
    plan,
    statuses,
    receipt: { email, reusesAccount: plan.reusesAccount, ...plan.ids },
  };
}

const count = async (ctx: Awaited<ReturnType<typeof setup>>, table: string) =>
  (await ctx.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;

async function scriptedPayer(
  ctx: Awaited<ReturnType<typeof setup>>,
  userId: string,
) {
  const scripted = await ensureScriptedGameplayLane(
    ctx.operator,
    scriptedRoute,
  );
  const accountId = randomUUID();
  await createSponsoredAccount(ctx.operator, {
    accountId,
    userId,
    laneId: scripted.laneId,
  });
  return { ...scripted, accountId };
}

test('a scripted payer is reused by live setup, which adds only a zero live allowance', async (t) => {
  const ctx = await setup(t);
  const user = randomUUID();
  const scripted = await scriptedPayer(ctx, user);
  const scriptedBefore = await policies(ctx.query, scripted.laneId);

  const first = await provisionLive(ctx, 'a@example.com', user);
  assert.equal(first.plan.reusesAccount, true);
  assert.equal(first.plan.initializesLane, true);
  assert.equal(await count(ctx, 'usage_account'), 1, 'no duplicate payer');
  assert.equal(first.plan.ids.accountId, scripted.accountId);
  const liveLane = (
    await ctx.query(
      `SELECT id::text, mode::text FROM usage_lane WHERE transport = 'live'`,
    )
  ).rows[0]!;
  assert.equal(liveLane.mode, 'disabled');
  const liveRows = await policies(ctx.query, liveLane.id as string);
  assert.deepEqual(limitOf(liveRows, 'account', scripted.accountId), ['0']);
  assert.deepEqual(await policies(ctx.query, scripted.laneId), scriptedBefore);

  // The receipt replays exactly, and setup never changes what it already created.
  const replay = await provisionLive(ctx, 'a@example.com', user, {
    receipt: first.receipt,
  });
  assert.deepEqual(replay.plan.commands, first.plan.commands);
  assert.ok(replay.statuses.every((status) => status === 'sameCommand'));
  assert.deepEqual(await policies(ctx.query, liveLane.id as string), liveRows);
  assert.equal(await count(ctx, 'usage_account'), 1);
});

test('another user joins an existing live lane and nobody else changes', async (t) => {
  const ctx = await setup(t);
  const userA = randomUUID();
  const userB = randomUUID();
  const first = await provisionLive(ctx, 'a@example.com', userA);
  assert.equal(first.plan.reusesAccount, false);
  const lane = first.plan.ids.laneId!;
  // A later real allowance for user A is an existing policy and must survive.
  assert.equal(
    (
      await ctx.live({
        kind: 'publish_policy',
        laneId: lane,
        scopeKind: 'account',
        scopeKey: first.plan.ids.accountId,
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
  const before = await policies(ctx.query, lane);

  const second = await provisionLive(ctx, 'b@example.com', userB, {
    receipt: first.receipt,
  });
  assert.equal(second.plan.initializesLane, false);
  assert.deepEqual(
    second.plan.commands.map((c) => c.kind),
    ['create_account', 'control_account', 'publish_policy'],
    'no lane, no platform policy, only the new payer',
  );
  assert.equal(await count(ctx, 'usage_account'), 2);
  const after = await policies(ctx.query, lane);
  assert.deepEqual(
    after.filter((r) => r.scope_key !== second.plan.ids.accountId),
    before,
    'user A and the lane keep every policy revision',
  );
  assert.deepEqual(limitOf(after, 'account', second.plan.ids.accountId!), [
    '0',
  ]);

  // Repeating user B's setup changes nothing, and user A's replay still works.
  const again = await provisionLive(ctx, 'b@example.com', userB);
  assert.deepEqual(again.plan.commands, []);
  assert.deepEqual(await policies(ctx.query, lane), after);
  assert.equal(await count(ctx, 'usage_account'), 2);
});

test('live setup refuses a disabled or ambiguous payer', async (t) => {
  const ctx = await setup(t);
  const user = randomUUID();
  const scripted = await scriptedPayer(ctx, user);
  await ctx.live({
    kind: 'control_account',
    accountId: scripted.accountId,
    laneId: scripted.laneId,
    expectedRevision: '2',
    enabled: false,
  });
  await assert.rejects(provisionLive(ctx, 'a@example.com', user), /disabled/);
  assert.equal(await count(ctx, 'usage_lane'), 1, 'nothing was created');

  await ctx.live({
    kind: 'create_account',
    commandId: randomUUID(),
    accountKey: `acct-${randomUUID()}`,
    ownerUserId: user,
    laneId: scripted.laneId,
  });
  await assert.rejects(
    provisionLive(ctx, 'a@example.com', user),
    /multiple Usage accounts/,
  );
});

test('live setup refuses a live lane that does not match the configured route', async (t) => {
  const ctx = await setup(t);
  await provisionLive(ctx, 'a@example.com', randomUUID());
  await assert.rejects(
    provisionLive(ctx, 'b@example.com', randomUUID(), {
      route: { ...liveRoute, issuer: 'someone-else' },
    }),
    /does not match the configured route/,
  );
  assert.equal(await count(ctx, 'usage_account'), 1, 'nothing was created');
});

test('an interrupted first bootstrap resumes from its approved receipt after the lane was created', async (t) => {
  const ctx = await setup(t);
  const user = randomUUID();
  const interrupted = await provisionLive(ctx, 'a@example.com', user, {
    stopAfter: 1,
  });
  assert.equal(await count(ctx, 'usage_account'), 0);
  const resumed = await provisionLive(ctx, 'a@example.com', user, {
    receipt: interrupted.receipt,
  });
  assert.deepEqual(resumed.statuses, [
    'sameCommand',
    'applied',
    'applied',
    'applied',
    'applied',
    'applied',
  ]);
  const lane = (
    await ctx.query(
      `SELECT mode::text, jsonb_array_length(route_approvals)::int AS routes
       FROM usage_lane WHERE transport = 'live'`,
    )
  ).rows[0]!;
  assert.deepEqual([lane.mode, lane.routes], ['disabled', 1]);
});

test('an interrupted first bootstrap resumes after its payer was created disabled; other disabled payers stay refused', async (t) => {
  const ctx = await setup(t);
  const user = randomUUID();
  const interrupted = await provisionLive(ctx, 'a@example.com', user, {
    stopAfter: 4,
  });
  assert.equal(
    (await ctx.query(`SELECT enabled FROM usage_account`)).rows[0]!.enabled,
    false,
  );
  const resumed = await provisionLive(ctx, 'a@example.com', user, {
    receipt: interrupted.receipt,
  });
  assert.deepEqual(resumed.statuses.slice(0, 4), Array(4).fill('sameCommand'));
  assert.equal(
    (await ctx.query(`SELECT enabled FROM usage_account`)).rows[0]!.enabled,
    true,
  );
  // A new enrollment still refuses a disabled payer it did not create.
  const stranger = randomUUID();
  await ctx.live({
    kind: 'create_account',
    commandId: randomUUID(),
    accountKey: `acct-${randomUUID()}`,
    ownerUserId: stranger,
    laneId: resumed.plan.ids.laneId,
  });
  await assert.rejects(
    provisionLive(ctx, 's@example.com', stranger),
    /disabled/,
  );
});

test('repeating a completed setup neither replenishes, re-enables nor overwrites', async (t) => {
  const ctx = await setup(t);
  const user = randomUUID();
  const first = await provisionLive(ctx, 'a@example.com', user);
  const { laneId, accountId } = first.plan.ids;
  const changed = await ctx.live({
    kind: 'publish_policy',
    laneId,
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
  });
  assert.equal(changed.status, 'applied');
  const disabled = await ctx.live({
    kind: 'control_account',
    accountId,
    laneId,
    expectedRevision: '2',
    enabled: false,
  });
  assert.equal(disabled.status, 'applied');
  const before = await policies(ctx.query, laneId!);

  const again = await provisionLive(ctx, 'a@example.com', user, {
    receipt: first.receipt,
  });
  assert.ok(again.statuses.every((status) => status === 'sameCommand'));
  assert.deepEqual(await policies(ctx.query, laneId!), before);
  assert.equal(
    (await ctx.query(`SELECT enabled FROM usage_account`)).rows[0]!.enabled,
    false,
    'the replay does not enable what the operator disabled',
  );
});

test('two enrollments racing for one user create one payer', async (t) => {
  const ctx = await setup(t);
  await provisionLive(ctx, 'a@example.com', randomUUID());
  const user = randomUUID();
  const one = await planLive(ctx, 'b@example.com', user);
  const two = await planLive(ctx, 'b@example.com', user);
  const results = await Promise.allSettled([
    runPlan(ctx, one),
    runPlan(ctx, two),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [
    'fulfilled',
    'rejected',
  ]);
  assert.equal(
    (
      await ctx.query(
        `SELECT count(*)::int AS n FROM usage_account WHERE owner_user_id = $1`,
        [user],
      )
    ).rows[0]!.n,
    1,
  );
});
