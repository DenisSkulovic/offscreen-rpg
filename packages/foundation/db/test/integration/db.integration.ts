// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates and drops
// only uniquely named databases and roles of its own; never point at a real instance.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer, connect, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { createDatabase } from '../../src/database';
import { readDatabaseConfig } from '../../src/config';
import {
  applyMigrations,
  MigrationLockBusyError,
  MigrationStateError,
  MigrationTargetError,
  type MigrationTarget,
} from '../../src/migrations/migrate';
import { AppliedMigrationPrefixError } from '../../src/migrations/journal';
import { formatMigrationFailure } from '../../src/migrations/diagnostics';

const ADMIN_URL = process.env.DB_TEST_ADMIN_URL;
assert.ok(
  ADMIN_URL,
  'DB_TEST_ADMIN_URL is required (disposable instance only)',
);
const FIXTURE = resolve(__dirname, '../../../test/fixtures/migrations');
const REAL_HISTORY = resolve(__dirname, '../../../migrations');

let admin: Client;
const created: { dbs: string[]; roles: string[] } = { dbs: [], roles: [] };

function urlFor(user: string, password: string, database: string): string {
  const url = new URL(ADMIN_URL!);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

type Fixture = {
  db: string;
  migrator: string;
  runtime: string;
  target: MigrationTarget;
  runtimeUrl: string;
};

async function provision(): Promise<Fixture> {
  const id = randomBytes(4).toString('hex');
  const db = `t_${id}`;
  const migrator = `m_${id}`;
  const runtime = `r_${id}`;
  const pw = randomBytes(8).toString('hex');
  await admin.query(
    `CREATE ROLE ${migrator} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
  );
  await admin.query(
    `CREATE ROLE ${runtime} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
  );
  await admin.query(`CREATE DATABASE ${db} OWNER ${migrator}`);
  await admin.query(`REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${runtime}`);
  created.dbs.push(db);
  created.roles.push(migrator, runtime);
  const owner = new Client({
    connectionString: urlFor('postgres', new URL(ADMIN_URL!).password, db),
  });
  await owner.connect();
  await owner.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await owner.query(`GRANT USAGE ON SCHEMA public TO ${runtime}`);
  await owner.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtime}`,
  );
  await owner.end();
  return {
    db,
    migrator,
    runtime,
    target: {
      connectionString: urlFor(migrator, pw, db),
      expectedDatabase: db,
      expectedRole: migrator,
    },
    runtimeUrl: urlFor(runtime, pw, db),
  };
}

const EXACT_MIGRATOR = 'game_migrate';
const EXACT_RUNTIME = 'game_runtime';
const USAGE_TABLES = [
  'usage_account',
  'usage_admin_action',
  'usage_attempt',
  'usage_lane',
  'usage_observation',
  'usage_operation',
  'usage_policy_revision',
] as const;

// Exact literal roles and bootstrap-equivalent ownership/defaults, as the selected Usage ACL
// assertion names them. Refuses any preexisting exact role (never adopts or repairs), tracks only
// objects this call created and removes them in the test's own cleanup.
async function provisionExact(t: TestContext): Promise<Fixture> {
  const taken = await admin.query(
    'SELECT rolname FROM pg_roles WHERE rolname = ANY($1)',
    [[EXACT_MIGRATOR, EXACT_RUNTIME]],
  );
  assert.equal(
    taken.rowCount,
    0,
    `refusing preexisting role(s): ${taken.rows.map((r) => r.rolname).join(', ')}`,
  );
  const db = `t_${randomBytes(4).toString('hex')}`;
  const pw = randomBytes(8).toString('hex');
  const mine = { db: false, roles: [] as string[] };
  t.after(async () => {
    if (mine.db) {
      await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    }
    for (const role of mine.roles) {
      await admin.query(`DROP ROLE IF EXISTS ${role}`);
    }
  });
  const ordinary =
    'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  await admin.query(
    `CREATE ROLE ${EXACT_MIGRATOR} ${ordinary} PASSWORD '${pw}'`,
  );
  mine.roles.push(EXACT_MIGRATOR);
  await admin.query(
    `CREATE ROLE ${EXACT_RUNTIME} ${ordinary} PASSWORD '${pw}'`,
  );
  mine.roles.push(EXACT_RUNTIME);
  await admin.query(`CREATE DATABASE ${db}`);
  mine.db = true;
  await admin.query(`REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`);
  await admin.query(
    `GRANT CONNECT, CREATE ON DATABASE ${db} TO ${EXACT_MIGRATOR}`,
  );
  await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${EXACT_RUNTIME}`);
  const owner = new Client({
    connectionString: urlFor('postgres', new URL(ADMIN_URL!).password, db),
  });
  await owner.connect();
  try {
    await owner.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await owner.query(`ALTER SCHEMA public OWNER TO ${EXACT_MIGRATOR}`);
    await owner.query(
      `GRANT USAGE, CREATE ON SCHEMA public TO ${EXACT_MIGRATOR}`,
    );
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${EXACT_RUNTIME}`);
    await owner.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${EXACT_MIGRATOR} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${EXACT_RUNTIME}`,
    );
    await owner.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${EXACT_MIGRATOR} IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${EXACT_RUNTIME}`,
    );
  } finally {
    await owner.end();
  }
  return {
    db,
    migrator: EXACT_MIGRATOR,
    runtime: EXACT_RUNTIME,
    target: {
      connectionString: urlFor(EXACT_MIGRATOR, pw, db),
      expectedDatabase: db,
      expectedRole: EXACT_MIGRATOR,
    },
    runtimeUrl: urlFor(EXACT_RUNTIME, pw, db),
  };
}

function ledgerCount(url: string): Promise<number> {
  return withClient(
    url,
    async (c) =>
      (
        await c.query(
          'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
        )
      ).rows[0].n,
  );
}
async function withClient<T>(
  url: string,
  f: (c: Client) => Promise<T>,
): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return await f(c);
  } finally {
    await c.end();
  }
}
function appendedHistory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(
    join(dir, '0001_append.sql'),
    'ALTER TABLE db_component_fixture ADD COLUMN note text;\n',
  );
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  journal.entries.push({
    idx: 1,
    version: '7',
    when: 2,
    tag: '0001_append',
    breakpoints: true,
  });
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

before(async () => {
  admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
});
after(async () => {
  for (const db of created.dbs) {
    await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  }
  for (const role of created.roles) {
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
  }
  await admin.end();
});

test('migration: clean baseline, complete no-op, then reviewed append preserving rows', async () => {
  const f = await provision();
  await applyMigrations(f.target, FIXTURE);
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await withClient(f.target.connectionString, (c) =>
    c.query('INSERT INTO db_component_fixture VALUES (1, 5)'),
  );
  await applyMigrations(f.target, FIXTURE); // no-op
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await applyMigrations(f.target, appendedHistory());
  assert.equal(await ledgerCount(f.target.connectionString), 2);
  const rows = await withClient(f.target.connectionString, (c) =>
    c.query('SELECT id, amount, note FROM db_component_fixture'),
  );
  assert.deepEqual(rows.rows, [{ id: 1, amount: 5, note: null }]);
});

test('real full history applies cleanly: ledger of two, five auth and seven usage relations, owned by the migrator', async (t) => {
  const f = await provisionExact(t);
  await applyMigrations(f.target, REAL_HISTORY);
  assert.equal(await ledgerCount(f.target.connectionString), 2);
  await withClient(f.target.connectionString, async (c) => {
    const inventory = await c.query(
      `SELECT c.relname, r.rolname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_roles r ON r.oid = c.relowner WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`,
    );
    assert.deepEqual(
      inventory.rows.map((r) => r.relname).sort(),
      [
        'account',
        'rate_limit',
        'session',
        'user',
        ...USAGE_TABLES,
        'verification',
      ].sort(),
    );
    assert.ok(inventory.rows.every((r) => r.rolname === f.migrator));
  });
});

test('wrong target: database, role, URL options and unknown schemes are refused before any DDL', async () => {
  const f = await provision();
  const other = await provision();
  await assert.rejects(
    applyMigrations({ ...f.target, expectedDatabase: other.db }, FIXTURE),
    MigrationTargetError,
  );
  await assert.rejects(
    applyMigrations({ ...f.target, expectedRole: other.migrator }, FIXTURE),
    MigrationTargetError,
  );
  await assert.rejects(
    applyMigrations(
      {
        ...f.target,
        connectionString: `${f.target.connectionString}?options=-c%20role%3Dpostgres`,
      },
      FIXTURE,
    ),
    MigrationTargetError,
  );
  await assert.rejects(
    applyMigrations({ ...f.target, connectionString: 'mysql://x/y' }, FIXTURE),
    MigrationTargetError,
  );
  // The runtime credential is not a migrator even if expected names are changed to match it.
  await assert.rejects(
    applyMigrations(
      {
        connectionString: f.runtimeUrl,
        expectedDatabase: f.db,
        expectedRole: f.migrator,
      },
      FIXTURE,
    ),
    MigrationTargetError,
  );
  await assert.rejects(() => ledgerCount(f.target.connectionString)); // no ledger created
});

test('occupied database without a ledger and a tampered ledger are refused', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, (c) =>
    c.query('CREATE TABLE foreign_thing (id int)'),
  );
  await assert.rejects(applyMigrations(f.target, FIXTURE), MigrationStateError);

  const g = await provision();
  await applyMigrations(g.target, FIXTURE);
  await withClient(g.target.connectionString, (c) =>
    c.query("UPDATE drizzle.__drizzle_migrations SET hash = 'x'"),
  );
  await assert.rejects(
    applyMigrations(g.target, FIXTURE),
    AppliedMigrationPrefixError,
  );
});

test('lock contention: a concurrent migrator is refused, not queued', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, async (holder) => {
    await holder.query('SELECT pg_advisory_lock(683291351::bigint)');
    await assert.rejects(
      applyMigrations(f.target, FIXTURE),
      MigrationLockBusyError,
    );
    await holder.query('SELECT pg_advisory_unlock(683291351::bigint)');
  });
  await applyMigrations(f.target, FIXTURE);
});

test('role isolation: runtime role cannot DDL, touch the ledger, switch roles or reach another database', async () => {
  const f = await provision();
  const other = await provision();
  await applyMigrations(f.target, FIXTURE);
  await withClient(f.runtimeUrl, async (c) => {
    await c.query('INSERT INTO db_component_fixture VALUES (2, 1)'); // allowed DML
    await assert.rejects(
      c.query('CREATE TABLE evil (id int)'),
      /permission denied/,
    );
    await assert.rejects(
      c.query('DROP TABLE db_component_fixture'),
      /must be owner/,
    );
    await assert.rejects(
      c.query(
        "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('x', 1)",
      ),
      /permission denied/,
    );
    await assert.rejects(
      c.query(`SET ROLE ${f.migrator}`),
      /permission denied/,
    );
    await assert.rejects(c.query('CREATE SCHEMA s'), /permission denied/);
  });
  await assert.rejects(
    withClient(
      urlFor(f.runtime, new URL(f.runtimeUrl).password, other.db),
      (c) => c.query('SELECT 1'),
    ),
    /permission denied|not currently accepting/,
  );
});

test('native Drizzle transactions: commit, rollback, savepoints and callback error identity', async () => {
  const f = await provision();
  await applyMigrations(f.target, FIXTURE);
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: f.target.connectionString }),
    () => {},
  );
  const { db } = database;
  const count = async () =>
    Number(
      (
        await db.execute(
          sql`SELECT count(*)::int AS n FROM db_component_fixture`,
        )
      ).rows[0]!.n,
    );
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO db_component_fixture VALUES (10, 1)`);
  });
  assert.equal(await count(), 1);
  const boom = new Error('boom');
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO db_component_fixture VALUES (11, 1)`);
      throw boom;
    }),
    (e) => e === boom,
  );
  assert.equal(await count(), 1);
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO db_component_fixture VALUES (12, 1)`);
    await assert.rejects(
      tx.transaction(async (inner) => {
        await inner.execute(
          sql`INSERT INTO db_component_fixture VALUES (13, 1)`,
        );
        throw new Error('inner');
      }),
    );
    await tx.transaction(async (inner) => {
      await inner.execute(sql`INSERT INTO db_component_fixture VALUES (14, 1)`);
    });
  });
  assert.equal(await count(), 3); // 10, 12, 14; the rolled-back savepoint left no row
  // A constraint failure aborts the transaction, the error is the database's, the pool still works.
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO db_component_fixture VALUES (15, -1)`);
    }),
    (e: { cause?: { code?: string } }) => e.cause?.code === '23514',
  );
  assert.equal(await count(), 3);
  await database.close();
});

test('pool: readiness succeeds, times out when saturated, rejects after close and when unreachable', async () => {
  const f = await provision();
  const config = {
    ...readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_POOL_MAX: '1',
      DB_CONNECT_TIMEOUT_MS: '500',
    }),
  };
  const database = createDatabase(config, () => {});
  await database.checkConnection();
  const held = await database.db.$client.connect(); // saturate the single connection
  const started = Date.now();
  await assert.rejects(database.checkConnection());
  assert.ok(Date.now() - started < 3000);
  held.release();
  await database.checkConnection();
  const closing = database.close();
  assert.equal(database.close(), closing);
  await closing;
  await assert.rejects(database.checkConnection());

  const dead = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
      DB_CONNECT_TIMEOUT_MS: '500',
    }),
    () => {},
  );
  await assert.rejects(dead.checkConnection());
  await dead.close();
});

test('migration refuses a privileged migrator role and foreign-owned relations', async () => {
  const f = await provision();
  await admin.query(`ALTER ROLE ${f.migrator} CREATEDB`);
  await assert.rejects(
    applyMigrations(f.target, FIXTURE),
    MigrationTargetError,
  );
  await assert.rejects(() => ledgerCount(f.target.connectionString)); // refused before any DDL

  const g = await provision();
  await applyMigrations(g.target, FIXTURE);
  const owner = new Client({
    connectionString: urlFor('postgres', new URL(ADMIN_URL!).password, g.db),
  });
  await owner.connect();
  await owner.query('CREATE TABLE public.alien (id int)'); // owned by the superuser, not the migrator
  await owner.end();
  await assert.rejects(applyMigrations(g.target, FIXTURE), MigrationStateError);
});

test('AuthN baseline: material uniqueness, foreign keys, cascade and ownership are real', async (t) => {
  const f = await provisionExact(t);
  await applyMigrations(f.target, REAL_HISTORY);
  await withClient(f.target.connectionString, async (c) => {
    const owners = await c.query(
      `SELECT c.relname, r.rolname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_roles r ON r.oid = c.relowner WHERE n.nspname IN ('public','drizzle') AND c.relkind = 'r' ORDER BY 1`,
    );
    assert.deepEqual(
      owners.rows.map((r) => r.relname).sort(),
      [
        '__drizzle_migrations',
        'account',
        'rate_limit',
        'session',
        'user',
        ...USAGE_TABLES,
        'verification',
      ].sort(),
    );
    assert.ok(owners.rows.every((r) => r.rolname === f.migrator));
    const fks = await c.query(
      `SELECT conrelid::regclass::text AS t, confrelid::regclass::text AS r, confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text IN ('account', 'session') ORDER BY 1`,
    );
    assert.deepEqual(fks.rows, [
      { t: 'account', r: '"user"', confdeltype: 'c' },
      { t: 'session', r: '"user"', confdeltype: 'c' },
    ]);
    const unique = await c.query(
      `SELECT indexrelid::regclass::text AS name FROM pg_index WHERE indisunique AND NOT indisprimary AND indrelid::regclass::text IN ('"user"','session','rate_limit','account') ORDER BY 1`,
    );
    assert.deepEqual(
      unique.rows.map((r) => r.name),
      [
        'account_provider_identity_unique',
        'rate_limit_key_unique',
        'session_token_unique',
        'user_email_unique',
      ],
    );

    await c.query(
      `INSERT INTO "user" (id, name, email) VALUES ('u1', 'A', 'a@example.test')`,
    );
    await assert.rejects(
      c.query(
        `INSERT INTO "user" (id, name, email) VALUES ('u2', 'B', 'a@example.test')`,
      ),
      { code: '23505' },
    );
    await c.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, updated_at) VALUES ('a1', 'ext', 'github', 'u1', now())`,
    );
    await assert.rejects(
      c.query(
        `INSERT INTO account (id, account_id, provider_id, user_id, updated_at) VALUES ('a2', 'ext', 'github', 'u1', now())`,
      ),
      { code: '23505' },
    );
    await c.query(
      `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s1', now(), 't1', now(), 'u1')`,
    );
    await assert.rejects(
      c.query(
        `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s2', now(), 't1', now(), 'u1')`,
      ),
      { code: '23505' },
    );
    await assert.rejects(
      c.query(
        `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s3', now(), 't3', now(), 'nobody')`,
      ),
      { code: '23503' },
    );
    await c.query(`DELETE FROM "user" WHERE id = 'u1'`);
    assert.equal(
      (
        await c.query(
          'SELECT (SELECT count(*) FROM session) + (SELECT count(*) FROM account) AS n',
        )
      ).rows[0].n,
      '0',
    );
  });
  // The runtime role gets DML through default privileges and nothing else.
  await withClient(f.runtimeUrl, async (c) => {
    await c.query(
      `INSERT INTO "user" (id, name, email) VALUES ('u9', 'R', 'r@example.test')`,
    );
    await assert.rejects(
      c.query('TRUNCATE "user" CASCADE'),
      /permission denied/,
    );
    await assert.rejects(
      c.query('ALTER TABLE "user" ADD COLUMN x int'),
      /must be owner/,
    );
  });
});

test('transactional migration failure leaves no partial schema, releases the lock and recovers', async () => {
  const f = await provision();
  const dir = mkdtempSync(join(tmpdir(), 'mig-fail-'));
  cpSync(FIXTURE, dir, { recursive: true });
  // Two pending entries; the second fails after a statement that would otherwise succeed.
  writeFileSync(
    join(dir, '0001_bad.sql'),
    'CREATE TABLE half_done (id int);\n--> statement-breakpoint\nINSERT INTO db_component_fixture VALUES (1, -1);\n',
  );
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  journal.entries.push({
    idx: 1,
    version: '7',
    when: 2,
    tag: '0001_bad',
    breakpoints: true,
  });
  writeFileSync(journalPath, JSON.stringify(journal));
  const failure = await applyMigrations(f.target, dir).then(
    () => undefined,
    (e: unknown) => e,
  );
  assert.ok(failure);
  assert.doesNotMatch(
    formatMigrationFailure(failure),
    /half_done|db_component_fixture|INSERT/,
  );
  await withClient(f.target.connectionString, async (c) => {
    // Native migrator runs the pending entries in one transaction: neither entry survives.
    assert.equal(
      (
        await c.query(
          'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (await c.query("SELECT to_regclass('public.db_component_fixture') AS t"))
        .rows[0].t,
      null,
    );
    assert.equal(
      (await c.query("SELECT to_regclass('public.half_done') AS t")).rows[0].t,
      null,
    );
    // The advisory lock was released with the client.
    assert.equal(
      (await c.query('SELECT pg_try_advisory_lock(683291351::bigint) AS ok'))
        .rows[0].ok,
      true,
    );
  });
  // Recovery is a new reviewed history run, never a replay of the failed one.
  await applyMigrations(f.target, appendedHistory());
  assert.equal(await ledgerCount(f.target.connectionString), 2);
});

test('execution timeout cancels the statement and the connection stays usable; a stalled connection is disposed and recovers', async () => {
  const f = await provision();
  await applyMigrations(f.target, FIXTURE);

  const timed = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_STATEMENT_TIMEOUT_MS: '300',
      DB_POOL_MAX: '1',
    }),
    () => {},
  );
  const started = Date.now();
  await assert.rejects(
    timed.db.execute(sql`SELECT pg_sleep(5)`),
    (e: { cause?: { code?: string } }) => e.cause?.code === '57014',
  );
  assert.ok(Date.now() - started < 3000);
  assert.equal(
    Number((await timed.db.execute(sql`SELECT 1 AS n`)).rows[0]!.n),
    1,
  ); // same pool, healthy
  assert.equal(timed.db.$client.totalCount, 1);
  await timed.close();

  const upstream = new URL(f.target.connectionString);
  let stalled = false;
  const sockets = new Set<Socket>();
  const proxy: Server = createServer((client) => {
    const server = connect(Number(upstream.port), upstream.hostname);
    sockets.add(client);
    sockets.add(server);
    client.on('data', (d) => {
      if (!stalled) {
        server.write(d);
      }
    });
    server.on('data', (d) => {
      if (!stalled) {
        client.write(d);
      }
    });
    client.on('error', () => server.destroy());
    server.on('error', () => client.destroy());
    client.on('close', () => server.destroy());
    server.on('close', () => client.destroy());
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const proxied = new URL(f.target.connectionString);
  proxied.hostname = '127.0.0.1';
  proxied.port = String((proxy.address() as { port: number }).port);
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: proxied.toString(), DB_POOL_MAX: '1' }),
    () => {},
  );
  try {
    await database.checkConnection();
    assert.equal(database.db.$client.totalCount, 1);
    stalled = true; // the established connection silently stops answering
    const t0 = Date.now();
    await assert.rejects(database.checkConnection());
    assert.ok(Date.now() - t0 < 4000);
    assert.equal(
      database.db.$client.totalCount,
      0,
      'the stalled connection was disposed, not returned to the pool',
    );
    stalled = false;
    await database.checkConnection(); // recovers on a fresh connection
    assert.equal(database.db.$client.totalCount, 1);
  } finally {
    await database.close();
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise((r) => proxy.close(r));
  }
});
