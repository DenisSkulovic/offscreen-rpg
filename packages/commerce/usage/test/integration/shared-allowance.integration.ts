// Native proof that money is bounded per platform and account, shared across stories.
// Disposable PostgreSQL 18, synthetic test-owned authority; serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { executeAdminCommand, policyDigest } from '../../src/admin.js';
import { claimPermit } from '../../src/dispatch.js';
import {
  canonicalDigest,
  type Admission,
  type MoneyRule,
  type ScopeRevision,
} from '../../src/schemas.js';
import {
  authorizeDispatch,
  bindRun,
  checkCombinedAffordability,
  closeOperation,
  discoverMonetaryPolicy,
  financeTransaction,
  inspectOperation,
  observeAttempt,
  openOperation,
  releaseReserved,
  reserveAttempt,
  type FinanceLock,
  type RuleProposal,
  type RunRef,
  type TrustedContext,
} from '../../src/composition/index.js';
import {
  admissionFor,
  attemptInputs,
  AUTH,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  FakeSender,
  LIFETIME,
  observationFor,
  operatorAuthority,
  ROUTE,
  setupWorld,
  sha,
  type World,
} from '../fixtures/authority.js';
import {
  createCompositionRole,
  COMPOSITION_RUNTIME,
  type CompositionRole,
} from '../fixtures/composition-role.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_OWNER,
  MIGRATOR,
  provision,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

const RUN: RunRef = {
  namespace: 'dur-fixture',
  workflowId: 'workflow-1',
  runId: 'run-1',
};

let admin: FixtureAdmin;
let p: Profile;
let role: CompositionRole;
let comp: ReturnType<typeof createDatabase>;
let op: Database['db'];
let w: World;
const auth = createAuthority();

before(async () => {
  admin = await connectAdmin();
  p = await provision(admin, 'dev');
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  role = await createCompositionRole(p);
  comp = createDatabase(
    readDatabaseConfig({ DATABASE_URL: role.url, DB_POOL_MAX: '4' }),
    () => {},
  );
  op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  w = await setupWorld(p, op, {
    platformLifetime: '500000000',
    accountLifetime: '1000000',
  });
  for (const story of ['story-a', 'story-b', 'story-old', 'story-capped']) {
    await withClient(p.urlOf(FX_OWNER), (c) =>
      c.query(`INSERT INTO ${AUTH}.resource_root VALUES ($1, $2, true, 1, 0)`, [
        story,
        w.beneficiaryUserId,
      ]),
    );
  }
});

after(async () => {
  await comp?.close();
  await p?.cleanup();
  await role?.drop(admin.client);
  await admin?.close();
});

async function composed<T>(
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(comp.db, body);
  assert.equal(result.status, 'committed', JSON.stringify(result));
  return (result as { value: T }).value;
}

const query = <T>(text: string, values: unknown[] = []) =>
  withClient(
    p.urlOf(MIGRATOR),
    async (c) => (await c.query(text, values)).rows as T[],
  );

const discover = (storyId: string | null, accountId = w.accountId) =>
  composed((tx, fin) =>
    discoverMonetaryPolicy(tx, fin, { accountId, laneId: w.laneId, storyId }),
  );

async function scopeRevisions(storyId: string): Promise<ScopeRevision[]> {
  const found = await discover(storyId);
  assert.equal(found.status, 'discovered', JSON.stringify(found));
  assert.ok(found.status === 'discovered');
  return [...found.scopeRevisions];
}

async function admission(
  storyId: string,
  taskId: string,
  cap: string,
): Promise<Admission> {
  return admissionFor(w, taskId, cap, {
    storyId,
    scopeRevisions: await scopeRevisions(storyId),
  });
}

const open = (adm: Admission, context: TrustedContext = auth) =>
  composed((tx, fin) => openOperation(tx, fin, context, adm));

async function openedId(adm: Admission): Promise<string> {
  const result = await open(adm);
  assert.equal(result.status, 'opened', JSON.stringify(result));
  return (result as { operationId: string }).operationId;
}

const proposal = (purpose: string, capMicrousd: bigint): RuleProposal => ({
  capability: 'chat',
  routeId: ROUTE.routeId,
  providerId: ROUTE.providerId,
  modelId: ROUTE.modelId,
  purpose,
  capMicrousd,
});

async function affordable(
  proposals: RuleProposal[],
  storyId = 'story-a',
): Promise<string> {
  const revisions = await scopeRevisions(storyId);
  const result = await composed((tx, fin) =>
    checkCombinedAffordability(
      tx,
      fin,
      {
        accountId: w.accountId,
        laneId: w.laneId,
        storyId,
        scopeRevisions: revisions,
      },
      proposals,
      'scripted',
    ),
  );
  return result.status === 'affordable' ? 'affordable' : result.reason;
}

async function publishAccount(rules: MoneyRule[]): Promise<void> {
  const [latest] = await query<{ revision: string }>(
    `SELECT max(revision)::text AS revision FROM usage_policy_revision WHERE scope_kind = 'account' AND scope_key = $1`,
    [w.accountId],
  );
  const result = await executeAdminCommand(op, operatorAuthority, {
    kind: 'publish_policy',
    commandId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'fixture',
    evidenceDigest: sha(randomUUID()),
    laneId: w.laneId,
    scopeKind: 'account',
    scopeKey: w.accountId,
    expectedRevision: latest!.revision,
    rules,
  });
  assert.equal(result.status, 'applied', JSON.stringify(result));
}

test('two stories draw on one account allowance without story policy rows', async () => {
  await openedId(await admission('story-a', 'shared-a', '600000'));
  assert.deepEqual(
    await open(await admission('story-b', 'shared-b', '400001')),
    { status: 'denied', reason: 'rule_headroom' },
  );
  // Exactly the remaining headroom opens.
  await openedId(await admission('story-b', 'shared-b-exact', '400000'));
  assert.deepEqual(
    await query(
      `SELECT count(*)::int AS n FROM usage_policy_revision WHERE scope_kind = 'story'`,
    ),
    [{ n: 0 }],
  );
});

test('a rule counts the matching caps only; a shared rule counts both; held and settled stay counted', async () => {
  // 1_000_000 is held by the two operations above; leave 500_000 of shared headroom.
  await publishAccount([
    LIFETIME('a-life', '1500000'),
    {
      key: 'openings',
      limitMicrousd: '200000',
      window: { kind: 'lifetime' },
      selector: { purpose: 'opening' },
    },
  ]);
  const pair = (initialization: bigint, opening: bigint) => [
    proposal('initialization', initialization),
    proposal('opening', opening),
  ];
  assert.equal(await affordable(pair(300000n, 200000n)), 'affordable');
  // The purpose rule ignores the initialization cap and refuses one above its limit.
  assert.equal(await affordable(pair(299999n, 200001n)), 'rule_headroom');
  // The shared rule sums both caps: exact passes, one micro-USD more refuses.
  assert.equal(await affordable(pair(300001n, 200000n)), 'rule_headroom');
  assert.equal(await affordable([]), 'invalid_input');
  assert.equal(
    await affordable([...pair(1n, 1n), proposal('continuation', 1n)]),
    'invalid_input',
  );

  // Settle 100_000 on a new envelope and close it: settled expense remains counted.
  const adm = await admission('story-a', 'settle', '100000');
  const operationId = await openedId(adm);
  const settled = await dispatched(adm, operationId, '100000');
  await settle(settled);
  await close(adm, operationId);
  assert.equal(await affordable(pair(200000n, 200000n)), 'affordable');
  assert.equal(await affordable(pair(200001n, 200000n)), 'rule_headroom');
  await publishAccount([
    LIFETIME('a-life', '400000000'),
    {
      key: 'openings',
      limitMicrousd: '200000000',
      window: { kind: 'lifetime' },
      selector: { purpose: 'opening' },
    },
  ]);
});

async function reserved(adm: Admission, operationId: string, bound: string) {
  await composed((tx, fin) => bindRun(tx, fin, operationId, RUN));
  const inputs = attemptInputs(adm, operationId, 1, bound);
  const result = await composed((tx, fin) =>
    reserveAttempt(
      tx,
      fin,
      echoing,
      RUN,
      operationId,
      inputs.binding,
      inputs.quote,
    ),
  );
  assert.equal(result.status, 'reserved', JSON.stringify(result));
  return {
    inputs,
    attemptId: (result as { attemptId: string }).attemptId,
  };
}

const authorize = (
  attempt: Awaited<ReturnType<typeof reserved>>,
  context: TrustedContext,
) =>
  composed((tx, fin) =>
    authorizeDispatch(
      tx,
      fin,
      context,
      RUN,
      attempt.attemptId,
      attempt.inputs.binding,
      attempt.inputs.deadline,
    ),
  );

async function dispatched(adm: Admission, operationId: string, bound: string) {
  const attempt = await reserved(adm, operationId, bound);
  await send(attempt);
  return attempt;
}

async function send(attempt: Awaited<ReturnType<typeof reserved>>) {
  const result = await authorize(attempt, echoing);
  assert.equal(result.status, 'dispatchCommitted', JSON.stringify(result));
  const signal = new AbortController().signal;
  const claim = claimPermit(
    (result as Extract<typeof result, { status: 'dispatchCommitted' }>).pending,
    signal,
  );
  assert.equal(claim.status, 'authorized');
  new FakeSender().send(
    (claim as Extract<typeof claim, { status: 'authorized' }>).permit,
    attempt.inputs.binding,
    signal,
    attempt.inputs.wire,
  );
}

async function settle(attempt: Awaited<ReturnType<typeof reserved>>) {
  const result = await composed((tx, fin) =>
    observeAttempt(
      tx,
      fin,
      evidenceSource,
      RUN,
      attempt.attemptId,
      correlationOf(attempt.inputs.binding),
      observationFor(attempt.inputs.binding, {
        amount: '0.100000',
        effectId: `eff-${attempt.attemptId}`,
      }),
    ),
  );
  assert.equal(result.status, 'applied', JSON.stringify(result));
}

const close = (adm: Admission, operationId: string) =>
  composed((tx, fin) =>
    closeOperation(
      tx,
      fin,
      {
        executionInvocationId: adm.executionInvocationId,
        expectedBindingDigest: canonicalDigest({
          executionInvocationId: adm.executionInvocationId,
        }),
      },
      operationId,
      'fixture',
    ),
  );

/** An authority that agrees with whatever vector the stored operation holds. */
const echoing: TrustedContext = {
  async checkCurrentAdmission(tx, adm, binding) {
    const answer = await auth.checkCurrentAdmission(tx, adm, binding);
    return answer.ok
      ? {
          ok: true,
          current: {
            ...(answer.current as object),
            scopeRevisions: adm.scopeRevisions,
          },
        }
      : answer;
  },
};

/** Rewrites an operation into the three-scope form the earlier contract stored. */
async function makeHistorical(adm: Admission, operationId: string) {
  const vector: ScopeRevision[] = [
    ...adm.scopeRevisions,
    {
      scopeKind: 'story',
      scopeKey: adm.storyId!,
      revision: '1',
      digest: policyDigest('story', adm.storyId!, 1n, []),
    },
  ];
  const old = {
    ...adm,
    scopeRevisions: vector,
    expiresAt: new Date(adm.expiresAt).toISOString(),
  };
  await query(
    `UPDATE usage_operation SET scope_revisions = $2::jsonb, admission_digest = $3 WHERE id = $1`,
    [operationId, JSON.stringify(vector), canonicalDigest(old)],
  );
  return old;
}

test('a three-scope operation stays recoverable but gains no reservation or dispatch', async () => {
  const make = async (taskId: string) => {
    const adm = await admission('story-old', taskId, '500000');
    const operationId = await openedId(adm);
    return { adm, operationId };
  };

  const held = await make('old-held');
  const attempt = await reserved(held.adm, held.operationId, '100000');
  const old = await makeHistorical(held.adm, held.operationId);
  // Exact replay of the stored admission is still recognised.
  assert.equal((await open(old, echoing)).status, 'sameOperation');
  assert.deepEqual(await authorize(attempt, echoing), {
    status: 'denied',
    reason: 'unexpected_scope',
  });
  const more = attemptInputs(old, held.operationId, 2, '100000');
  assert.deepEqual(
    await composed((tx, fin) =>
      reserveAttempt(
        tx,
        fin,
        echoing,
        RUN,
        held.operationId,
        more.binding,
        more.quote,
      ),
    ),
    { status: 'denied', reason: 'unexpected_scope' },
  );
  const released = await composed((tx, fin) =>
    releaseReserved(tx, fin, RUN, attempt.attemptId, 'fixture'),
  );
  assert.equal(released.status, 'released', JSON.stringify(released));
  assert.equal((await close(old, held.operationId)).status, 'closed');

  // A dispatch committed under the earlier contract still settles and inspects.
  const sent = await make('old-sent');
  const inFlight = await dispatched(sent.adm, sent.operationId, '100000');
  const oldSent = await makeHistorical(sent.adm, sent.operationId);
  await settle(inFlight);
  assert.equal((await close(oldSent, sent.operationId)).status, 'closed');
  const inspected = await composed((tx, fin) =>
    inspectOperation(
      tx,
      fin,
      { by: 'id', operationId: sent.operationId },
      {
        actorId: w.actorId,
        accountId: w.accountId,
        purpose: oldSent.purpose,
      },
    ),
  );
  assert.equal(inspected?.totals.settledMicrousd.toString(), '100000');
  assert.equal(inspected?.totals.pendingMicrousd.toString(), '0');
});

test('a story policy that still holds rules refuses new funding for that story only', async () => {
  const seed = (storyId: string, rules: MoneyRule[]) =>
    query(
      `INSERT INTO usage_policy_revision (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       VALUES ($5, 'story', $1, 1, $2::jsonb, $3, 'operator-1', $4, now())`,
      [
        storyId,
        JSON.stringify(rules),
        policyDigest('story', storyId, 1n, rules),
        sha(storyId),
        w.laneId,
      ],
    );
  await seed('story-capped', [LIFETIME('s-life', '5')]);
  await seed('story-old', []);
  assert.deepEqual(await discover('story-capped'), {
    status: 'denied',
    reason: 'story_policy_cutover',
  });
  const adm = await admission('story-a', 'capped', '1');
  assert.deepEqual(await open({ ...adm, storyId: 'story-capped' }), {
    status: 'denied',
    reason: 'story_policy_cutover',
  });
  // An explicitly empty historical policy never bound anything.
  await openedId(await admission('story-old', 'empty-history', '1'));

  // Only each lane's latest revision counts: a limit that was later cleared is gone, and a
  // limit retained in any other lane still binds.
  const otherLane = randomUUID();
  await query(
    `INSERT INTO usage_lane (id, issuer, billing_namespace, transport, mode, revision,
       last_resume_revision, route_approvals, changed_at)
     VALUES ($1::uuid, 'other', 'other', 'live', 'disabled', 1, 0, '[]'::jsonb, now())`,
    [otherLane],
  );
  const revise = (
    lane: string,
    storyId: string,
    revision: number,
    rules: MoneyRule[],
  ) =>
    query(
      `INSERT INTO usage_policy_revision (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       VALUES ($1, 'story', $2, $3, $4::jsonb, $5, 'operator-1', $6, now())`,
      [
        lane,
        storyId,
        revision,
        JSON.stringify(rules),
        policyDigest('story', storyId, BigInt(revision), rules),
        sha(`${lane}:${storyId}:${revision}`),
      ],
    );
  await revise(w.laneId, 'story-cleared', 1, [LIFETIME('s-life', '5')]);
  await revise(w.laneId, 'story-cleared', 2, []);
  assert.equal((await discover('story-cleared')).status, 'discovered');
  await revise(w.laneId, 'story-elsewhere', 1, []);
  await revise(otherLane, 'story-elsewhere', 2, [LIFETIME('s-life', '5')]);
  assert.deepEqual(await discover('story-elsewhere'), {
    status: 'denied',
    reason: 'story_policy_cutover',
  });
});

test('the composing role can write no policy or operator record', async () => {
  assert.deepEqual(
    await query(
      `SELECT t, v FROM unnest(ARRAY['usage_policy_revision', 'usage_admin_action', 'usage_lane']) t,
         unnest(ARRAY['INSERT', 'UPDATE', 'DELETE']) v
       WHERE has_table_privilege($1, t, v) OR (v <> 'DELETE' AND has_any_column_privilege($1, t, v))`,
      [COMPOSITION_RUNTIME],
    ),
    [],
  );
});

test('an over-committed story row does not block lane resume', async () => {
  // Spend on story-capped exceeds the seeded five micro-USD story rule.
  await query(
    `UPDATE usage_operation SET story_id = 'story-capped' WHERE story_id = 'story-b'`,
  );
  const [lane] = await query<{ revision: string }>(
    `SELECT revision::text FROM usage_lane WHERE id = $1`,
    [w.laneId],
  );
  const result = await executeAdminCommand(op, operatorAuthority, {
    kind: 'resume_lane',
    commandId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'fixture',
    evidenceDigest: sha(randomUUID()),
    laneId: w.laneId,
    expectedRevision: lane!.revision,
  });
  assert.equal(result.status, 'applied', JSON.stringify(result));
});

test('a recorded story publication still replays; a new one is refused', async () => {
  const command = {
    kind: 'publish_policy',
    commandId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'fixture',
    evidenceDigest: sha('story-replay'),
    laneId: w.laneId,
    scopeKind: 'story',
    scopeKey: 'story-replayed',
    expectedRevision: '0',
    rules: [],
  };
  assert.deepEqual(await executeAdminCommand(op, operatorAuthority, command), {
    status: 'denied',
    reason: 'story_policy_retired',
  });
  // The record the earlier contract wrote for this exact command.
  await query(
    `INSERT INTO usage_policy_revision (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
     VALUES ($3, 'story', 'story-replayed', 1, '[]', $1, 'operator-1', $2, now())`,
    [
      policyDigest('story', 'story-replayed', 1n, []),
      command.evidenceDigest,
      w.laneId,
    ],
  );
  await query(
    `INSERT INTO usage_admin_action (id, kind, operator_id, command_digest, evidence_digest, resolution_evidence, reason, created_at,
       lane_id, scope_kind, scope_key, expected_revision, result_revision)
     VALUES ($1, 'publish_policy', 'operator-1', $2, $3, '{}', 'fixture', now(), $4, 'story', 'story-replayed', 0, 1)`,
    [
      command.commandId,
      canonicalDigest(command),
      command.evidenceDigest,
      w.laneId,
    ],
  );
  const replay = await executeAdminCommand(op, operatorAuthority, command);
  assert.equal(replay.status, 'sameCommand', JSON.stringify(replay));
});

test('a permit never outlives a fixed window of an applicable rule', async () => {
  // An anchored window that ends two seconds from now, inside the five second ceiling.
  const [clock] = await query<{ anchor: string; end: string }>(
    `SELECT to_char((now() - interval '3598 seconds') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS anchor,
            to_char((date_trunc('second', now() - interval '3598 seconds') + interval '3600 seconds') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end`,
  );
  const adm0 = await admission('story-a', 'window-before', '100000');
  await publishAccount([
    LIFETIME('a-life', '400000000'),
    {
      key: 'openings',
      limitMicrousd: '200000000',
      window: { kind: 'lifetime' },
      selector: { purpose: 'opening' },
    },
    {
      key: 'hourly',
      limitMicrousd: '400000000',
      window: {
        kind: 'anchored_duration',
        durationSeconds: 3600,
        anchor: clock!.anchor,
      },
    },
  ]);
  const adm = { ...adm0, scopeRevisions: await scopeRevisions('story-a') };
  const operationId = await openedId(adm);
  const attempt = await reserved(adm, operationId, '100000');
  assert.equal((await authorize(attempt, echoing)).status, 'dispatchCommitted');
  const [stored] = await query<{ within: boolean }>(
    `SELECT permit_expires_at <= $2::timestamptz AS within FROM usage_attempt WHERE id = $1`,
    [attempt.attemptId, clock!.end],
  );
  assert.deepEqual(stored, { within: true });
  // Settle, so no unresolved effect stays on the shared lane.
  await settle(attempt);
  await close(adm, operationId);
});

test('a stored policy whose digest does not match its rules refuses', async () => {
  const account = randomUUID();
  await query(
    `INSERT INTO usage_policy_revision (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
     VALUES ($4, 'account', $1, 1, $2::jsonb, $3, 'operator-1', $3, now())`,
    [
      account,
      JSON.stringify([LIFETIME('a-life', '1')]),
      sha('not-the-rules'),
      w.laneId,
    ],
  );
  assert.deepEqual(await discover('story-a', account), {
    status: 'denied',
    reason: 'policy_drift',
  });
});

// Last: it removes the published policies of this disposable database.
test('a missing platform or account policy refuses discovery and open', async () => {
  // An account that never had a policy; the platform policy exists.
  assert.deepEqual(await discover('story-a', randomUUID()), {
    status: 'denied',
    reason: 'snapshot_missing',
  });
  const adm = await admission('story-a', 'missing', '1');
  const forget = async (kind: 'platform' | 'account') => {
    await query(`DELETE FROM usage_admin_action WHERE scope_kind = $1`, [kind]);
    await query(`DELETE FROM usage_policy_revision WHERE scope_kind = $1`, [
      kind,
    ]);
  };
  await forget('platform');
  assert.deepEqual(await discover('story-a'), {
    status: 'denied',
    reason: 'snapshot_missing',
  });
  // The authority agrees with the admission, so Usage itself must refuse.
  assert.deepEqual(await open(adm, echoing), {
    status: 'denied',
    reason: 'snapshot_missing',
  });
});
