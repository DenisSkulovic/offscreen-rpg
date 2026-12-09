// Native custody qualification for Usage (G03). SOURCE ONLY: needs a separately authorized,
// owned, fresh disposable PostgreSQL (see ../../README.md). It is never part of the unit test
// script and has not been run. Serial; no provider network, SDK or credential.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { authorizeDispatch, type DispatchPermit } from '../../src/dispatch.js';
import { projectRule } from '../../src/db/queries.js';
import {
  closeOperation,
  inspectOperation,
  openOperation,
  reserveAttempt,
} from '../../src/operations.js';
import { canonicalDigest, type ScopeRevision } from '../../src/schemas.js';
import { observeAttempt } from '../../src/settlement.js';
import * as tables from '../../src/db/tables.js';
import {
  AUTH,
  FakeSender,
  LIFETIME,
  LOCAL_DAY,
  OPERATOR_ID,
  OwnerWriter,
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  lockKey,
  observationFor,
  operatorAuthority,
  readCounts,
  setupWorld,
  sha,
  type AttemptInputs,
  type Authority,
  type World,
} from '../fixtures/authority.js';
import { CommitFaultProxy } from '../fixtures/commit-proxy.js';
import {
  FX_OPERATOR,
  FX_OWNER,
  FX_RUNTIME,
  MIGRATOR,
  RUNTIME,
  REAL_HISTORY,
  USAGE_TABLES,
  connectAdmin,
  createStatementsOnly,
  provision,
  scratchHistory,
  seedPrefixHistory,
  urlFor,
  waitBlocked,
  waitFor,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

type D = Database['db'];
let admin: FixtureAdmin;
const realFetch = globalThis.fetch;

before(async () => {
  // No external HTTP anywhere in this suite.
  globalThis.fetch = (() => {
    throw new Error('fetch is forbidden in the custody suite');
  }) as typeof fetch;
  admin = await connectAdmin();
});
after(async () => {
  globalThis.fetch = realFetch;
  await admin?.close();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const field = (r: object, key: string): string => {
  const v = (r as Record<string, unknown>)[key];
  assert.equal(typeof v, 'string', `missing ${key} in ${JSON.stringify(r)}`);
  return v as string;
};
const mig = (p: Profile) => p.urlOf(MIGRATOR);
async function rows<T = Record<string, unknown>>(
  p: Profile,
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  return withClient(
    mig(p),
    async (c) => (await c.query(text, values)).rows as T[],
  );
}
async function expectCode(
  url: string,
  statement: string,
  code = '42501',
): Promise<void> {
  await withClient(url, async (c) => {
    await c.query('BEGIN');
    try {
      await assert.rejects(
        c.query(statement),
        (e: { code?: string }) => e.code === code,
        `${statement} should fail ${code}`,
      );
    } finally {
      await c.query('ROLLBACK');
    }
  });
}
async function expectAllowed(url: string, statement: string): Promise<void> {
  await withClient(url, async (c) => {
    await c.query('BEGIN');
    try {
      await c.query(statement);
    } finally {
      await c.query('ROLLBACK');
    }
  });
}

/* ================= H01: ACL on fresh dev/lab and seeded upgrade ================= */

const PRIVS = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
];
const STATEMENTS = (t: string): string[] => [
  `SELECT 1 FROM ${t} LIMIT 1`,
  `INSERT INTO ${t} DEFAULT VALUES`,
  `UPDATE ${t} SET ${t === 'usage_policy_revision' ? 'scope_kind' : 'id'} = ${t === 'usage_policy_revision' ? 'scope_kind' : 'id'}`,
  `DELETE FROM ${t}`,
  `TRUNCATE ${t}`,
];

function realJournal(): { entries: { idx: number }[] } {
  return JSON.parse(
    readFileSync(join(REAL_HISTORY, 'meta/_journal.json'), 'utf8'),
  ) as { entries: { idx: number }[] };
}

/** Ledger rows and public tables of the current real migration history. */
function realLedgerCount(): number {
  return realJournal().entries.length;
}

function realPublicTables(): string[] {
  const journal = realJournal();
  const idx = journal.entries[journal.entries.length - 1]?.idx ?? 0;
  const snapshot = JSON.parse(
    readFileSync(
      join(
        REAL_HISTORY,
        'meta',
        `${String(idx).padStart(4, '0')}_snapshot.json`,
      ),
      'utf8',
    ),
  ) as { tables: Record<string, unknown> };
  return Object.keys(snapshot.tables)
    .filter((name) => name.startsWith('public.'))
    .map((name) => name.replace(/^public\./, ''))
    .sort();
}

async function assertFinanceAcl(p: Profile): Promise<void> {
  const url = p.urlOf(RUNTIME);
  for (const t of USAGE_TABLES) {
    for (const s of STATEMENTS(t)) {
      await expectCode(url, s);
    }
  }
  await expectCode(url, 'SET ROLE game_migrate');
  await expectCode(url, 'CREATE TABLE usage_sneaky (id int)');
  for (const t of USAGE_TABLES) {
    for (const priv of PRIVS) {
      const r = await withClient(mig(p), (c) =>
        c.query('SELECT has_table_privilege($1, $2::regclass, $3) AS ok', [
          RUNTIME,
          `public.${t}`,
          priv,
        ]),
      );
      assert.equal(
        r.rows[0].ok,
        false,
        `${RUNTIME} must not have ${priv} on ${t}`,
      );
    }
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
      const r = await withClient(mig(p), (c) =>
        c.query('SELECT has_any_column_privilege($1, $2::regclass, $3) AS ok', [
          RUNTIME,
          `public.${t}`,
          priv,
        ]),
      );
      assert.equal(r.rows[0].ok, false);
    }
  }
  const acl = await rows(
    p,
    `SELECT c.relname, count(*) FILTER (WHERE a.grantee <> c.relowner) AS foreign_grants, c.relowner::regrole::text AS owner
      FROM pg_class c, LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
     WHERE c.relname = ANY($1) AND c.relnamespace = 'public'::regnamespace GROUP BY c.relname, c.relowner`,
    [[...USAGE_TABLES]],
  );
  assert.equal(acl.length, 7);
  for (const r of acl) {
    assert.deepEqual([r.foreign_grants, r.owner], ['0', MIGRATOR]);
  }
  const cols = await rows(
    p,
    `SELECT 1 FROM pg_attribute at, LATERAL aclexplode(at.attacl) a
     WHERE at.attrelid = ANY(ARRAY(SELECT oid FROM pg_class WHERE relname = ANY($1) AND relnamespace = 'public'::regnamespace)) AND at.attacl IS NOT NULL`,
    [[...USAGE_TABLES]],
  );
  assert.equal(cols.length, 0, 'no column ACL on finance tables');
  const members = await admin.client.query(
    `SELECT 1 FROM pg_auth_members WHERE member = ANY(ARRAY(SELECT oid FROM pg_roles WHERE rolname = ANY($1)))`,
    [[RUNTIME, MIGRATOR]],
  );
  assert.equal(members.rowCount, 0);
  // Existing AuthN defaults are unchanged: runtime keeps DML on the auth tables.
  for (const t of [
    '"user"',
    'session',
    'account',
    'verification',
    'rate_limit',
  ]) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      const r = await withClient(mig(p), (c) =>
        c.query('SELECT has_table_privilege($1, $2::regclass, $3) AS ok', [
          RUNTIME,
          `public.${t}`,
          priv,
        ]),
      );
      assert.equal(r.rows[0].ok, true);
    }
  }
  const ledger = await rows<{ n: number }>(
    p,
    'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
  );
  assert.equal(ledger[0]?.n, realLedgerCount());
}

test('H01: seeded 0000 -> 0001 upgrade on the dev profile keeps AuthN rows, ledger prefix and constraints', async () => {
  const p = await provision(admin, 'dev');
  try {
    await p.migrate(seedPrefixHistory(p));
    const before = await rows(
      p,
      'SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id',
    );
    assert.equal(before.length, 1);
    await withClient(p.urlOf(RUNTIME), async (c) => {
      await c.query(
        `INSERT INTO "user" (id, name, email, updated_at) VALUES ('u-seed', 'Seed', 'seed@example.invalid', now())`,
      );
      await c.query(
        `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s-seed', now() + interval '1 day', 'tok-seed', now(), 'u-seed')`,
      );
    });
    await p.migrate();
    const after = await rows(
      p,
      'SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id',
    );
    assert.equal(after.length, realLedgerCount());
    assert.deepEqual(after[0], before[0]);
    assert.equal(
      (
        await rows(p, `SELECT count(*)::int n FROM "user" WHERE id = 'u-seed'`)
      )[0]?.n,
      1,
    );
    await withClient(p.urlOf(RUNTIME), async (c) => {
      await c.query(`UPDATE "user" SET name = 'Seed2' WHERE id = 'u-seed'`);
      await assert.rejects(
        c.query(
          `INSERT INTO "user" (id, name, email, updated_at) VALUES ('u-dup', 'Dup', 'seed@example.invalid', now())`,
        ),
        (e: { code?: string }) => e.code === '23505',
      );
      await assert.rejects(
        c.query(
          `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s-orphan', now(), 'tok-o', now(), 'nobody')`,
        ),
        (e: { code?: string }) => e.code === '23503',
      );
      await c.query(`DELETE FROM "user" WHERE id = 'u-seed'`); // cascades session
      assert.equal(
        (await c.query(`SELECT count(*)::int n FROM session`)).rows[0].n,
        0,
      );
    });
    await assertFinanceAcl(p);
  } finally {
    await p.cleanup();
  }
});

for (const kind of ['dev', 'lab'] as const) {
  test(`H01: fresh full history on the ${kind} profile commits finance tables and ledger with no runtime access`, async () => {
    const p = await provision(admin, kind);
    try {
      await p.migrate();
      await assertFinanceAcl(p);
    } finally {
      await p.cleanup();
    }
  });
}

/* ================= H01 negative controls (owned scratch history only) ================= */

test('H01 negative control: the same CREATE without revoke/assert grants ordinary DML, proving the tail discriminates', async () => {
  const p = await provision(admin, 'dev');
  try {
    await p.migrate(
      scratchHistory(
        p,
        '0001_provider_expense_custody',
        createStatementsOnly(),
      ),
    );
    const granted = await rows(
      p,
      `SELECT has_table_privilege('game_runtime', 'public.usage_lane', 'INSERT') AS ok, has_table_privilege('game_runtime', 'public.usage_lane', 'DELETE') AS del`,
    );
    assert.deepEqual(granted[0], { ok: true, del: true });
  } finally {
    await p.cleanup();
  }
});

test('H01 negative control: forced assertion failure after table creation rolls back tables and ledger; barrier hides uncommitted state', async () => {
  const p = await provision(admin, 'dev');
  try {
    await p.migrate(seedPrefixHistory(p));
    const failing = scratchHistory(
      p,
      '0001_provider_expense_custody',
      `${createStatementsOnly()}\n--> statement-breakpoint\nDO $$ BEGIN RAISE EXCEPTION 'forced scratch failure'; END $$;\n`,
    );
    await assert.rejects(p.migrate(failing));
    assert.equal(
      (await rows(p, `SELECT to_regclass('public.usage_lane')::text AS t`))[0]
        ?.t,
      null,
    );
    assert.equal(
      (
        await rows<{ n: number }>(
          p,
          'SELECT count(*)::int n FROM drizzle.__drizzle_migrations',
        )
      )[0]?.n,
      1,
    );
    assert.equal(
      (
        await rows<{ n: number }>(
          p,
          `SELECT count(*)::int n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'usage\\_%'`,
        )
      )[0]?.n,
      0,
    );
    assert.equal(
      (await rows<{ n: number }>(p, `SELECT count(*)::int n FROM "user"`))[0]
        ?.n,
      0,
    );

    // Barrier: a scratch statement waits on an advisory lock held by this test, mid-transaction.
    const blocked = scratchHistory(
      p,
      '0001_provider_expense_custody',
      `${createStatementsOnly()}\n--> statement-breakpoint\nSELECT pg_advisory_xact_lock(424242);\n`,
    );
    await withClient(mig(p), async (holder) => {
      await holder.query('SELECT pg_advisory_lock(424242)');
      const migration = p.migrate(blocked);
      await waitFor(
        async () =>
          (
            await admin.client.query(
              `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objid = 424242`,
            )
          ).rowCount === 1,
        'scratch migration blocked mid-transaction',
      );
      // Another connection cannot see the new table or ledger row before commit. game_migrate has
      // CONNECTION LIMIT 2 (the real dev role), both used by holder and migration, so observe as the owned admin.
      const peek = <T extends object>(sql: string): Promise<T[]> =>
        withClient(
          urlFor(admin, 'postgres', admin.password, p.db),
          async (c) => (await c.query(sql)).rows as T[],
        );
      assert.equal(
        (
          await peek<{ t: string | null }>(
            `SELECT to_regclass('public.usage_lane')::text AS t`,
          )
        )[0]?.t,
        null,
      );
      assert.equal(
        (
          await peek<{ n: number }>(
            'SELECT count(*)::int n FROM drizzle.__drizzle_migrations',
          )
        )[0]?.n,
        1,
      );
      await holder.query('SELECT pg_advisory_unlock(424242)');
      await migration;
    });
    assert.notEqual(
      (await rows(p, `SELECT to_regclass('public.usage_lane')::text AS t`))[0]
        ?.t,
      null,
    );
    assert.equal(
      (
        await rows<{ n: number }>(
          p,
          'SELECT count(*)::int n FROM drizzle.__drizzle_migrations',
        )
      )[0]?.n,
      2,
    );
  } finally {
    await p.cleanup();
  }
});

/* ================= Component suite on one migrated dev profile ================= */

interface Env {
  p: Profile;
  rtA: D;
  rtB: D;
  op: D;
  auth: Authority;
  authB: Authority;
  sender: FakeSender;
  consumed: string[];
}
const sendOnce = (
  env: Env,
  r: { permit: DispatchPermit },
  i: AttemptInputs,
  signal = new AbortController().signal,
) => {
  const result = env.sender.send(r.permit, i.binding, signal, i.wire);
  if (result.status === 'consumed') {
    env.consumed.push(result.attemptId);
  }
  return result;
};

async function refresh(p: Profile, w: World): Promise<World> {
  const out: ScopeRevision[] = [];
  const scopes: Array<['platform' | 'account', string]> = [
    ['platform', 'platform'],
    ['account', w.accountId],
  ];
  for (const [kind, key] of scopes) {
    const r = await rows<{ revision: string; digest: string }>(
      p,
      `SELECT revision::text, digest FROM usage_policy_revision WHERE scope_kind = $1 AND scope_key = $2 ORDER BY revision DESC LIMIT 1`,
      [kind, key],
    );
    if (r[0] !== undefined) {
      out.push({
        scopeKind: kind,
        scopeKey: key,
        revision: r[0].revision,
        digest: r[0].digest,
      });
    }
  }
  return { ...w, scopeRevisions: out };
}
const cmd = (c: Record<string, unknown>) => ({
  operatorId: OPERATOR_ID,
  reason: 'fixture',
  evidenceDigest: sha(randomUUID()),
  commandId: randomUUID(),
  ...c,
});
async function laneRevision(
  p: Profile,
  laneId: string,
): Promise<{ revision: string; resume: string }> {
  const r = await rows<{ revision: string; resume: string }>(
    p,
    `SELECT revision::text, last_resume_revision::text AS resume FROM usage_lane WHERE id = $1`,
    [laneId],
  );
  return r[0]!;
}
async function attemptRow(p: Profile, id: string) {
  return (
    await rows<{
      state: string;
      actual_usd: string | null;
      provider_effect_id: string | null;
      dispatch_committed_at: string | null;
    }>(
      p,
      `SELECT state, actual_usd::text, provider_effect_id, dispatch_committed_at::text FROM usage_attempt WHERE id = $1`,
      [id],
    )
  )[0]!;
}
async function holds(p: Profile, attemptId: string): Promise<string[]> {
  const r = await rows<{ reason: string }>(
    p,
    `SELECT m->>'value' AS reason FROM usage_observation o, jsonb_array_elements(o.evidence->'measurements') m WHERE o.attempt_id = $1 AND o.requires_hold AND m->>'name' = 'hold_reason' ORDER BY o.observed_at, o.id`,
    [attemptId],
  );
  return r.map((x) => x.reason);
}

async function newOp(
  env: Env,
  w: World,
  taskId: string,
  cap: string,
  over: Parameters<typeof admissionFor>[3] = {},
  db = env.rtA,
  auth = env.auth,
) {
  const adm = admissionFor(w, taskId, cap, over);
  const r = await openOperation(db, auth, adm);
  return {
    adm,
    r,
    id:
      r.status === 'opened' || r.status === 'sameOperation'
        ? r.operationId
        : '',
  };
}
async function newReserved(
  env: Env,
  w: World,
  adm: ReturnType<typeof admissionFor>,
  opId: string,
  n: number,
  bound = '100000',
  units: Parameters<typeof attemptInputs>[4] = [],
) {
  const inputs = attemptInputs(adm, opId, n, bound, units);
  const r = await reserveAttempt(
    env.rtA,
    env.auth,
    opId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(r.status, 'reserved', JSON.stringify(r));
  return { inputs, attemptId: field(r, 'attemptId') };
}
async function authorized(
  env: Env,
  adm: ReturnType<typeof admissionFor>,
  attemptId: string,
  inputs: AttemptInputs,
  db = env.rtA,
  auth = env.auth,
  deadlineMs = 60_000,
) {
  const r = await authorizeDispatch(
    db,
    auth,
    attemptId,
    inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + deadlineMs).toISOString(),
  );
  void adm;
  return r;
}
/** open + reserve + authorize one attempt. */
async function committedAttempt(
  env: Env,
  w: World,
  taskId: string,
  cap = '500000',
  bound = '100000',
  units: Parameters<typeof attemptInputs>[4] = [],
) {
  const { adm, id, r } = await newOp(env, w, taskId, cap);
  assert.ok(id, `open ${taskId} ${JSON.stringify(r)}`);
  const { inputs, attemptId } = await newReserved(
    env,
    w,
    adm,
    id,
    1,
    bound,
    units,
  );
  const a = await authorized(env, adm, attemptId, inputs);
  assert.equal(a.status, 'authorized', JSON.stringify(a));
  return {
    adm,
    opId: id,
    inputs,
    attemptId,
    authz: a as Extract<typeof a, { status: 'authorized' }>,
  };
}
const observe = (
  env: Env,
  attemptId: string,
  i: AttemptInputs,
  o: Parameters<typeof observationFor>[1],
) =>
  observeAttempt(
    env.rtA,
    evidenceSource,
    attemptId,
    correlationOf(i.binding),
    observationFor(i.binding, o),
  );
const clean = (
  env: Env,
  attemptId: string,
  i: AttemptInputs,
  amount = '0.000001',
) =>
  observe(env, attemptId, i, {
    amount,
    effectId: `eff-${i.binding.physicalDispatchKey}`,
  });

test('custody component: least privilege, arithmetic, races, ambiguous commit, receipts and recovery', async (t: TestContext) => {
  const p = await provision(admin, 'dev');
  const upstream = {
    host: admin.host === 'localhost' ? '127.0.0.1' : admin.host,
    port: Number(admin.port),
  };
  const faults = await CommitFaultProxy.start(upstream).catch(async (e) => {
    await p.cleanup();
    throw e;
  });
  const proxyPools: Array<{ close(): Promise<void> }> = [];
  const env: Env = {
    p,
    rtA: undefined as unknown as D,
    rtB: undefined as unknown as D,
    op: undefined as unknown as D,
    auth: createAuthority(),
    authB: createAuthority(),
    sender: new FakeSender(),
    consumed: [],
  };
  try {
    await p.migrate();
    await createAuthoritySchema(p);
    await p.grantSynthetic();
    env.rtA = p.open(FX_RUNTIME, 'fx-rt-a', 4).db;
    env.rtB = p.open(FX_RUNTIME, 'fx-rt-b', 4).db;
    env.op = p.open(FX_OPERATOR, 'fx-op', 3).db;
    const proxied = (role: string, name: string) => {
      const u = new URL(
        p.urlOf(role, `?application_name=${name}&sslmode=disable`),
      );
      u.hostname = '127.0.0.1';
      u.port = String(faults.port);
      const database = createDatabase(
        readDatabaseConfig({ DATABASE_URL: u.toString(), DB_POOL_MAX: '1' }),
        () => {},
      );
      proxyPools.push(database);
      return database;
    };
    const proxyRt = proxied(FX_RUNTIME, 'fx-proxy-rt');
    const proxyOp = proxied(FX_OPERATOR, 'fx-proxy-op');

    // Initial platform cap is deliberately small: the race subtest runs before any other spend.
    let wA = await setupWorld(p, env.op, {
      platformLifetime: '1000000',
      accountLifetime: '900000',
    });
    let wB = await setupWorld(
      p,
      env.op,
      { platformLifetime: '1000000', accountLifetime: '900000' },
      { laneId: wA.laneId },
    );
    const laneId = wA.laneId;

    await t.test(
      'Synthetic least privilege: effective table and column grants, valid statements, 42501',
      async () => {
        const rt = p.urlOf(FX_RUNTIME);
        const op = p.urlOf(FX_OPERATOR);
        for (const s of [
          `INSERT INTO usage_lane DEFAULT VALUES`,
          `UPDATE usage_lane SET mode = mode`,
          `INSERT INTO usage_account DEFAULT VALUES`,
          `UPDATE usage_account SET enabled = enabled`,
          `INSERT INTO usage_policy_revision DEFAULT VALUES`,
          `INSERT INTO usage_admin_action DEFAULT VALUES`,
          `UPDATE usage_policy_revision SET rules = rules`,
          `UPDATE usage_observation SET evidence = evidence`,
          `UPDATE usage_admin_action SET reason = reason`,
          `UPDATE usage_operation SET cap_microusd = cap_microusd`,
          `UPDATE usage_attempt SET reserved_microusd = reserved_microusd`,
          ...USAGE_TABLES.flatMap((x) => [`DELETE FROM ${x}`, `TRUNCATE ${x}`]),
          'CREATE TABLE usage_x (id int)',
          'SET ROLE game_migrate',
          `SET ROLE ${FX_OPERATOR}`,
        ]) {
          await expectCode(rt, s);
        }
        for (const s of [
          `INSERT INTO usage_operation DEFAULT VALUES`,
          `INSERT INTO usage_attempt DEFAULT VALUES`,
          `UPDATE usage_attempt SET dispatch_committed_at = dispatch_committed_at`,
          `UPDATE usage_attempt SET permit_expires_at = permit_expires_at`,
          `UPDATE usage_observation SET evidence = evidence`,
          `UPDATE usage_policy_revision SET rules = rules`,
          `UPDATE usage_admin_action SET reason = reason`,
          `UPDATE usage_operation SET cap_microusd = cap_microusd`,
          `UPDATE usage_attempt SET reserved_microusd = reserved_microusd`,
          ...USAGE_TABLES.flatMap((x) => [`DELETE FROM ${x}`, `TRUNCATE ${x}`]),
          'CREATE TABLE usage_x (id int)',
          'SET ROLE game_migrate',
          `SET ROLE ${FX_RUNTIME}`,
        ]) {
          await expectCode(op, s);
        }
        for (const s of [
          `UPDATE usage_operation SET closed_to_new_at = closed_to_new_at, close_reason = close_reason, close_digest = close_digest WHERE false`,
          `UPDATE usage_attempt SET state = state, permit_expires_at = permit_expires_at, dispatch_committed_at = dispatch_committed_at, actual_usd = actual_usd, finalized_at = finalized_at WHERE false`,
          `SELECT 1 FROM usage_lane`,
        ]) {
          await expectAllowed(rt, s);
        }
        for (const s of [
          `UPDATE usage_lane SET mode = mode, revision = revision, last_resume_revision = last_resume_revision, route_approvals = route_approvals, changed_at = changed_at WHERE false`,
          `UPDATE usage_account SET enabled = enabled, revision = revision WHERE false`,
          `UPDATE usage_attempt SET state = state, actual_usd = actual_usd, final_observation_id = final_observation_id, release_observation_id = release_observation_id WHERE false`,
        ]) {
          await expectAllowed(op, s);
        }
        for (const login of [FX_RUNTIME, FX_OPERATOR]) {
          const m = await admin.client.query(
            `SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = $1`,
            [login],
          );
          assert.deepEqual(Object.values(m.rows[0]), [
            false,
            false,
            false,
            false,
            false,
          ]);
          assert.equal(
            (
              await admin.client.query(
                `SELECT 1 FROM pg_auth_members WHERE member = (SELECT oid FROM pg_roles WHERE rolname = $1)`,
                [login],
              )
            ).rowCount,
            0,
          );
        }
        assert.equal(
          (
            await rows(
              p,
              `SELECT 1 FROM pg_class c, LATERAL aclexplode(c.relacl) a WHERE c.relname = ANY($1) AND a.is_grantable`,
              [[...USAGE_TABLES]],
            )
          ).length,
          0,
        );
      },
    );

    await t.test(
      'Competing envelopes and attempts: finance lock serializes platform cap, ordinals and identity',
      async () => {
        // A holds the finance lock inside its open; B (other connection, other account, other task) must wait.
        let inHook!: () => void;
        const entered = new Promise<void>((r) => (inHook = r));
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        env.auth.afterLock = async () => {
          inHook();
          await gate;
        };
        const A = openOperation(
          env.rtA,
          env.auth,
          admissionFor(wA, 'race-A', '600000'),
        );
        await entered;
        const B = openOperation(
          env.rtB,
          env.authB,
          admissionFor(wB, 'race-B', '600000'),
        );
        await waitBlocked(admin, 'fx-rt-b');
        release();
        const [ra, rb] = await Promise.all([A, B]);
        assert.equal(ra.status, 'opened');
        assert.deepEqual(rb, { status: 'denied', reason: 'rule_headroom' });
        assert.equal((await readCounts(admin, p.db, mig(p))).operations, 1);
        const opId = field(ra, 'operationId');
        const view = await inspectOperation(
          env.rtA,
          { by: 'id', operationId: opId },
          {
            actorId: wA.actorId,
            accountId: wA.accountId,
            purpose: 'fixture-purpose',
          },
        );
        assert.deepEqual(view?.totals, {
          settledMicrousd: '0',
          pendingMicrousd: '0',
          unreservedMicrousd: '600000',
          holdMicrousd: '600000',
        });
        // Same task again: exact digest observes the same operation; other payer or cap conflicts; nothing added.
        const same = await openOperation(env.rtB, env.authB, {
          ...admissionFor(wA, 'race-A', '600000'),
          executionInvocationId: JSON.parse(
            JSON.stringify(
              (
                await rows<{ b: { executionInvocationId: string } }>(
                  p,
                  `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
                  [opId],
                )
              )[0]!.b,
            ),
          ).executionInvocationId,
          expiresAt: new Date(
            (
              await rows<{ e: string }>(
                p,
                `SELECT to_char(expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') e FROM usage_operation WHERE id = $1`,
                [opId],
              )
            )[0]!.e,
          ).toISOString(),
        });
        assert.equal(same.status, 'sameOperation');
        assert.equal(
          (
            await openOperation(
              env.rtB,
              env.authB,
              admissionFor(wB, 'race-A', '600000'),
            )
          ).status,
          'conflict',
        );
        assert.equal(
          (
            await openOperation(
              env.rtB,
              env.authB,
              admissionFor(wA, 'race-A', '500000'),
            )
          ).status,
          'conflict',
        );
        assert.equal((await readCounts(admin, p.db, mig(p))).operations, 1);

        // Two reserves race on ordinals; distinct physical keys under one logical parent stay separate.
        const adm = admissionFor(wA, 'race-A', '600000');
        void adm;
        const stored = (
          await rows<{ b: { executionInvocationId: string }; e: string }>(
            p,
            `SELECT execution_binding AS b, to_char(expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS e FROM usage_operation WHERE id = $1`,
            [opId],
          )
        )[0]!;
        const racing = admissionFor(wA, 'race-A', '600000', {
          executionInvocationId: stored.b.executionInvocationId,
          expiresAt: stored.e,
        });
        const i1 = attemptInputs(racing, opId, 1, '100000');
        const i2 = attemptInputs(racing, opId, 2, '100000');
        const [r1, r2] = await Promise.all([
          reserveAttempt(env.rtA, env.auth, opId, i1.binding, i1.quote),
          reserveAttempt(env.rtB, env.authB, opId, i2.binding, i2.quote),
        ]);
        assert.equal(r1.status, 'reserved');
        assert.equal(r2.status, 'reserved');
        assert.deepEqual(
          [
            field({ o: String((r1 as { ordinal: number }).ordinal) }, 'o'),
            String((r2 as { ordinal: number }).ordinal),
          ].sort(),
          ['1', '2'],
        );
        const view2 = await inspectOperation(
          env.rtA,
          { by: 'id', operationId: opId },
          {
            actorId: wA.actorId,
            accountId: wA.accountId,
            purpose: 'fixture-purpose',
          },
        );
        assert.deepEqual(view2?.totals, {
          settledMicrousd: '0',
          pendingMicrousd: '200000',
          unreservedMicrousd: '400000',
          holdMicrousd: '600000',
        });
        // Exact replay: same reservation, no new count. Same physical key with a different logical parent conflicts.
        assert.deepEqual(
          await reserveAttempt(env.rtA, env.auth, opId, i1.binding, i1.quote),
          {
            status: 'sameReservation',
            attemptId: field(r1, 'attemptId'),
            ordinal: (r1 as { ordinal: number }).ordinal,
          },
        );
        const altered = attemptInputs(racing, opId, 1, '100000');
        assert.equal(
          (
            await reserveAttempt(
              env.rtA,
              env.auth,
              opId,
              { ...altered.binding, logicalAttemptId: 'other-logical' },
              altered.quote,
            )
          ).status,
          'conflict',
        );
        // Cap exceeded is a confirmed abort with no partial rows.
        const big = attemptInputs(racing, opId, 3, '500000');
        assert.deepEqual(
          await reserveAttempt(env.rtA, env.auth, opId, big.binding, big.quote),
          { status: 'denied', reason: 'cap_exceeded' },
        );
        assert.equal((await readCounts(admin, p.db, mig(p))).attempts, 2);
        // Possibly-sent unique backstop: two committed rows in one lane cannot exist.
        await withClient(mig(p), async (c) => {
          await assert.rejects(
            c.query(
              `UPDATE usage_attempt SET state = 'dispatch_committed', dispatch_committed_at = now(), permit_expires_at = now() + interval '1 minute' WHERE operation_id = $1`,
              [opId],
            ),
            (e: { code?: string }) => e.code === '23505',
          );
        });
        // A released ordinal is never reused.
        const release2 = await observe(env, field(r2, 'attemptId'), i2, {
          kind: 'release_reserved',
          amount: null,
          effectId: null,
        });
        assert.equal(release2.status, 'applied');
        const i4 = attemptInputs(racing, opId, 4, '100000');
        const r4 = await reserveAttempt(
          env.rtA,
          env.auth,
          opId,
          i4.binding,
          i4.quote,
        );
        assert.equal((r4 as { ordinal: number }).ordinal, 3);
        assert.equal(
          (
            await closeOperation(
              env.rtA,
              {
                executionInvocationId: stored.b.executionInvocationId,
                expectedBindingDigest: canonicalDigest(stored.b),
              },
              opId,
              'race over',
            )
          ).status,
          'closed',
        );
        // A closed operation reserves nothing new.
        const i5 = attemptInputs(racing, opId, 5, '100000');
        assert.deepEqual(
          await reserveAttempt(env.rtA, env.auth, opId, i5.binding, i5.quote),
          { status: 'denied', reason: 'operation_closed' },
        );
        // Raise the platform cap for everything that follows (cap-only change keeps rule semantics).
        const rules = [
          LIFETIME('p-life', '1000000000000'),
          LOCAL_DAY('p-day', '1000000000000'),
        ];
        assert.equal(
          (
            await executeAdminCommand(
              env.op,
              operatorAuthority,
              cmd({
                kind: 'publish_policy',
                laneId,
                scopeKind: 'platform',
                scopeKey: 'platform',
                expectedRevision: '1',
                rules,
              }),
            )
          ).status,
          'applied',
        );
        // Open envelopes hold their cap against the account lifetime rule, so later subtests that keep
        // several envelopes open need account headroom too (cap-only change, same rule keys).
        for (const w of [wA]) {
          assert.equal(
            (
              await executeAdminCommand(
                env.op,
                operatorAuthority,
                cmd({
                  kind: 'publish_policy',
                  laneId,
                  scopeKind: 'account',
                  scopeKey: w.accountId,
                  expectedRevision: '1',
                  rules: [LIFETIME('a-life', '1000000000000')],
                }),
              )
            ).status,
            'applied',
          );
        }
        wA = await refresh(p, wA);
        wB = await refresh(p, wB);
      },
    );

    await t.test('Exact arithmetic and scope', async () => {
      const dec = await rows(
        p,
        `SELECT ceil(0.0000001::numeric * 1000000)::text AS one, (0.0000001::numeric + 0.0000001::numeric)::text AS sum, (99999999999999999999::numeric * 1000000)::text AS big`,
      );
      assert.deepEqual(dec[0], {
        one: '1',
        sum: '0.0000002',
        big: '99999999999999999999000000',
      });
      // Two submicro charges debit 2 (per-attempt ceil), equivalent spellings never double debit.
      const c1 = await committedAttempt(env, wA, 'ar-1', '500000');
      assert.equal(
        (await clean(env, c1.attemptId, c1.inputs, '0.0000001')).status,
        'applied',
      );
      const again = await observe(env, c1.attemptId, c1.inputs, {
        amount: '1e-7',
        effectId: `eff-${c1.inputs.binding.physicalDispatchKey}`,
        tag: 'spelling-2',
      });
      assert.equal(again.status, 'applied');
      assert.equal(
        (
          await observe(env, c1.attemptId, c1.inputs, {
            amount: '0.00000010',
            effectId: `eff-${c1.inputs.binding.physicalDispatchKey}`,
            tag: 'spelling-3',
          })
        ).status,
        'applied',
      );
      assert.deepEqual(await holds(p, c1.attemptId), []);
      const second = await newReserved(env, wA, c1.adm, c1.opId, 2, '100000');
      assert.equal(
        (await authorized(env, c1.adm, second.attemptId, second.inputs)).status,
        'authorized',
      );
      assert.equal(
        (
          await observe(env, second.attemptId, second.inputs, {
            amount: '0.0000001',
            effectId: 'eff-ar-1-b',
          })
        ).status,
        'applied',
      );
      const tot = await inspectOperation(
        env.rtA,
        { by: 'id', operationId: c1.opId },
        {
          actorId: wA.actorId,
          accountId: wA.accountId,
          purpose: 'fixture-purpose',
        },
      );
      assert.equal(tot?.totals.settledMicrousd, '2');
      assert.equal(
        (
          await rows(
            p,
            `SELECT sum(ceil(actual_usd * 1000000))::text AS s, (sum(actual_usd))::text AS exact FROM usage_attempt WHERE operation_id = $1`,
            [c1.opId],
          )
        )[0]?.exact,
        '0.0000002',
      );
      for (const [i, bad] of ['-1', 'NaN', '1e19', '1e-19', '1,5'].entries()) {
        const c = await committedAttempt(env, wA, `ar-bad-${i}`, '500000');
        await clean(env, c.attemptId, c.inputs, bad);
        const row = await attemptRow(p, c.attemptId);
        assert.equal(row.state, 'uncertain', `invalid ${bad} must not settle`);
        assert.equal(row.actual_usd, null);
        assert.ok((await holds(p, c.attemptId)).includes('malformed_evidence'));
        await resolveUnsettled(c);
      }

      // Window arithmetic with controlled `now` over one real settled attempt shifted by the owner.
      const unit = await committedAttempt(env, wB, 'ar-window', '500000');
      await clean(env, unit.attemptId, unit.inputs, '0.5');
      await ackAndResume(unit.attemptId, 'overrun-or-none');
      const inWindow = async (
        at: string,
        now: string,
        rule: Parameters<typeof projectRule>[1],
      ): Promise<boolean> => {
        await rows(
          p,
          `UPDATE usage_attempt SET dispatch_committed_at = $2::timestamptz WHERE id = $1`,
          [unit.attemptId, at],
        );
        const settled = await env.rtA.transaction((tx) =>
          projectRule(
            tx,
            rule,
            { kind: 'account', key: wB.accountId },
            now,
            'scripted',
          ),
        );
        return settled.settledInWindow === 500000n;
      };
      const day = LOCAL_DAY('d', '1');
      assert.equal(
        await inWindow('2026-03-28T22:00:00Z', '2026-03-29T12:00:00Z', day),
        true,
        'DST short day start inclusive',
      );
      assert.equal(
        await inWindow(
          '2026-03-28T21:59:59.999999Z',
          '2026-03-29T12:00:00Z',
          day,
        ),
        false,
      );
      assert.equal(
        await inWindow(
          '2026-03-29T20:59:59.999999Z',
          '2026-03-29T12:00:00Z',
          day,
        ),
        true,
      );
      assert.equal(
        await inWindow('2026-03-29T21:00:00Z', '2026-03-29T12:00:00Z', day),
        false,
        '23-hour day ends at 21:00Z',
      );
      assert.equal(
        await inWindow('2026-10-25T21:30:00Z', '2026-10-25T12:00:00Z', day),
        true,
        '25-hour day still open at 21:30Z',
      );
      assert.equal(
        await inWindow('2026-10-25T22:00:00Z', '2026-10-25T12:00:00Z', day),
        false,
      );
      const fixed = {
        key: 'f',
        limitMicrousd: '1',
        window: {
          kind: 'anchored_duration',
          durationSeconds: 3600,
          anchor: '2026-01-01T00:00:00Z',
        },
      } as const;
      assert.equal(
        await inWindow('2026-01-01T05:00:00Z', '2026-01-01T05:30:00Z', fixed),
        true,
      );
      assert.equal(
        await inWindow(
          '2026-01-01T04:59:59.999Z',
          '2026-01-01T05:30:00Z',
          fixed,
        ),
        false,
      );
      assert.equal(
        await inWindow('2026-01-01T06:00:00Z', '2026-01-01T05:30:00Z', fixed),
        false,
      );
      const rolling = {
        key: 'r',
        limitMicrousd: '1',
        window: { kind: 'rolling', durationSeconds: 3600 },
      } as const;
      assert.equal(
        await inWindow('2026-01-01T04:30:00Z', '2026-01-01T05:30:00Z', rolling),
        false,
        'lower bound open',
      );
      assert.equal(
        await inWindow(
          '2026-01-01T04:30:00.000001Z',
          '2026-01-01T05:30:00Z',
          rolling,
        ),
        true,
      );
      assert.equal(
        await inWindow('2026-01-01T05:30:00Z', '2026-01-01T05:30:00Z', rolling),
        true,
        'upper bound closed',
      );
      assert.equal(
        await inWindow(
          '2026-01-01T05:30:00.000001Z',
          '2026-01-01T05:30:00Z',
          rolling,
        ),
        false,
      );
      // Holds span rollover: an open operation's H counts regardless of the rule period.
      const open = await newOp(env, wB, 'ar-hold', '300000');
      const h1 = await env.rtA.transaction((tx) =>
        projectRule(
          tx,
          day,
          { kind: 'account', key: wB.accountId },
          '2026-06-01T12:00:00Z',
          'scripted',
        ),
      );
      const h2 = await env.rtA.transaction((tx) =>
        projectRule(
          tx,
          day,
          { kind: 'account', key: wB.accountId },
          '2031-01-01T12:00:00Z',
          'scripted',
        ),
      );
      assert.equal(h1.held, h2.held);
      assert.ok(h1.held >= 300000n);
      void open;
      await rows(
        p,
        `UPDATE usage_attempt SET dispatch_committed_at = now() WHERE id = $1`,
        [unit.attemptId],
      );

      // Lower caps and additive rules apply against prior history; removal and unsupported windows are refused.
      const lowAcct = await setupWorld(
        p,
        env.op,
        { platformLifetime: '1000000000000', accountLifetime: '300000' },
        { laneId },
      );
      assert.deepEqual(
        (await newOp(env, await refresh(p, lowAcct), 'ar-low', '400000')).r,
        { status: 'denied', reason: 'rule_headroom' },
      );
      assert.equal(
        (await newOp(env, await refresh(p, lowAcct), 'ar-ok', '300000')).r
          .status,
        'opened',
      );
      const additive = [
        LIFETIME('a-life', '900000'),
        {
          key: 'a-small',
          limitMicrousd: '1',
          selector: { purpose: 'fixture-purpose' },
          window: { kind: 'lifetime' },
        },
      ];
      assert.equal(
        (
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({
              kind: 'publish_policy',
              laneId,
              scopeKind: 'account',
              scopeKey: wB.accountId,
              expectedRevision: '1',
              rules: additive,
            }),
          )
        ).status,
        'applied',
      );
      assert.deepEqual(
        (await newOp(env, await refresh(p, wB), 'ar-additive', '1000')).r,
        { status: 'denied', reason: 'rule_headroom' },
      );
      assert.deepEqual(
        await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'publish_policy',
            laneId,
            scopeKind: 'account',
            scopeKey: wB.accountId,
            expectedRevision: '2',
            rules: [LIFETIME('a-life', '900000')],
          }),
        ),
        { status: 'denied', reason: 'rule_removed' },
      );
      assert.deepEqual(
        await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'publish_policy',
            laneId,
            scopeKind: 'account',
            scopeKey: wB.accountId,
            expectedRevision: '2',
            rules: [
              LIFETIME('a-life', '900000'),
              { key: 'm', limitMicrousd: '1', window: { kind: 'monthly' } },
            ],
          }),
        ),
        { status: 'denied', reason: 'invalid_input' },
      );
      // A story needs no policy of its own, and no new one is accepted.
      const sw = await setupWorld(
        p,
        env.op,
        {
          platformLifetime: '1000000000000',
          accountLifetime: '900000',
          storyId: 'story-1',
        },
        { laneId },
      );
      assert.equal(
        (await newOp(env, await refresh(p, sw), 'ar-story-none', '1000')).r
          .status,
        'opened',
      );
      assert.deepEqual(
        await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'publish_policy',
            laneId,
            scopeKind: 'story',
            scopeKey: 'story-1',
            expectedRevision: '0',
            rules: [],
          }),
        ),
        { status: 'denied', reason: 'story_policy_retired' },
      );
      // The additive-rule case left wB over its one-microUSD rule, which correctly blocks lane resume.
      // Raising limits (same keys, no removal) restores a usable lane for the later subtests.
      assert.equal(
        (
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({
              kind: 'publish_policy',
              laneId,
              scopeKind: 'account',
              scopeKey: wB.accountId,
              expectedRevision: '2',
              rules: [
                LIFETIME('a-life', '1000000000000'),
                {
                  key: 'a-small',
                  limitMicrousd: '1000000000000',
                  selector: { purpose: 'fixture-purpose' },
                  window: { kind: 'lifetime' },
                },
              ],
            }),
          )
        ).status,
        'applied',
      );
      wA = await refresh(p, wA);
      wB = await refresh(p, wB);
    });

    // Acknowledge any holds of an attempt and resume; used to keep the shared lane usable.
    async function ackAndResume(
      attemptId: string,
      _why: string,
    ): Promise<void> {
      const incidents = await rows<{ id: string }>(
        p,
        `SELECT id FROM usage_observation WHERE attempt_id = $1 AND requires_hold AND NOT EXISTS (SELECT 1 FROM usage_admin_action x WHERE x.kind = 'acknowledge_incident' AND x.incident_id = usage_observation.id)`,
        [attemptId],
      );
      for (const i of incidents) {
        const lane = await laneRevision(p, laneId);
        const r = await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'acknowledge_incident',
            laneId,
            attemptId,
            incidentId: i.id,
            expectedRevision: lane.revision,
          }),
        );
        assert.equal(r.status, 'applied', JSON.stringify(r));
      }
      const lane = await laneRevision(p, laneId);
      if (
        (
          await rows<{ n: number }>(
            p,
            `SELECT count(*)::int n FROM usage_observation WHERE requires_hold`,
          )
        )[0]?.n
      ) {
        const r = await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({ kind: 'resume_lane', laneId, expectedRevision: lane.revision }),
        );
        assert.equal(r.status, 'applied', JSON.stringify(r));
      }
    }
    // Resolve an unsettled, held attempt with operator zero-final after fencing (close + verified abort).
    async function resolveUnsettled(
      c: Awaited<ReturnType<typeof committedAttempt>>,
    ): Promise<void> {
      const stored = (
        await rows<{ b: { executionInvocationId: string } }>(
          p,
          `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
          [c.opId],
        )
      )[0]!.b;
      await closeOperation(
        env.rtA,
        {
          executionInvocationId: stored.executionInvocationId,
          expectedBindingDigest: canonicalDigest(stored),
        },
        c.opId,
        'fence',
      );
      await observe(env, c.attemptId, c.inputs, {
        kind: 'verified_pre_send_abort',
        amount: null,
        effectId: null,
        source: 'guard',
      });
      await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'reconcile_attempt',
          laneId,
          attemptId: c.attemptId,
          observation: observationFor(c.inputs.binding, {
            amount: '0',
            effectId: null,
            source: 'operator',
            tag: 'zero',
          }),
        }),
      );
      const row = await attemptRow(p, c.attemptId);
      assert.equal(row.state, 'settled');
      await ackAndResume(c.attemptId, 'unsettled');
    }

    await t.test('Permit and authority race', async () => {
      wA = await refresh(p, wA);
      // Competing authorizers on one lane: exactly one fresh permit, exactly one fake send.
      const o1 = await newOp(env, wA, 'pm-1', '500000');
      const o2 = await newOp(env, wA, 'pm-2', '500000');
      const a1 = await newReserved(env, wA, o1.adm, o1.id, 1);
      const a2 = await newReserved(env, wA, o2.adm, o2.id, 1);
      const [x, y] = await Promise.all([
        authorized(env, o1.adm, a1.attemptId, a1.inputs, env.rtA, env.auth),
        authorized(env, o2.adm, a2.attemptId, a2.inputs, env.rtB, env.authB),
      ]);
      const wins = [x, y].filter((r) => r.status === 'authorized');
      assert.equal(wins.length, 1, JSON.stringify([x.status, y.status]));
      const winner =
        x.status === 'authorized'
          ? { r: x, i: a1.inputs, id: a1.attemptId }
          : { r: y as typeof x, i: a2.inputs, id: a2.attemptId };
      const loser = x.status === 'authorized' ? y : x;
      assert.equal(loser.status, 'denied');
      assert.ok(winner.r.status === 'authorized');
      const before = env.sender.count;
      const ok = sendOnce(
        env,
        winner.r as unknown as { permit: DispatchPermit },
        winner.i,
      );
      assert.equal(ok.status, 'consumed');
      assert.equal(env.sender.count, before + 1);
      assert.equal(
        sendOnce(
          env,
          winner.r as unknown as { permit: DispatchPermit },
          winner.i,
        ).status,
        'denied',
        'duplicate consume',
      );
      assert.equal(env.sender.count, before + 1);
      // Restart/readback/replay of an already committed attempt never reaches a permit.
      const replay = await authorized(
        env,
        o1.adm,
        winner.id,
        winner.i,
        env.rtB,
        env.authB,
      );
      assert.deepEqual(replay, { status: 'denied', reason: 'not_reserved' });
      assert.equal((await readCounts(admin, p.db, mig(p))).permits >= 1, true);
      assert.equal(env.sender.count, before + 1);
      await clean(env, winner.id, winner.i);
      // Other reserved attempt: abort/expired/foreign/cloned/wrong wire/wrong binding spend or reject the permit with zero sends.
      const spend = async (
        label: string,
        mutate: (
          p: { permit: object },
          i: AttemptInputs,
        ) => {
          permit: object;
          binding?: AttemptInputs['binding'];
          wire?: Uint8Array;
          signal?: AbortSignal;
          wait?: number;
        },
      ) => {
        const c = await committedAttempt(
          env,
          wA,
          `pm-${label}`,
          '500000',
          '100000',
        );
        const m = mutate({ permit: c.authz.permit }, c.inputs);
        if (m.wait) {
          await sleep(m.wait);
        }
        const b = env.sender.count;
        const res = env.sender.send(
          m.permit as never,
          m.binding ?? c.inputs.binding,
          m.signal ?? new AbortController().signal,
          m.wire ?? c.inputs.wire,
        );
        assert.equal(res.status, 'denied', label);
        assert.equal(env.sender.count, b, `${label}: zero sends`);
        await clean(env, c.attemptId, c.inputs);
        return res;
      };
      const wire = await spend('wire', (g) => ({
        permit: g.permit,
        wire: new TextEncoder().encode('different bytes'),
      }));
      assert.deepEqual(wire, { status: 'denied', reason: 'wire_mismatch' });
      assert.deepEqual(
        await spend('bind', (g, i) => ({
          permit: g.permit,
          binding: { ...i.binding, logicalAttemptId: 'forged' },
        })),
        { status: 'denied', reason: 'binding_mismatch' },
      );
      const ac = new AbortController();
      ac.abort();
      assert.deepEqual(
        await spend('abort', (g) => ({ permit: g.permit, signal: ac.signal })),
        { status: 'denied', reason: 'aborted' },
      );
      assert.deepEqual(
        await spend('clone', (g) => ({
          permit: Object.assign(
            Object.create(Object.getPrototypeOf(g.permit)),
            g.permit,
          ),
        })),
        { status: 'denied', reason: 'unknown_permit' },
      );
      assert.deepEqual(await spend('foreign', () => ({ permit: {} })), {
        status: 'denied',
        reason: 'unknown_permit',
      });
      {
        const o = await newOp(env, wA, 'pm-expire', '500000');
        const r = await newReserved(env, wA, o.adm, o.id, 1);
        const a = await authorized(
          env,
          o.adm,
          r.attemptId,
          r.inputs,
          env.rtA,
          env.auth,
          1500,
        );
        assert.equal(a.status, 'authorized');
        await sleep(1800);
        const b = env.sender.count;
        assert.deepEqual(
          env.sender.send(
            (a as unknown as { permit: DispatchPermit }).permit,
            r.inputs.binding,
            new AbortController().signal,
            r.inputs.wire,
          ),
          { status: 'denied', reason: 'expired' },
        );
        assert.equal(env.sender.count, b);
        await clean(env, r.attemptId, r.inputs);
      }
      // Close/release versus authorize, both orderings.
      const k1 = await newOp(env, wA, 'pm-close-first', '500000');
      const kr = await newReserved(env, wA, k1.adm, k1.id, 1);
      const inv = (
        await rows<{ b: { executionInvocationId: string } }>(
          p,
          `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
          [k1.id],
        )
      )[0]!.b;
      const trust = {
        executionInvocationId: inv.executionInvocationId,
        expectedBindingDigest: canonicalDigest(inv),
      };
      assert.deepEqual(await closeOperation(env.rtA, trust, k1.id, 'first'), {
        status: 'closed',
        operationId: k1.id,
        releasedAttempts: 1,
      });
      assert.equal(
        (await authorized(env, k1.adm, kr.attemptId, kr.inputs)).status,
        'denied',
      );
      assert.equal((await attemptRow(p, kr.attemptId)).state, 'released');
      const k2 = await committedAttempt(env, wA, 'pm-auth-first', '500000');
      const inv2 = (
        await rows<{ b: { executionInvocationId: string } }>(
          p,
          `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
          [k2.opId],
        )
      )[0]!.b;
      assert.deepEqual(
        await closeOperation(
          env.rtA,
          {
            executionInvocationId: inv2.executionInvocationId,
            expectedBindingDigest: canonicalDigest(inv2),
          },
          k2.opId,
          'later',
        ),
        { status: 'closed', operationId: k2.opId, releasedAttempts: 0 },
      );
      assert.equal(
        (await attemptRow(p, k2.attemptId)).state,
        'dispatch_committed',
      );
      assert.deepEqual(
        await closeOperation(
          env.rtA,
          {
            executionInvocationId: randomUUID(),
            expectedBindingDigest: canonicalDigest(inv2),
          },
          k2.opId,
          'observer',
        ),
        { status: 'denied', reason: 'not_owner' },
      );
      await clean(env, k2.attemptId, k2.inputs);

      // Owner revoke before T2: the writer holds the actor key; authorization waits, then is refused.
      const r1 = await newOp(env, wA, 'pm-revoke-before', '500000');
      const rr = await newReserved(env, wA, r1.adm, r1.id, 1);
      const writer = await OwnerWriter.begin(p, 'fx-writer', [
        lockKey('actor', wA.actorId),
      ]);
      const pending = authorized(
        env,
        r1.adm,
        rr.attemptId,
        rr.inputs,
        env.rtA,
        env.auth,
      );
      await waitBlocked(admin, 'fx-rt-a');
      await writer.query(
        `UPDATE ${AUTH}.actor_root SET active = false, revision = revision + 1 WHERE actor_id = $1`,
        [wA.actorId],
      );
      await writer.commit();
      assert.deepEqual(await pending, {
        status: 'denied',
        reason: 'authority_refused',
      });
      assert.equal((await attemptRow(p, rr.attemptId)).state, 'reserved');
      await withClient(p.urlOf(FX_OWNER), (c) =>
        c.query(
          `UPDATE ${AUTH}.actor_root SET active = true WHERE actor_id = $1`,
          [wA.actorId],
        ),
      );

      // Authorization first, revoke second: the committed liability survives the later revoke.
      let entered!: () => void;
      const inside = new Promise<void>((r) => (entered = r));
      let free!: () => void;
      const gate = new Promise<void>((r) => (free = r));
      const sendsInside: number[] = [];
      env.auth.afterLock = async (tx) => {
        const held = await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted`,
        );
        assert.ok(
          Number(held.rows[0]?.n) >= 4,
          'finance lock and ordered root key locks are held in this transaction',
        );
        sendsInside.push(env.sender.count);
        entered();
        await gate;
      };
      const pend2 = authorized(
        env,
        r1.adm,
        rr.attemptId,
        rr.inputs,
        env.rtA,
        env.auth,
      );
      await inside;
      const writerP = OwnerWriter.begin(p, 'fx-writer-2', [
        lockKey('actor', wA.actorId),
      ]);
      await waitBlocked(admin, 'fx-writer-2');
      free();
      const got = await pend2;
      assert.equal(got.status, 'authorized');
      assert.equal(
        sendsInside[0],
        env.sender.count,
        'no external effect under lock',
      );
      const w2 = await writerP;
      await w2.query(
        `UPDATE ${AUTH}.actor_root SET active = false WHERE actor_id = $1`,
        [wA.actorId],
      );
      await w2.commit();
      assert.equal(
        (await attemptRow(p, rr.attemptId)).state,
        'dispatch_committed',
        'later revoke cannot erase committed liability',
      );
      await withClient(p.urlOf(FX_OWNER), (c) =>
        c.query(
          `UPDATE ${AUTH}.actor_root SET active = true WHERE actor_id = $1`,
          [wA.actorId],
        ),
      );
      await clean(env, rr.attemptId, rr.inputs);

      // Absence predicate: a missing root denies; a concurrent insert holding the key lock is seen after the wait.
      const lateActor = 'actor-late';
      assert.deepEqual(
        (await newOp(env, wA, 'pm-absent', '1000', { actorId: lateActor })).r,
        { status: 'denied', reason: 'authority_refused' },
      );
      const ins = await OwnerWriter.begin(p, 'fx-writer-3', [
        lockKey('actor', lateActor),
      ]);
      const openLate = newOp(env, wA, 'pm-late', '1000', {
        actorId: lateActor,
      });
      await waitBlocked(admin, 'fx-rt-a');
      await ins.query(
        `INSERT INTO ${AUTH}.actor_root VALUES ($1, true, 1, 0)`,
        [lateActor],
      );
      await ins.commit();
      assert.equal((await openLate).r.status, 'opened');
      // Delete likewise denies later authorization.
      await withClient(p.urlOf(FX_OWNER), (c) =>
        c.query(`DELETE FROM ${AUTH}.actor_root WHERE actor_id = $1`, [
          lateActor,
        ]),
      );
      assert.deepEqual(
        (await newOp(env, wA, 'pm-deleted', '1000', { actorId: lateActor })).r,
        { status: 'denied', reason: 'authority_refused' },
      );
      // An unrelated root writer never needs the finance lock.
      await withClient(mig(p), async (holder) => {
        await holder.query('BEGIN');
        await holder.query('SELECT pg_advisory_xact_lock(714092631::bigint)');
        await withClient(p.urlOf(FX_OWNER), async (w) => {
          await w.query(`SET lock_timeout = '1s'`);
          await w.query(
            `INSERT INTO ${AUTH}.actor_root VALUES ('unrelated', true, 1, 0)`,
          );
        });
        await holder.query('ROLLBACK');
      });
    });

    await t.test(
      'Ambiguous commit: real before/after COMMIT loss, authoritative readback, no remint, no duplicate',
      async () => {
        wA = await refresh(p, wA);
        // Authorization before-server: nothing committed, no permit; a fresh later authorization is the only mint.
        const o = await newOp(env, wA, 'am-auth', '500000');
        const r = await newReserved(env, wA, o.adm, o.id, 1);
        const before = (await readCounts(admin, p.db, mig(p))).permits;
        faults.arm('before-server');
        const lost1 = await authorizeDispatch(
          proxyRt.db,
          env.auth,
          r.attemptId,
          r.inputs.binding,
          new AbortController().signal,
          new Date(Date.now() + 60_000).toISOString(),
        );
        assert.deepEqual(lost1, { status: 'commitUnknown' });
        assert.equal(faults.evidence.fired, 'before-server');
        assert.equal(faults.evidence.sawCommandComplete, false);
        assert.equal(
          faults.evidence.unsupported,
          undefined,
          'driver framing must be simple-query COMMIT',
        );
        assert.equal((await attemptRow(p, r.attemptId)).state, 'reserved');
        assert.equal((await readCounts(admin, p.db, mig(p))).permits, before);
        // After-server: committed, ACK lost, still zero permits locally and no remint.
        faults.arm('after-server');
        const lost2 = await authorizeDispatch(
          proxyRt.db,
          env.auth,
          r.attemptId,
          r.inputs.binding,
          new AbortController().signal,
          new Date(Date.now() + 60_000).toISOString(),
        );
        assert.deepEqual(lost2, { status: 'commitUnknown' });
        assert.equal(faults.evidence.fired, 'after-server');
        assert.equal(
          faults.evidence.sawCommandComplete,
          true,
          'the backend COMMIT CommandComplete was withheld from the client',
        );
        assert.equal(
          (await attemptRow(p, r.attemptId)).state,
          'dispatch_committed',
        );
        assert.equal(
          (await readCounts(admin, p.db, mig(p))).permits,
          before + 1,
        );
        assert.deepEqual(await authorized(env, o.adm, r.attemptId, r.inputs), {
          status: 'denied',
          reason: 'not_reserved',
        });
        assert.equal(env.sender.count, env.consumed.length);

        // Settlement lost ACK: exact readback, the retry is an idempotent replay with one debit.
        faults.arm('after-server');
        const obs = observationFor(r.inputs.binding, {
          amount: '0.000300',
          effectId: 'eff-am-auth',
        });
        const s1 = await observeAttempt(
          proxyRt.db,
          evidenceSource,
          r.attemptId,
          correlationOf(r.inputs.binding),
          obs,
        );
        assert.deepEqual(s1, { status: 'commitUnknown' });
        assert.equal((await attemptRow(p, r.attemptId)).state, 'settled');
        const s2 = await observeAttempt(
          env.rtA,
          evidenceSource,
          r.attemptId,
          correlationOf(r.inputs.binding),
          obs,
        );
        assert.equal(s2.status, 'applied');
        assert.equal((s2 as { replay: boolean }).replay, true);
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_observation WHERE attempt_id = $1`,
              [r.attemptId],
            )
          )[0]?.n,
          1,
        );

        // Open before/after, reserve after, close after.
        const adm = admissionFor(wA, 'am-open', '300000');
        faults.arm('before-server');
        assert.deepEqual(await openOperation(proxyRt.db, env.auth, adm), {
          status: 'commitUnknown',
        });
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_operation WHERE task_id = 'am-open'`,
            )
          )[0]?.n,
          0,
        );
        faults.arm('after-server');
        assert.deepEqual(await openOperation(proxyRt.db, env.auth, adm), {
          status: 'commitUnknown',
        });
        const again = await openOperation(env.rtA, env.auth, adm);
        assert.equal(again.status, 'sameOperation');
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_operation WHERE task_id = 'am-open'`,
            )
          )[0]?.n,
          1,
        );
        const opId = field(again, 'operationId');
        const ri = attemptInputs(adm, opId, 1, '100000');
        faults.arm('after-server');
        assert.deepEqual(
          await reserveAttempt(
            proxyRt.db,
            env.auth,
            opId,
            ri.binding,
            ri.quote,
          ),
          { status: 'commitUnknown' },
        );
        const re = await reserveAttempt(
          env.rtA,
          env.auth,
          opId,
          ri.binding,
          ri.quote,
        );
        assert.equal(re.status, 'sameReservation');
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_attempt WHERE operation_id = $1`,
              [opId],
            )
          )[0]?.n,
          1,
        );
        const trust = {
          executionInvocationId: adm.executionInvocationId,
          expectedBindingDigest: canonicalDigest({
            executionInvocationId: adm.executionInvocationId,
          }),
        };
        faults.arm('after-server');
        assert.deepEqual(
          await closeOperation(proxyRt.db, trust, opId, 'lost'),
          { status: 'commitUnknown' },
        );
        assert.deepEqual(await closeOperation(env.rtA, trust, opId, 'lost'), {
          status: 'sameClose',
          operationId: opId,
        });
        assert.deepEqual(
          await closeOperation(env.rtA, trust, opId, 'different reason'),
          { status: 'conflict' },
        );
        void proxyOp;
      },
    );

    await t.test('Receipt truth and claims', async () => {
      wA = await refresh(p, wA);
      // Valid/invalid/cancelled results are charged identically.
      const amounts: string[] = [];
      for (const kind of ['valid', 'invalid', 'cancelled']) {
        const c = await committedAttempt(env, wA, `rc-${kind}`, '500000');
        await observe(env, c.attemptId, c.inputs, {
          amount: '0.00025',
          effectId: `eff-rc-${kind}`,
          measurements: [{ state: 'known', name: 'result', value: kind }],
        });
        amounts.push((await attemptRow(p, c.attemptId)).actual_usd ?? 'none');
        assert.equal((await attemptRow(p, c.attemptId)).state, 'settled');
      }
      assert.deepEqual(amounts, ['0.00025', '0.00025', '0.00025']);
      // Full overrun above bound is recorded exactly and held.
      const over = await committedAttempt(
        env,
        wA,
        'rc-over',
        '500000',
        '100000',
      );
      await clean(env, over.attemptId, over.inputs, '0.5');
      assert.equal((await attemptRow(p, over.attemptId)).actual_usd, '0.5');
      assert.ok((await holds(p, over.attemptId)).includes('overrun'));
      assert.equal(
        (await newOp(env, wA, 'rc-blocked', '1000')).r.status,
        'denied',
      );
      const insp = await inspectOperation(
        env.rtA,
        { by: 'id', operationId: over.opId },
        {
          actorId: wA.actorId,
          accountId: wA.accountId,
          purpose: 'fixture-purpose',
        },
      );
      assert.equal(insp?.held, true);
      assert.deepEqual(Object.keys(insp ?? {}).sort(), [
        'attempts',
        'closedToNew',
        'disposition',
        'held',
        'operationId',
        'taskId',
        'taskNamespace',
        'totals',
      ]);
      await ackAndResume(over.attemptId, 'overrun');
      // Known charge with missing required metering is booked and held.
      const meter = await committedAttempt(
        env,
        wA,
        'rc-meter',
        '500000',
        '100000',
        [{ state: 'known', unit: 'tokens', maximum: '1000' }],
      );
      await clean(env, meter.attemptId, meter.inputs, '0.0001');
      assert.equal((await attemptRow(p, meter.attemptId)).state, 'settled');
      assert.ok((await holds(p, meter.attemptId)).includes('missing_metering'));
      await observe(env, meter.attemptId, meter.inputs, {
        amount: '0.0001',
        effectId: `eff-${meter.inputs.binding.physicalDispatchKey}`,
        measurements: [{ state: 'known', name: 'tokens', value: '10' }],
        tag: 'metered',
      });
      await ackAndResume(meter.attemptId, 'metering verified');
      // Partial, missing ID, uncertain finality retain P and never settle.
      for (const [name, o] of [
        [
          'partial',
          {
            kind: 'partial' as const,
            amount: '0.00001',
            effectId: null,
            final: false,
          },
        ],
        ['noid', { amount: '0.00001', effectId: null }],
        ['notfinal', { amount: '0.00001', effectId: 'eff-nf', final: false }],
      ] as const) {
        const c = await committedAttempt(env, wA, `rc-${name}`, '500000');
        await observe(env, c.attemptId, c.inputs, o);
        const row = await attemptRow(p, c.attemptId);
        assert.equal(row.state === 'settled', false, name);
        const v = await inspectOperation(
          env.rtA,
          { by: 'id', operationId: c.opId },
          {
            actorId: wA.actorId,
            accountId: wA.accountId,
            purpose: 'fixture-purpose',
          },
        );
        assert.equal(v?.totals.settledMicrousd, '0');
        assert.equal(v?.totals.pendingMicrousd, '100000');
        await resolveUnsettled(c);
      }
      // Exclusive external identity across attempts: the second claim is a conflict hold, the first cost stays.
      const first = await committedAttempt(env, wA, 'rc-id-1', '500000');
      await observe(env, first.attemptId, first.inputs, {
        amount: '0.0002',
        effectId: 'shared-eff',
      });
      const repeat = await observe(env, first.attemptId, first.inputs, {
        amount: '0.0002',
        effectId: 'shared-eff',
        tag: 'again',
      });
      assert.equal(
        (repeat as { replay: boolean }).replay,
        true,
        'compatible repeat is idempotent',
      );
      assert.equal((await attemptRow(p, first.attemptId)).actual_usd, '0.0002');
      const dup = await committedAttempt(env, wA, 'rc-id-2', '500000');
      await observe(env, dup.attemptId, dup.inputs, {
        amount: '0.0003',
        effectId: 'shared-eff',
      });
      assert.ok((await holds(p, dup.attemptId)).includes('effect_conflict'));
      assert.equal(
        (await attemptRow(p, first.attemptId)).provider_effect_id,
        'shared-eff',
      );
      assert.equal(
        (await attemptRow(p, dup.attemptId)).provider_effect_id,
        null,
      );
      assert.equal(
        (await attemptRow(p, dup.attemptId)).state,
        'dispatch_committed',
        'pending exposure preserved',
      );
      await resolveUnsettled(dup);
      // Preauth release is terminal; postcommit never releases automatically.
      const pre = await newOp(env, wA, 'rc-pre', '500000');
      const pr = await newReserved(env, wA, pre.adm, pre.id, 1);
      assert.equal(
        (
          await observe(env, pr.attemptId, pr.inputs, {
            kind: 'release_reserved',
            amount: null,
            effectId: null,
          })
        ).status,
        'applied',
      );
      assert.equal((await attemptRow(p, pr.attemptId)).state, 'released');
      assert.deepEqual(
        await authorized(env, pre.adm, pr.attemptId, pr.inputs),
        { status: 'denied', reason: 'not_reserved' },
      );
      const post = await committedAttempt(env, wA, 'rc-post', '500000');
      assert.deepEqual(
        await observe(env, post.attemptId, post.inputs, {
          kind: 'release_reserved',
          amount: null,
          effectId: null,
        }),
        { status: 'denied', reason: 'not_reserved' },
      );
      assert.equal(
        (
          await observe(env, post.attemptId, post.inputs, {
            kind: 'verified_pre_send_abort',
            amount: null,
            effectId: null,
          })
        ).status,
        'applied',
      );
      assert.equal(
        (await attemptRow(p, post.attemptId)).state,
        'dispatch_committed',
        'abort evidence alone releases nothing',
      );
      // Operator zero before the sender is fenced stays unresolved; after close it books exactly zero.
      await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'reconcile_attempt',
          laneId,
          attemptId: post.attemptId,
          observation: observationFor(post.inputs.binding, {
            amount: '0',
            effectId: null,
            source: 'operator',
            tag: 'early',
          }),
        }),
      );
      assert.notEqual((await attemptRow(p, post.attemptId)).state, 'settled');
      await resolveUnsettled(post);
      assert.equal((await attemptRow(p, post.attemptId)).actual_usd, '0');
      // Late receipt after close, revoke and restart settles by immutable correlation, minting no permit.
      const late = await committedAttempt(env, wA, 'rc-late', '500000');
      const lateInv = (
        await rows<{ b: { executionInvocationId: string } }>(
          p,
          `SELECT execution_binding AS b FROM usage_operation WHERE id = $1`,
          [late.opId],
        )
      )[0]!.b;
      await closeOperation(
        env.rtA,
        {
          executionInvocationId: lateInv.executionInvocationId,
          expectedBindingDigest: canonicalDigest(lateInv),
        },
        late.opId,
        'closed early',
      );
      await withClient(p.urlOf(FX_OWNER), (c) =>
        c.query(
          `UPDATE ${AUTH}.actor_root SET active = false WHERE actor_id = $1`,
          [wA.actorId],
        ),
      );
      const permitsBefore = (await readCounts(admin, p.db, mig(p))).permits;
      const restarted = p.open(FX_RUNTIME, 'fx-restart', 2).db;
      const settledLate = await observeAttempt(
        restarted,
        evidenceSource,
        late.attemptId,
        correlationOf(late.inputs.binding),
        observationFor(late.inputs.binding, {
          amount: '0.0004',
          effectId: 'eff-late',
        }),
      );
      assert.equal(settledLate.status, 'applied');
      assert.equal((await attemptRow(p, late.attemptId)).state, 'settled');
      assert.equal(
        (await readCounts(admin, p.db, mig(p))).permits,
        permitsBefore,
      );
      await withClient(p.urlOf(FX_OWNER), (c) =>
        c.query(
          `UPDATE ${AUTH}.actor_root SET active = true WHERE actor_id = $1`,
          [wA.actorId],
        ),
      );
    });

    await t.test(
      'H02/L01 recovery: independent acknowledgements, explicit resume, replay and lost ACK',
      async () => {
        wA = await refresh(p, wA);
        // Reset to a clean lane first.
        const lane0 = await laneRevision(p, laneId);
        void lane0;
        const mk = async (label: string) => {
          const c = await committedAttempt(env, wA, label, '500000').catch(
            async () => {
              await clearLane();
              return committedAttempt(env, wA, label, '500000');
            },
          );
          await clean(env, c.attemptId, c.inputs);
          return c;
        };
        async function clearLane(): Promise<void> {
          const unacked = await rows<{ attempt_id: string; id: string }>(
            p,
            `SELECT attempt_id, id FROM usage_observation o WHERE requires_hold AND NOT EXISTS (SELECT 1 FROM usage_admin_action x WHERE x.kind = 'acknowledge_incident' AND x.incident_id = o.id)`,
          );
          for (const u of unacked) {
            await ackAndResume(u.attempt_id, 'clear');
          }
          const lane = await laneRevision(p, laneId);
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({
              kind: 'resume_lane',
              laneId,
              expectedRevision: lane.revision,
            }),
          );
        }
        await clearLane();
        const A = await mk('h2-A');
        const B = await mk('h2-B');
        const hold = async (c: typeof A, tag: string) => {
          const r = await observe(env, c.attemptId, c.inputs, {
            kind: 'conflict',
            amount: null,
            effectId: null,
            tag,
          });
          assert.equal(r.status, 'conflict');
          return (
            await rows<{ id: string }>(
              p,
              `SELECT id FROM usage_observation WHERE attempt_id = $1 AND requires_hold`,
              [c.attemptId],
            )
          )[0]!.id;
        };
        const ia = await hold(A, 'a');
        const ib = await hold(B, 'b');
        const lane1 = await laneRevision(p, laneId);
        const ackCmd = (c: typeof A, id: string) =>
          cmd({
            kind: 'acknowledge_incident',
            laneId,
            attemptId: c.attemptId,
            incidentId: id,
            expectedRevision: lane1.revision,
          });
        const ca = ackCmd(A, ia);
        const cb = ackCmd(B, ib);
        const both = await Promise.all([
          executeAdminCommand(env.op, operatorAuthority, ca),
          executeAdminCommand(env.op, operatorAuthority, cb),
        ]);
        assert.deepEqual(
          both.map((r) => r.status),
          ['applied', 'applied'],
        );
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_admin_action WHERE kind = 'acknowledge_incident' AND incident_id = ANY($1)`,
              [[ia, ib]],
            )
          )[0]?.n,
          2,
        );
        assert.equal(
          (await executeAdminCommand(env.op, operatorAuthority, ca)).status,
          'sameCommand',
          'exact historical replay',
        );
        assert.equal(
          (
            await executeAdminCommand(env.op, operatorAuthority, {
              ...ca,
              reason: 'changed',
            })
          ).status,
          'conflict',
        );
        assert.equal(
          (
            await executeAdminCommand(env.op, operatorAuthority, {
              ...ca,
              commandId: randomUUID(),
            })
          ).status,
          'conflict',
          'competing ID for the same incident',
        );
        // All acknowledged but still fenced until a separate resume.
        assert.deepEqual((await newOp(env, wA, 'h2-fenced', '1000')).r, {
          status: 'denied',
          reason: 'resume_required',
        });
        assert.deepEqual(
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({ kind: 'resume_lane', laneId, expectedRevision: '1' }),
          ),
          { status: 'denied', reason: 'revision_mismatch' },
        );
        // Lost ACK on resume through the wire proxy; same command replays historically.
        const lane2 = await laneRevision(p, laneId);
        const resume = cmd({
          kind: 'resume_lane',
          laneId,
          expectedRevision: lane2.revision,
        });
        faults.arm('after-server');
        assert.deepEqual(
          await executeAdminCommand(proxyOp.db, operatorAuthority, resume),
          { status: 'commitUnknown' },
        );
        assert.equal(faults.evidence.sawCommandComplete, true);
        const lane3 = await laneRevision(p, laneId);
        assert.equal(BigInt(lane3.revision), BigInt(lane2.revision) + 1n);
        assert.equal(lane3.resume, lane3.revision);
        const replayed = await executeAdminCommand(
          env.op,
          operatorAuthority,
          resume,
        );
        assert.equal(replayed.status, 'sameCommand');
        assert.deepEqual(
          await laneRevision(p, laneId),
          lane3,
          'replay creates no new revision or authority',
        );
        assert.equal(
          (await newOp(env, wA, 'h2-open', '1000')).r.status,
          'opened',
        );
        // A new hold records a higher fence and again requires acknowledgement plus a new resume.
        const C = await mk('h2-C');
        const ic = await hold(C, 'c');
        assert.ok(
          BigInt(
            (
              await rows<{ r: string }>(
                p,
                `SELECT hold_lane_revision::text r FROM usage_observation WHERE id = $1`,
                [ic],
              )
            )[0]!.r,
          ) >= BigInt(lane3.revision),
        );
        const ackC = cmd({
          kind: 'acknowledge_incident',
          laneId,
          attemptId: C.attemptId,
          incidentId: ic,
          expectedRevision: lane3.revision,
        });
        faults.arm('before-server');
        assert.deepEqual(
          await executeAdminCommand(proxyOp.db, operatorAuthority, ackC),
          { status: 'commitUnknown' },
        );
        assert.equal(
          (
            await rows(
              p,
              `SELECT count(*)::int n FROM usage_admin_action WHERE id = $1`,
              [ackC.commandId],
            )
          )[0]?.n,
          0,
        );
        assert.equal(
          (await executeAdminCommand(env.op, operatorAuthority, ackC)).status,
          'applied',
        );
        assert.equal(
          (await executeAdminCommand(env.op, operatorAuthority, resume)).status,
          'sameCommand',
          'old resume never re-authorizes',
        );
        assert.deepEqual(
          (await newOp(env, wA, 'h2-after-old-resume', '1000')).r,
          { status: 'denied', reason: 'resume_required' },
        );
        // Post-final invoice dispute cannot be acknowledged; the lane stays held and original cost is unchanged.
        await clearLane();
        const D = await committedAttempt(env, wA, 'h2-D', '500000');
        const big = '99999999999999999999';
        await observe(env, D.attemptId, D.inputs, {
          amount: big,
          effectId: `eff-${D.inputs.binding.physicalDispatchKey}`,
        });
        assert.equal(
          (
            await rows(
              p,
              `SELECT ceil(actual_usd * 1000000)::text AS s FROM usage_attempt WHERE id = $1`,
              [D.attemptId],
            )
          )[0]?.s,
          '99999999999999999999000000',
          'exact beyond bigint, no aggregate cast',
        );
        assert.ok((await holds(p, D.attemptId)).includes('overrun'));
        await observe(env, D.attemptId, D.inputs, {
          amount: '9',
          effectId: `eff-${D.inputs.binding.physicalDispatchKey}`,
          tag: 'invoice',
        });
        assert.equal(
          (await attemptRow(p, D.attemptId)).actual_usd,
          big,
          'original exact cost unchanged by the dispute',
        );
        const incidents = await rows<{ id: string; reason: string }>(
          p,
          `SELECT o.id, m->>'value' AS reason FROM usage_observation o, jsonb_array_elements(o.evidence->'measurements') m WHERE o.attempt_id = $1 AND o.requires_hold AND m->>'name' = 'hold_reason'`,
          [D.attemptId],
        );
        const dispute = incidents.find((i) => i.reason === 'amount_conflict')!;
        const lane4 = await laneRevision(p, laneId);
        assert.deepEqual(
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({
              kind: 'acknowledge_incident',
              laneId,
              attemptId: D.attemptId,
              incidentId: dispute.id,
              expectedRevision: lane4.revision,
            }),
          ),
          { status: 'denied', reason: 'invoice_correction_unresolved' },
        );
        const overrun = incidents.find((i) => i.reason === 'overrun')!;
        assert.equal(
          (
            await executeAdminCommand(
              env.op,
              operatorAuthority,
              cmd({
                kind: 'acknowledge_incident',
                laneId,
                attemptId: D.attemptId,
                incidentId: overrun.id,
                expectedRevision: lane4.revision,
              }),
            )
          ).status,
          'applied',
          'other incidents resolve independently',
        );
        assert.deepEqual(
          await executeAdminCommand(
            env.op,
            operatorAuthority,
            cmd({
              kind: 'resume_lane',
              laneId,
              expectedRevision: lane4.revision,
            }),
          ),
          { status: 'denied', reason: 'unacknowledged_hold' },
        );
        assert.equal(
          (await newOp(env, wA, 'h2-held', '1000')).r.status,
          'denied',
        );
      },
    );

    await t.test('Source and fixture isolation', async () => {
      assert.deepEqual(Object.keys(tables).sort(), [
        'usageAccount',
        'usageAdminAction',
        'usageAttempt',
        'usageLane',
        'usageObservation',
        'usageOperation',
        'usagePolicyRevision',
      ]);
      const rels = await rows<{ relname: string }>(
        p,
        `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`,
      );
      assert.deepEqual(
        rels.map((r) => r.relname),
        realPublicTables(),
      );
      assert.equal(
        new Set(env.consumed).size,
        env.consumed.length,
        'no attempt consumed twice',
      );
      assert.equal(
        env.sender.count,
        env.consumed.length,
        'fake physical count matches consumed permits',
      );
      for (const id of env.consumed) {
        assert.notEqual(
          (await attemptRow(p, id)).dispatch_committed_at,
          null,
          'every send is backed by a committed attempt',
        );
      }
      assert.equal(
        (
          await rows(
            p,
            `SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE '%fx%'`,
          )
        ).length,
        0,
        'authority fixture is not in the application schema',
      );
    });
  } finally {
    // Failure paths close every owned pool, the proxy and its sockets, then the fixture.
    for (const pool of proxyPools) {
      await pool.close().catch(() => undefined);
    }
    await faults.close().catch(() => undefined);
    await p.cleanup();
  }
});
