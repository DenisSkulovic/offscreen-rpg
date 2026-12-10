// Native proof for local account administration under its own login (ADM-D01 N01-N03).
// Disposable owned PostgreSQL 17/18; serial, and the tests build on each other's state.
// No provider network, SDK or credential.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { sql } from 'drizzle-orm';
import {
  createAccountAdministration,
  type AccountAdministration,
  type AdministrationGrant,
  type SetAccountAllowanceRequest,
} from '../../src/account-administration.js';
import {
  executeAdminCommand,
  publishPolicyInTransaction,
} from '../../src/admin.js';
import { latestPolicy, sampleNow } from '../../src/db/queries.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import { openOperation, reserveAttempt } from '../../src/operations.js';
import {
  adminCommandSchema,
  canonicalDigest,
  type ScopeRevision,
} from '../../src/schemas.js';
import { runTransaction } from '../../src/composition/finance.js';
import { observeAttempt } from '../../src/settlement.js';
import {
  ALLOWANCE_ROLE,
  createAllowanceRole,
  type AllowanceRole,
} from '../fixtures/allowance-role.js';
import {
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  LIFETIME,
  observationFor,
  OPERATOR_ID,
  operatorAuthority,
  setupWorld,
  sha,
  type AttemptInputs,
  type ObservationOptions,
  type World,
} from '../fixtures/authority.js';
import { CommitFaultProxy } from '../fixtures/commit-proxy.js';
import { grantedColumns } from '../fixtures/grant-file.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  MIGRATOR,
  provision,
  RUNTIME,
  urlFor,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ACTOR = 'staff-user';
const OTHER_ACTOR = 'other-staff-user';
const TARGET = 'user-1';
const MAX = 9223372036854775807n;

let admin: FixtureAdmin;
let p: Profile;
let role: AllowanceRole;
let allowance: Database;
let rt: Database['db'];
let op: Database['db'];
let w: World;
/** The lane administration selects: the scripted lane until a live one exists. */
let selectedLane: string;
const authority = createAuthority();
let attempt: { id: string; inputs: AttemptInputs };

const grants = (expiresAt?: string): AdministrationGrant[] =>
  [ACTOR, OTHER_ACTOR].flatMap((actorUserId) =>
    (
      ['control.enter', 'account.usage.read', 'account.allowance.set'] as const
    ).map((action) => ({
      designationId: randomUUID(),
      actorUserId,
      action,
      resourceUserId: action === 'control.enter' ? null : TARGET,
      environment: ENVIRONMENT,
      purpose: 'local-development-administration' as const,
      expiresAt: expiresAt ?? new Date(Date.now() + 3_600_000).toISOString(),
    })),
  );

const openAllowance = (url: string, max: number) =>
  createDatabase(
    readDatabaseConfig({
      DATABASE_URL: url,
      DB_POOL_MAX: String(max),
      DB_STATEMENT_TIMEOUT_MS: '5000',
      DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
    }),
    () => {},
  );

const administration = (
  list = grants(),
  database = allowance,
): AccountAdministration =>
  createAccountAdministration(database.db, {
    environment: ENVIRONMENT,
    grants: list,
  });

const asMigrator = <T = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
) =>
  withClient(
    p.urlOf(MIGRATOR),
    async (c) => (await c.query(text, values)).rows as T[],
  );
const superuserUrl = () => urlFor(p.admin, 'postgres', p.admin.password, p.db);

/** Latest revision of one scope in one lane; revision '0' when none exists. */
async function policy(
  kind: 'platform' | 'account',
  key: string,
  laneId = selectedLane,
) {
  const [row] = await asMigrator<{
    revision: string;
    digest: string;
    rules: unknown;
  }>(
    `SELECT revision::text, digest, rules FROM usage_policy_revision
      WHERE lane_id = $3 AND scope_kind = $1 AND scope_key = $2
      ORDER BY usage_policy_revision.revision DESC LIMIT 1`,
    [kind, key, laneId],
  );
  return row ?? { revision: '0', digest: '', rules: [] };
}

async function command(
  limitMicrousd: string,
  laneId = selectedLane,
): Promise<SetAccountAllowanceRequest> {
  return {
    actorId: ACTOR,
    targetUserId: TARGET,
    accountId: w.accountId,
    commandId: randomUUID(),
    expectedRevision: (await policy('account', w.accountId, laneId)).revision,
    limitMicrousd,
    reason: 'native fixture',
    auditId: randomUUID(),
    laneId,
  };
}

/** Every financial fact an allowance change must leave alone, as stored. */
const untouched = () =>
  asMigrator(
    `SELECT (SELECT json_agg(l ORDER BY l.id) FROM usage_lane l) AS lanes,
            (SELECT json_agg(a ORDER BY a.id) FROM usage_account a) AS accounts,
            (SELECT json_agg(o ORDER BY o.id) FROM usage_operation o) AS operations,
            (SELECT json_agg(t ORDER BY t.id) FROM usage_attempt t) AS attempts,
            (SELECT json_agg(b ORDER BY b.id) FROM usage_observation b) AS observations,
            (SELECT json_agg(p ORDER BY p.lane_id, p.revision)
               FROM usage_policy_revision p WHERE p.scope_kind = 'platform') AS platform`,
  );

async function ledger() {
  const [row] = await asMigrator<{ policies: number; actions: number }>(
    `SELECT (SELECT count(*)::int FROM usage_policy_revision) AS policies,
            (SELECT count(*)::int FROM usage_admin_action) AS actions`,
  );
  return row!;
}

async function admissionNow(taskId: string) {
  const vector: ScopeRevision[] = [];
  for (const [kind, key] of [
    ['platform', 'platform'],
    ['account', w.accountId],
  ] as const) {
    const { revision, digest } = await policy(kind, key);
    vector.push({ scopeKind: kind, scopeKey: key, revision, digest });
  }
  return admissionFor(w, taskId, '500000', { scopeRevisions: vector });
}

const observe = (o: ObservationOptions) =>
  observeAttempt(
    rt,
    evidenceSource,
    attempt.id,
    correlationOf(attempt.inputs.binding),
    observationFor(attempt.inputs.binding, o),
  );

/** The SQLSTATE of a statement run under the allowance login. */
async function refusedCode(text: string): Promise<string | undefined> {
  try {
    await allowance.db.execute(sql.raw(text));
  } catch (error) {
    const failure = error as { code?: string; cause?: { code?: string } };
    return failure.cause?.code ?? failure.code;
  }
  assert.fail(`allowed: ${text}`);
}

before(async () => {
  admin = await connectAdmin();
  p = await provision(admin, 'dev');
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  role = await createAllowanceRole(p);
  allowance = openAllowance(role.url, 2);
  rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  w = await setupWorld(p, op, {
    platformLifetime: '500000000',
    accountLifetime: '50000000',
  });
  selectedLane = w.laneId;

  // One committed, unsettled attempt exists before any allowance change.
  const admission = admissionFor(w, 'first', '500000');
  const opened = await openOperation(rt, authority, admission);
  assert.equal(opened.status, 'opened', JSON.stringify(opened));
  const operationId = (opened as { operationId: string }).operationId;
  const inputs = attemptInputs(admission, operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    authority,
    operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
  attempt = { id: (reserved as { attemptId: string }).attemptId, inputs };
  const authorized = await authorizeDispatch(
    rt,
    authority,
    attempt.id,
    inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
});

after(async () => {
  await allowance?.close();
  await p?.cleanup();
  await role?.drop(admin.client);
  await admin?.close();
});

test('N01 the login holds exactly the grant file, and nothing table-wide', async () => {
  await withClient(superuserUrl(), async (c) => {
    const columns = await c.query<{
      table_name: string;
      column_name: string;
      sel: boolean;
      ins: boolean;
      upd: boolean;
      grantable: boolean;
    }>(
      `SELECT t.relname AS table_name, a.attname AS column_name,
          has_column_privilege($1, t.oid, a.attnum, 'SELECT') AS sel,
          has_column_privilege($1, t.oid, a.attnum, 'INSERT') AS ins,
          has_column_privilege($1, t.oid, a.attnum, 'UPDATE') AS upd,
          has_column_privilege($1, t.oid, a.attnum,
            'SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION') AS grantable
        FROM pg_class t
        JOIN pg_namespace n ON n.oid = t.relnamespace
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE t.relkind IN ('r', 'v', 'm', 'p', 'f')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND has_schema_privilege($1, n.oid, 'USAGE')`,
      [ALLOWANCE_ROLE],
    );
    for (const [flag, verb] of [
      ['sel', 'SELECT'],
      ['ins', 'INSERT'],
    ] as const) {
      const held = columns.rows
        .filter((row) => row[flag])
        .map((row) => `${row.table_name}.${row.column_name}`);
      const wanted = [...grantedColumns(verb)].flatMap(([table, names]) =>
        names.map((name) => `${table}.${name}`),
      );
      assert.deepEqual(held.sort(), wanted.sort(), verb);
    }
    assert.ok(!columns.rows.some((row) => row.upd || row.grantable));

    const tableWide = await c.query(
      `SELECT t.relname FROM pg_class t JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE t.relkind IN ('r', 'v', 'm', 'p', 'f')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND has_schema_privilege($1, n.oid, 'USAGE')
          AND has_table_privilege($1, t.oid,
            'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')`,
      [ALLOWANCE_ROLE],
    );
    assert.deepEqual(tableWide.rows, []);

    const facts = (
      await c.query(
        `SELECT r.rolinherit, r.rolsuper, r.rolcreatedb, r.rolcreaterole,
            r.rolreplication, r.rolbypassrls, r.rolconnlimit,
            (SELECT count(*)::int FROM pg_auth_members m
              WHERE m.member = r.oid OR m.roleid = r.oid) AS memberships,
            (SELECT count(*)::int FROM pg_shdepend d
              WHERE d.refobjid = r.oid AND d.deptype = 'o') AS owned,
            has_database_privilege(r.rolname, 'game', 'CREATE, TEMPORARY') AS ddl,
            has_database_privilege(r.rolname, 'postgres', 'CONNECT') AS other_db,
            has_schema_privilege(r.rolname, 'public', 'CREATE') AS schema_create,
            (SELECT count(*)::int FROM pg_trigger
              WHERE tgrelid = 'usage_admin_action'::regclass AND NOT tgisinternal) AS triggers,
            (SELECT count(*)::int FROM pg_attrdef d JOIN pg_attribute a
              ON a.attrelid = d.adrelid AND a.attnum = d.adnum
              WHERE d.adrelid = 'usage_admin_action'::regclass
                AND a.attname IN ('attempt_id', 'incident_id')) AS defaults
          FROM pg_roles r WHERE r.rolname = $1`,
        [ALLOWANCE_ROLE],
      )
    ).rows[0];
    assert.deepEqual(facts, {
      rolinherit: false,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
      rolconnlimit: 2,
      memberships: 0,
      owned: 0,
      ddl: false,
      other_db: false,
      schema_create: false,
      triggers: 0,
      defaults: 0,
    });

    const runtime = (
      await c.query(
        `SELECT has_any_column_privilege($1, 'usage_policy_revision', 'INSERT') AS policy,
                has_any_column_privilege($1, 'usage_admin_action', 'INSERT') AS action`,
        [RUNTIME],
      )
    ).rows[0];
    assert.deepEqual(runtime, { policy: false, action: false });
  });

  for (const statement of [
    `UPDATE usage_lane SET mode = 'disabled'`,
    `UPDATE usage_account SET enabled = true`,
    `INSERT INTO usage_account (id) VALUES (gen_random_uuid())`,
    `DELETE FROM usage_policy_revision`,
    `UPDATE usage_admin_action SET reason = 'x'`,
    `SELECT quote_evidence FROM usage_attempt`,
    `SELECT evidence FROM usage_observation`,
    `SELECT route_approvals FROM usage_lane`,
    `SELECT 1 FROM usage_account FOR SHARE`,
    `CREATE TABLE public.x (a int)`,
    `SET ROLE ${RUNTIME}`,
  ]) {
    assert.equal(await refusedCode(statement), '42501', statement);
  }
});

test('N02 a cap below liabilities publishes; settlement continues, new spend stops', async () => {
  const platform = await policy('platform', 'platform');
  const request = await command('0');
  const result = await administration().setAccountAllowance(request);
  assert.equal(result.status, 'applied', JSON.stringify(result));

  const [receipt] = await asMigrator(
    `SELECT kind, operator_id, account_id, lane_id, attempt_id, incident_id,
            resolution_evidence->>'source' AS source
       FROM usage_admin_action WHERE id = $1`,
    [request.commandId],
  );
  assert.deepEqual(receipt, {
    kind: 'publish_policy',
    operator_id: ACTOR,
    account_id: w.accountId,
    lane_id: w.laneId,
    attempt_id: null,
    incident_id: null,
    source: 'local-account-allowance-v2',
  });
  const published = (await policy('account', w.accountId)).rules as Array<{
    key: string;
    limitMicrousd: string;
  }>;
  assert.deepEqual(
    published.map((rule) => [rule.key, rule.limitMicrousd]),
    [
      ['a-life', '50000000'],
      ['sponsored-lifetime', '0'],
    ],
  );
  assert.deepEqual(await policy('platform', 'platform'), platform);

  const settled = await observe({ amount: '0.050000', effectId: 'effect-1' });
  assert.equal(settled.status, 'applied', JSON.stringify(settled));

  const view = await administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  assert.ok(view.status === 'account', JSON.stringify(view));
  assert.deepEqual(view.lifetimeUsage, {
    settledMicrousd: '50000',
    heldMicrousd: '450000',
  });
  assert.ok(view.accountPolicy.status === 'effective');
  assert.equal(view.accountPolicy.rules.at(-1)!.remainingMicrousd, '-500000');
  assert.equal(view.transport, 'scripted');
  assert.equal(view.laneId, w.laneId);

  const blocked = await openOperation(
    rt,
    authority,
    await admissionNow('blocked'),
  );
  assert.equal(blocked.status, 'denied', JSON.stringify(blocked));
  const raised = await administration().setAccountAllowance(
    await command('10000000'),
  );
  assert.equal(raised.status, 'applied', JSON.stringify(raised));
  const admitted = await openOperation(
    rt,
    authority,
    await admissionNow('admitted'),
  );
  assert.equal(admitted.status, 'opened', JSON.stringify(admitted));
});

test('N01 the login cannot acknowledge or reconcile a real hold', async () => {
  const conflict = await observe({
    kind: 'conflict',
    final: false,
    amount: null,
    effectId: null,
    tag: 'hold',
  });
  assert.equal(conflict.status, 'conflict', JSON.stringify(conflict));
  const [incident] = await asMigrator<{ id: string }>(
    `SELECT id FROM usage_observation WHERE attempt_id = $1 AND requires_hold`,
    [attempt.id],
  );
  const [lane] = await asMigrator<{ revision: string }>(
    `SELECT revision::text FROM usage_lane WHERE id = $1`,
    [w.laneId],
  );

  const insert = (kind: string, extra: Record<string, string> = {}) => {
    const columns: Record<string, string> = {
      id: `'${randomUUID()}'`,
      kind: `'${kind}'`,
      operator_id: `'${ACTOR}'`,
      lane_id: `'${w.laneId}'`,
      expected_revision: lane!.revision,
      command_digest: `'${sha('c')}'`,
      evidence_digest: `'${sha('e')}'`,
      resolution_evidence: `'{}'`,
      reason: `'forged'`,
      created_at: 'clock_timestamp()',
      ...extra,
    };
    return `INSERT INTO usage_admin_action (${Object.keys(columns).join(', ')})
      VALUES (${Object.values(columns).join(', ')})`;
  };
  const refs = {
    attempt_id: `'${attempt.id}'`,
    incident_id: `'${incident!.id}'`,
  };
  const before = await ledger();
  for (const statement of [
    insert('acknowledge_incident', refs),
    insert('reconcile_attempt', { attempt_id: refs.attempt_id }),
    insert('publish_policy', { attempt_id: 'NULL' }),
    insert('publish_policy', { incident_id: 'DEFAULT' }),
  ]) {
    assert.equal(await refusedCode(statement), '42501');
  }
  for (const kind of ['acknowledge_incident', 'reconcile_attempt']) {
    assert.equal(await refusedCode(insert(kind)), '23514', kind);
  }
  // Control: the shape is valid, so only the privilege stopped it. Rolled back.
  await withClient(superuserUrl(), async (c) => {
    await c.query('BEGIN');
    const control = await c.query(insert('acknowledge_incident', refs));
    assert.equal(control.rowCount, 1);
    await c.query('ROLLBACK');
  });
  assert.deepEqual(await ledger(), before);

  const held = await administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  assert.ok(held.status === 'account');
  assert.ok(held.administrativeContext.status === 'present');
  assert.equal(held.administrativeContext.unacknowledgedHold, true);
  assert.equal(held.administrativeContext.resumeRequired, true);

  // A held lane still accepts an allowance change and stays held.
  const edit = await administration().setAccountAllowance(
    await command('20000000'),
  );
  assert.equal(edit.status, 'applied', JSON.stringify(edit));

  // The protected operator command still clears it.
  const acknowledged = await executeAdminCommand(op, operatorAuthority, {
    kind: 'acknowledge_incident',
    commandId: randomUUID(),
    operatorId: OPERATOR_ID,
    reason: 'fixture',
    evidenceDigest: sha(randomUUID()),
    laneId: w.laneId,
    attemptId: attempt.id,
    incidentId: incident!.id,
    expectedRevision: lane!.revision,
  });
  assert.equal(acknowledged.status, 'applied', JSON.stringify(acknowledged));
});

test('N01 a failed receipt insert leaves no policy revision', async () => {
  const request = await command('1');
  const before = await ledger();
  const toggle = (verb: string) =>
    withClient(superuserUrl(), (c) => c.query(`${verb} ${ALLOWANCE_ROLE}`));
  await toggle('REVOKE INSERT (reason) ON usage_admin_action FROM');
  try {
    assert.deepEqual(await administration().setAccountAllowance(request), {
      status: 'denied',
      reason: 'transaction_failed',
    });
    assert.deepEqual(await ledger(), before);
  } finally {
    await toggle('GRANT INSERT (reason) ON usage_admin_action TO');
  }
});

test('N02 concurrency and replay', async () => {
  const first = await command('100');
  const second = { ...first, commandId: randomUUID(), limitMicrousd: '200' };
  const raced = await Promise.all([
    administration().setAccountAllowance(first),
    administration().setAccountAllowance(second),
  ]);
  assert.deepEqual(raced.map((r) => r.status).sort(), ['applied', 'denied']);

  const same = await command('300');
  const twice = await Promise.all([
    administration().setAccountAllowance(same),
    administration().setAccountAllowance(same),
  ]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [
    'applied',
    'sameCommand',
  ]);
  await administration().setAccountAllowance(await command('400'));
  const before = await ledger();
  // New grants (a new session of the same staff member) and a new audit attempt.
  const replayed = await administration().setAccountAllowance({
    ...same,
    auditId: randomUUID(),
  });
  assert.equal(replayed.status, 'sameCommand', JSON.stringify(replayed));
  assert.deepEqual(
    await administration().setAccountAllowance({
      ...same,
      actorId: OTHER_ACTOR,
    }),
    { status: 'conflict' },
  );
  assert.deepEqual(
    await administration().setAccountAllowance({
      ...same,
      limitMicrousd: '301',
    }),
    { status: 'conflict' },
  );
  assert.deepEqual(
    await administration(
      grants(new Date(Date.now() - 1000).toISOString()),
    ).setAccountAllowance(same),
    { status: 'denied', reason: 'not_authorized' },
  );
  assert.deepEqual(await ledger(), before);
});

test('N02 a grant that expires while waiting for the finance lock writes nothing', async () => {
  const request = await command('500');
  const before = await ledger();
  await withClient(superuserUrl(), async (holder) => {
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(714092631::bigint)');
    // The database decides expiry, so take the deadline from its clock.
    const clock = await holder.query<{ now: Date }>(
      'SELECT clock_timestamp() AS now',
    );
    const expiresAt = new Date(clock.rows[0]!.now.getTime() + 300);
    const pending = administration(
      grants(expiresAt.toISOString()),
    ).setAccountAllowance(request);
    await new Promise((done) => setTimeout(done, 600));
    await holder.query('COMMIT');
    assert.deepEqual(await pending, {
      status: 'denied',
      reason: 'not_authorized',
    });
  });
  assert.deepEqual(await ledger(), before);
});

test('N02 lost COMMIT acknowledgment, then the same command again', async () => {
  const proxy = await CommitFaultProxy.start({
    host: admin.host === 'localhost' ? '127.0.0.1' : admin.host,
    port: Number(admin.port),
  });
  // The login allows two connections: free them before opening the proxied one.
  await allowance.close();
  const url = new URL(role.url);
  url.hostname = '127.0.0.1';
  url.port = String(proxy.port);
  url.search = '?sslmode=disable';
  const proxied = openAllowance(url.toString(), 1);
  try {
    for (const [fault, retried] of [
      ['before-server', 'applied'],
      ['after-server', 'sameCommand'],
    ] as const) {
      allowance = openAllowance(role.url, 1);
      const request = await command(fault === 'before-server' ? '600' : '700');
      proxy.arm(fault);
      assert.deepEqual(
        await administration(grants(), proxied).setAccountAllowance(request),
        { status: 'commitUnknown' },
      );
      assert.equal(proxy.evidence.fired, fault);
      const again = await administration().setAccountAllowance(request);
      assert.equal(again.status, retried, JSON.stringify(again));
      await allowance.close();
    }
  } finally {
    await proxied.close();
    await proxy.close();
    allowance = openAllowance(role.url, 2);
  }
});

test('ADM-02 a historical v1 receipt replays unchanged; a request without a lane cannot publish', async () => {
  // Write a v1 receipt exactly as the v1 publication did: same login, same publication
  // path, the v1 digests and evidence source.
  const { laneId, auditId, ...intent } = await command('900');
  assert.equal(laneId, w.laneId);
  const requestDigest = canonicalDigest({ version: 1, ...intent });
  const designationId = randomUUID();
  const evidence = {
    requestDigest,
    designationId,
    auditId,
    environment: ENVIRONMENT,
  };
  const written = await runTransaction(allowance.db, async (tx) => {
    const latest = await latestPolicy(tx, w.laneId, {
      kind: 'account',
      key: w.accountId,
    });
    const rules = [
      ...(latest!.rules as Array<{ key: string }>).filter(
        (rule) => rule.key !== 'sponsored-lifetime',
      ),
      LIFETIME('sponsored-lifetime', '900'),
    ];
    const v1 = adminCommandSchema.parse({
      kind: 'publish_policy',
      commandId: intent.commandId,
      operatorId: ACTOR,
      reason: intent.reason,
      evidenceDigest: canonicalDigest({ version: 1, ...evidence }),
      laneId: w.laneId,
      scopeKind: 'account',
      scopeKey: w.accountId,
      expectedRevision: intent.expectedRevision,
      rules,
    });
    assert.ok(v1.kind === 'publish_policy');
    const revision = await publishPolicyInTransaction(tx, {
      command: v1,
      latest,
      accountId: w.accountId,
      resolutionEvidence: { source: 'local-account-allowance-v1', ...evidence },
      now: await sampleNow(tx),
    });
    return { status: 'applied' as const, revision: revision.toString() };
  });
  assert.equal(written.status, 'applied', JSON.stringify(written));
  const stored = () =>
    asMigrator(`SELECT * FROM usage_admin_action WHERE id = $1`, [
      intent.commandId,
    ]);
  const history = await stored();
  const before = await ledger();

  const legacy = { ...intent, auditId: randomUUID() };
  const replayed = await administration().setAccountAllowance(legacy);
  assert.equal(replayed.status, 'sameCommand', JSON.stringify(replayed));
  // A lane-bound (v2) request cannot replay the v1 receipt.
  assert.deepEqual(
    await administration().setAccountAllowance({ ...legacy, laneId: w.laneId }),
    { status: 'conflict' },
  );
  assert.deepEqual(
    await administration(
      grants(new Date(Date.now() - 1000).toISOString()),
    ).setAccountAllowance(legacy),
    { status: 'denied', reason: 'not_authorized' },
  );
  // An unused command without a lane is refused before anything is written.
  assert.deepEqual(
    await administration().setAccountAllowance({
      ...legacy,
      commandId: randomUUID(),
      expectedRevision: (await policy('account', w.accountId)).revision,
    }),
    { status: 'denied', reason: 'lane_binding_required' },
  );
  assert.deepEqual(await ledger(), before);
  assert.deepEqual(await stored(), history);
});

test('ADM-02 a change binds the lane that was read; a live lane appearing refuses the old command', async () => {
  // Read the scripted policy and commit one scripted change to replay later.
  const scriptedDone = await command('1000');
  assert.equal(
    (await administration().setAccountAllowance(scriptedDone)).status,
    'applied',
  );
  const view = await administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  assert.ok(view.status === 'account', JSON.stringify(view));
  assert.equal(view.laneId, w.laneId);
  assert.equal(view.transport, 'scripted');
  const stale = await command('1100');
  const scriptedRevision = stale.expectedRevision;

  // The protected operator path provisions a live lane with its own account policy at
  // the same revision number.
  const liveLane = randomUUID();
  const run = async (body: Record<string, unknown>) => {
    const result = await executeAdminCommand(op, operatorAuthority, {
      operatorId: OPERATOR_ID,
      reason: 'fixture',
      evidenceDigest: sha(randomUUID()),
      commandId: randomUUID(),
      ...body,
    });
    assert.equal(result.status, 'applied', JSON.stringify(result));
  };
  await run({
    kind: 'create_lane',
    commandId: liveLane,
    issuer: 'live-issuer',
    billingNamespace: 'live-namespace',
    transport: 'live',
  });
  // An open live envelope before any live account policy: its expenditure is still known.
  await asMigrator(
    `INSERT INTO usage_operation
       SELECT (jsonb_populate_record(o, jsonb_build_object(
                 'id', gen_random_uuid(), 'task_id', 'live-open',
                 'lane_id', '${liveLane}'))).*
         FROM usage_operation o WHERE o.task_id = 'first'`,
  );
  const unpoliced = await administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  assert.ok(unpoliced.status === 'account', JSON.stringify(unpoliced));
  assert.equal(unpoliced.laneId, liveLane);
  assert.deepEqual(unpoliced.accountPolicy, { status: 'missing' });
  assert.deepEqual(unpoliced.allowance, { status: 'missing' });
  assert.deepEqual(unpoliced.lifetimeUsage, {
    settledMicrousd: '0',
    heldMicrousd: '500000',
  });
  for (let revision = 0n; revision < BigInt(scriptedRevision); revision += 1n) {
    await run({
      kind: 'publish_policy',
      laneId: liveLane,
      scopeKind: 'account',
      scopeKey: w.accountId,
      expectedRevision: revision.toString(),
      rules: [LIFETIME('a-life', '50000000')],
    });
  }
  assert.equal(
    (await policy('account', w.accountId, liveLane)).revision,
    scriptedRevision,
  );
  selectedLane = liveLane;

  // The old scripted command is refused, and nothing is written in either lane.
  const facts = await untouched();
  const scriptedPolicy = await policy('account', w.accountId, w.laneId);
  const livePolicy = await policy('account', w.accountId, liveLane);
  const before = await ledger();
  assert.deepEqual(await administration().setAccountAllowance(stale), {
    status: 'denied',
    reason: 'lane_mismatch',
  });
  assert.deepEqual(await ledger(), before);

  // A committed scripted command still replays; the same ID with another lane conflicts.
  const replayed = await administration().setAccountAllowance(scriptedDone);
  assert.equal(replayed.status, 'sameCommand', JSON.stringify(replayed));
  assert.deepEqual(
    await administration().setAccountAllowance({
      ...scriptedDone,
      laneId: liveLane,
    }),
    { status: 'conflict' },
  );
  assert.deepEqual(await ledger(), before);

  // A fresh read names the live lane; a change bound to it moves only its account policy.
  const fresh = await administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  assert.ok(fresh.status === 'account', JSON.stringify(fresh));
  assert.equal(fresh.laneId, liveLane);
  assert.equal(fresh.transport, 'live');
  assert.deepEqual(fresh.lifetimeUsage, unpoliced.lifetimeUsage);
  const live = await command('1200');
  assert.equal(
    (await administration().setAccountAllowance(live)).status,
    'applied',
  );
  assert.deepEqual(
    await policy('account', w.accountId, w.laneId),
    scriptedPolicy,
  );
  assert.equal(
    (await policy('account', w.accountId, liveLane)).revision,
    String(BigInt(livePolicy.revision) + 1n),
  );
  assert.deepEqual(await untouched(), facts);
  const [receipt] = await asMigrator(
    `SELECT lane_id, resolution_evidence->>'source' AS source
       FROM usage_admin_action WHERE id = $1`,
    [live.commandId],
  );
  assert.deepEqual(receipt, {
    lane_id: liveLane,
    source: 'local-account-allowance-v2',
  });

  // After a later revision the committed live command replays with no new effect.
  assert.equal(
    (await administration().setAccountAllowance(await command('1300'))).status,
    'applied',
  );
  const settled = await ledger();
  const again = await administration().setAccountAllowance({
    ...live,
    auditId: randomUUID(),
  });
  assert.equal(again.status, 'sameCommand', JSON.stringify(again));
  assert.deepEqual(await ledger(), settled);
});

test('N02/N03 payer states, aggregates beyond bigint, untrusted stored policy', async () => {
  // Two open envelopes at the largest cap: the account's held total exceeds bigint.
  await asMigrator(
    `INSERT INTO usage_operation
       SELECT (jsonb_populate_record(o, jsonb_build_object(
                 'id', gen_random_uuid(), 'task_id', 'huge-' || n,
                 'lane_id', '${selectedLane}',
                 'cap_microusd', '${MAX}'))).*
         FROM usage_operation o, generate_series(1, 2) n
        WHERE o.task_id = 'first'`,
  );
  const read = () =>
    administration().readAccountUsage({
      actorId: ACTOR,
      targetUserId: TARGET,
    });
  const huge = await read();
  assert.ok(huge.status === 'account', JSON.stringify(huge));
  assert.ok(BigInt(huge.lifetimeUsage.heldMicrousd) > MAX);

  const latest = await policy('account', w.accountId);
  const request = await command('800');
  await asMigrator(
    `INSERT INTO usage_policy_revision
       (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at)
       SELECT lane_id, scope_kind, scope_key, revision + 1, rules, repeat('0', 64),
              actor_id, evidence_digest, created_at
         FROM usage_policy_revision
        WHERE lane_id = $3 AND scope_kind = 'account' AND scope_key = $1
          AND revision = $2`,
    [w.accountId, latest.revision, selectedLane],
  );
  assert.deepEqual(await read(), { status: 'unavailable' });
  assert.deepEqual(await administration().setAccountAllowance(request), {
    status: 'denied',
    reason: 'policy_integrity',
  });

  // Two live lanes: no lane is administered, so no money is shown and nothing is written.
  // The operator path refuses a second lane per transport, so the row is forged here.
  const forgedLane = randomUUID();
  await withClient(superuserUrl(), (c) =>
    c.query(
      `INSERT INTO usage_lane
         SELECT (jsonb_populate_record(l, jsonb_build_object(
                   'id', $1::text, 'issuer', 'forged-issuer'))).*
           FROM usage_lane l WHERE l.id = $2`,
      [forgedLane, selectedLane],
    ),
  );
  const beforeAmbiguous = await ledger();
  const ambiguous = await read();
  assert.ok(
    ambiguous.status === 'accountWithoutLane',
    JSON.stringify(ambiguous),
  );
  assert.deepEqual(ambiguous, {
    status: 'accountWithoutLane',
    accountId: w.accountId,
    enabled: true,
    accountRevision: huge.accountRevision,
    observedAt: ambiguous.observedAt,
    administrativeContext: { status: 'ambiguous' },
  });
  assert.deepEqual(
    await administration().setAccountAllowance(await command('850')),
    { status: 'denied', reason: 'lane_ambiguous' },
  );
  assert.deepEqual(await ledger(), beforeAmbiguous);
  await withClient(superuserUrl(), (c) =>
    c.query(`DELETE FROM usage_lane WHERE id = $1`, [forgedLane]),
  );

  // A second payer row for the same user, disabled, is still ambiguous.
  const duplicate = await executeAdminCommand(op, operatorAuthority, {
    kind: 'create_account',
    commandId: randomUUID(),
    operatorId: OPERATOR_ID,
    reason: 'fixture',
    evidenceDigest: sha(randomUUID()),
    accountKey: `duplicate-${randomUUID()}`,
    ownerUserId: TARGET,
    laneId: w.laneId,
  });
  assert.equal(duplicate.status, 'applied', JSON.stringify(duplicate));
  assert.equal((await read()).status, 'ambiguousAccount');
  assert.deepEqual(await administration().setAccountAllowance(request), {
    status: 'denied',
    reason: 'account_ambiguous',
  });
});
