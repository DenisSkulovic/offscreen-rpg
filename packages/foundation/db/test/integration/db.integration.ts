// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates and drops
// only uniquely named databases and roles of its own; never point at a real instance.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer, connect, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '../../src/connection/database.client';
import { createDatabase } from '../../src/connection/database.module';
import { readDatabaseConfig } from '../../src/connection/database-config.rules';
import { must } from '../fixtures/must';
import { readJournal } from '../fixtures/journal';
import { createMigrationService } from '../../src/migrations/migration.module';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
  type MigrationRefusal,
} from '../../src/migrations/migration.errors';
import type { MigrationTarget } from '../../src/migrations/migration.types';

const ADMIN_URL = process.env.DB_TEST_ADMIN_URL;
assert.ok(
  ADMIN_URL,
  'DB_TEST_ADMIN_URL is required (disposable instance only)',
);
const adminUrl: string = ADMIN_URL;
const migrations = createMigrationService();
const FIXTURE = resolve(__dirname, '../../../test/fixtures/migrations');
const CLI = resolve(__dirname, '../../src/migrations/migrate.entry.js');

let admin: Client;
const created: { dbs: string[]; roles: string[] } = { dbs: [], roles: [] };

function urlFor(user: string, password: string, database: string): string {
  const url = new URL(adminUrl);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

interface Fixture {
  db: string;
  migrator: string;
  runtime: string;
  target: MigrationTarget;
  runtimeUrl: string;
}

/**
 * A database owned by a fresh migration role, with a runtime role allowed to connect.
 * `production` uses the exact role names the real history checks for, and no default
 * grants; creating them fails if they already exist.
 */
async function provision(production = false): Promise<Fixture> {
  const id = randomBytes(4).toString('hex');
  const db = `t_${id}`;
  const migrator = production ? 'game_migrate' : `m_${id}`;
  const runtime = production ? 'game_runtime' : `r_${id}`;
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
    connectionString: urlFor('postgres', new URL(adminUrl).password, db),
  });
  await owner.connect();
  await owner.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await owner.query(`GRANT USAGE ON SCHEMA public TO ${runtime}`);
  if (!production) {
    await owner.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtime}`,
    );
  }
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

function ledgerCount(url: string): Promise<number> {
  return withClient(
    url,
    async (c) =>
      must(
        (
          await c.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
          )
        ).rows[0],
      ).n,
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
/** The fixture history with one more entry holding `statements`. */
function historyPlus(statements: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(join(dir, '0001_append.sql'), statements);
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = readJournal(journalPath);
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
const APPEND_NOTE = 'ALTER TABLE db_component_fixture ADD COLUMN note text;\n';

function refused(reason: MigrationRefusal) {
  return (error: unknown) =>
    error instanceof MigrationRefusedError && error.reason === reason;
}

/** No ledger exists: nothing was ever applied. */
async function assertUntouched(url: string) {
  await assert.rejects(() => ledgerCount(url));
}

/** A TCP proxy to the server whose traffic can be silently stopped. */
async function stallableProxy(upstreamUrl: string) {
  const upstream = new URL(upstreamUrl);
  const state = { stalled: false };
  const sockets = new Set<Socket>();
  const proxy: Server = createServer((client) => {
    const server = connect(Number(upstream.port), upstream.hostname);
    sockets.add(client);
    sockets.add(server);
    client.on('data', (d) => {
      if (!state.stalled) {
        server.write(d);
      }
    });
    server.on('data', (d) => {
      if (!state.stalled) {
        client.write(d);
      }
    });
    client.on('error', () => server.destroy());
    server.on('error', () => client.destroy());
    client.on('close', () => server.destroy());
    server.on('close', () => client.destroy());
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const url = new URL(upstreamUrl);
  url.hostname = '127.0.0.1';
  const address = proxy.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the proxy is not listening on a TCP port');
  }
  url.port = String(address.port);
  return {
    url: url.toString(),
    state,
    async close() {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((r) => proxy.close(r));
    },
  };
}

before(async () => {
  admin = new Client({ connectionString: adminUrl });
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

test('DB-18 DB-29 DB-34 a clean database gets the history, a repeat run changes nothing, and an appended entry applies keeping rows', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await withClient(f.target.connectionString, (c) =>
    c.query('INSERT INTO db_component_fixture VALUES (1, 5)'),
  );
  await migrations.applyMigrations(f.target, FIXTURE);
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));
  assert.equal(await ledgerCount(f.target.connectionString), 2);
  const rows = await withClient(f.target.connectionString, (c) =>
    c.query('SELECT id, amount, note FROM db_component_fixture'),
  );
  assert.deepEqual(rows.rows, [{ id: 1, amount: 5, note: null }]);
});

test('DB-20 DB-23 a wrong database, a wrong role and the runtime credential are refused before any change', async () => {
  const f = await provision();
  const other = await provision();
  await assert.rejects(
    migrations.applyMigrations(
      { ...f.target, expectedDatabase: other.db },
      FIXTURE,
    ),
    refused('identity'),
  );
  await assert.rejects(
    migrations.applyMigrations(
      { ...f.target, expectedRole: other.migrator },
      FIXTURE,
    ),
    refused('identity'),
  );
  // The runtime login is not the migrator, whatever the expected names say.
  await assert.rejects(
    migrations.applyMigrations(
      {
        connectionString: f.runtimeUrl,
        expectedDatabase: f.db,
        expectedRole: f.migrator,
      },
      FIXTURE,
    ),
    refused('identity'),
  );
  await assertUntouched(f.target.connectionString);
});

test('DB-20 DB-26 DB-27 an occupied database without a ledger, a changed ledger entry and an extra ledger entry are refused', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, (c) =>
    c.query('CREATE TABLE foreign_thing (id int)'),
  );
  await assert.rejects(
    migrations.applyMigrations(f.target, FIXTURE),
    refused('occupied-without-ledger'),
  );
  await assertUntouched(f.target.connectionString);

  const g = await provision();
  await migrations.applyMigrations(g.target, FIXTURE);
  await withClient(g.target.connectionString, (c) =>
    c.query("UPDATE drizzle.__drizzle_migrations SET hash = 'x'"),
  );
  await assert.rejects(
    migrations.applyMigrations(g.target, historyPlus(APPEND_NOTE)),
    refused('ledger-mismatch'),
  );
  assert.equal(await ledgerCount(g.target.connectionString), 1);

  const h = await provision();
  await migrations.applyMigrations(h.target, historyPlus(APPEND_NOTE));
  await assert.rejects(
    migrations.applyMigrations(h.target, FIXTURE),
    refused('ledger-mismatch'),
  );
  assert.equal(await ledgerCount(h.target.connectionString), 2);
});

test('DB-20 DB-25 a concurrent run is refused at once, not queued', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, async (holder) => {
    await holder.query('SELECT pg_advisory_lock(683291351::bigint)');
    const started = Date.now();
    await assert.rejects(
      migrations.applyMigrations(f.target, FIXTURE),
      refused('lock-busy'),
    );
    assert.ok(Date.now() - started < 3000);
    await holder.query('SELECT pg_advisory_unlock(683291351::bigint)');
  });
  await assertUntouched(f.target.connectionString);
  await migrations.applyMigrations(f.target, FIXTURE);
});

test('DB-20 DB-24 a role holding any forbidden attribute, directly or through membership, is refused', async () => {
  const f = await provision();
  for (const attribute of [
    'SUPERUSER',
    'CREATEROLE',
    'CREATEDB',
    'REPLICATION',
    'BYPASSRLS',
  ]) {
    await admin.query(`ALTER ROLE ${f.migrator} ${attribute}`);
    await assert.rejects(
      migrations.applyMigrations(f.target, FIXTURE),
      refused('privileged-role'),
      attribute,
    );
    await admin.query(`ALTER ROLE ${f.migrator} NO${attribute}`);
  }
  const privileged = `p_${f.migrator}`;
  await admin.query(`CREATE ROLE ${privileged} NOLOGIN CREATEDB`);
  created.roles.unshift(privileged);
  await admin.query(`GRANT ${privileged} TO ${f.migrator}`);
  await assert.rejects(
    migrations.applyMigrations(f.target, FIXTURE),
    refused('privileged-role'),
  );
  await assertUntouched(f.target.connectionString);
});

test('DB-20 DB-28 a foreign-owned schema or relation and an invalid index are refused', async () => {
  const asSuperuser = (db: string, statement: string) =>
    withClient(urlFor('postgres', new URL(adminUrl).password, db), (c) =>
      c.query(statement),
    );

  const schema = await provision();
  await asSuperuser(schema.db, 'CREATE SCHEMA drizzle');
  await assert.rejects(
    migrations.applyMigrations(schema.target, FIXTURE),
    refused('ownership'),
  );
  await asSuperuser(schema.db, 'DROP SCHEMA drizzle');
  await assertUntouched(schema.target.connectionString);

  const relation = await provision();
  await migrations.applyMigrations(relation.target, FIXTURE);
  await asSuperuser(relation.db, 'CREATE TABLE public.alien (id int)');
  await assert.rejects(
    migrations.applyMigrations(relation.target, historyPlus(APPEND_NOTE)),
    refused('ownership'),
  );
  assert.equal(await ledgerCount(relation.target.connectionString), 1);

  const index = await provision();
  await migrations.applyMigrations(index.target, FIXTURE);
  await withClient(index.target.connectionString, async (c) => {
    await c.query('INSERT INTO db_component_fixture VALUES (1, 7), (2, 7)');
    // A failed concurrent build leaves an invalid index behind.
    await assert.rejects(
      c.query(
        'CREATE UNIQUE INDEX CONCURRENTLY fixture_amount ON db_component_fixture (amount)',
      ),
    );
  });
  await assert.rejects(
    migrations.applyMigrations(index.target, historyPlus(APPEND_NOTE)),
    refused('ownership'),
  );
  assert.equal(await ledgerCount(index.target.connectionString), 1);
});

test("DB-31 the migrate command applies this package's history, exits 0, and exits 0 again with nothing pending", async () => {
  const f = await provision(true);
  const env = {
    PATH: process.env.PATH,
    DATABASE_URL: f.target.connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: f.target.expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: f.target.expectedRole,
  };
  const history = readJournal(
    resolve(__dirname, '../../../migrations/meta/_journal.json'),
  ).entries.length;
  for (let run = 0; run < 2; run += 1) {
    const result = spawnSync(process.execPath, [CLI], {
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await ledgerCount(f.target.connectionString), history);
  }
});

test('DB-31 DB-32 a migrate command that cannot run exits 1 and prints nothing but its reason', () => {
  const result = spawnSync(process.execPath, [CLI], {
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^Migration not started: [A-Z_, ]+ not set\.\n$/);
});

test('DB-19 DB-30 DB-34 DB-37 a failing migration leaves no partial schema, is unconfirmed and releases the lock', async () => {
  const f = await provision();
  // Two pending entries; the second fails after a statement that would otherwise succeed.
  const failing = historyPlus(
    'CREATE TABLE half_done (id int);\n--> statement-breakpoint\nINSERT INTO db_component_fixture VALUES (1, -1);\n',
  );
  await assert.rejects(
    migrations.applyMigrations(f.target, failing),
    (error: unknown) => error instanceof MigrationUnconfirmedError,
  );
  await withClient(f.target.connectionString, async (c) => {
    assert.equal(
      must(
        (
          await c.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
          )
        ).rows[0],
      ).n,
      0,
    );
    for (const table of ['db_component_fixture', 'half_done']) {
      assert.equal(
        must(
          (
            await c.query<{ t: string | null }>('SELECT to_regclass($1) AS t', [
              `public.${table}`,
            ])
          ).rows[0],
        ).t,
        null,
      );
    }
    assert.equal(
      must(
        (
          await c.query<{ ok: boolean }>(
            'SELECT pg_try_advisory_lock(683291351::bigint) AS ok',
          )
        ).rows[0],
      ).ok,
      true,
    );
  });
  // Recovery is a new reviewed history, never a replay of the failed one.
  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));
  assert.equal(await ledgerCount(f.target.connectionString), 2);
});

test('DB-30 DB-41 a migration that waits on a table lock beyond its bound fails the run instead of waiting', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  await withClient(f.target.connectionString, async (holder) => {
    await holder.query('BEGIN');
    await holder.query(
      'LOCK TABLE db_component_fixture IN ACCESS EXCLUSIVE MODE',
    );
    const started = Date.now();
    await assert.rejects(
      migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE)),
      (error: unknown) => error instanceof MigrationUnconfirmedError,
    );
    assert.ok(Date.now() - started < 10_000);
    await holder.query('ROLLBACK');
  });
  assert.equal(await ledgerCount(f.target.connectionString), 1);
});

test('DB-11 DB-12 DB-14 commit, rollback, savepoints and the thrown error on PostgreSQL', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: f.target.connectionString }),
    () => {
      void 0;
    },
  );
  const { db } = database;
  const count = async () =>
    Number(
      must(
        (
          await db.execute(
            sql`SELECT count(*)::int AS n FROM db_component_fixture`,
          )
        ).rows[0],
      ).n,
    );
  assert.equal(
    await db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO db_component_fixture VALUES (10, 1)`);
      return 'committed';
    }),
    'committed',
  );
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
  assert.equal(await count(), 3); // 10, 12, 14: the failed savepoint left no row
  // A constraint failure aborts the transaction with the database's error; the pool still serves.
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO db_component_fixture VALUES (15, -1)`);
    }),
    (e: { cause?: { code?: string } }) => e.cause?.code === '23514',
  );
  assert.equal(await count(), 3);
  await database.close();
});

test('DB-6 DB-8 DB-39 DB-40 the check succeeds, fails within its bound when saturated, and fails after close', async () => {
  const f = await provision();
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_POOL_MAX: '1',
      DB_CONNECT_TIMEOUT_MS: '500',
    }),
    () => {
      void 0;
    },
  );
  await database.checkConnection();
  const held = await database.db.$client.connect(); // the single connection
  const started = Date.now();
  await assert.rejects(database.checkConnection());
  assert.ok(Date.now() - started < 3000);
  assert.equal(database.db.$client.totalCount, 1);
  held.release();
  await database.checkConnection();
  await database.close();
  await assert.rejects(database.checkConnection());
});

test('DB-6 DB-39 an unreachable database fails the check within the connect bound', async () => {
  const database = createDatabase(
    readDatabaseConfig({
      // Port 1 refuses connections at once.
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
      DB_CONNECT_TIMEOUT_MS: '500',
    }),
    () => {
      void 0;
    },
  );
  const started = Date.now();
  await assert.rejects(database.checkConnection());
  assert.ok(Date.now() - started < 2000);
  await database.close();
});

test('DB-4 a statement over the timeout is cancelled and the pool keeps serving', async () => {
  const f = await provision();
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_STATEMENT_TIMEOUT_MS: '300',
      DB_POOL_MAX: '1',
    }),
    () => {
      void 0;
    },
  );
  const started = Date.now();
  await assert.rejects(
    database.db.execute(sql`SELECT pg_sleep(5)`),
    (e: { cause?: { code?: string } }) => e.cause?.code === '57014',
  );
  assert.ok(Date.now() - started < 3000);
  assert.equal(
    Number(must((await database.db.execute(sql`SELECT 1 AS n`)).rows[0]).n),
    1,
  );
  await database.close();
});

test('DB-4 a transaction idle beyond its timeout is ended by the server and the pool keeps serving', async () => {
  const f = await provision();
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_IDLE_TRANSACTION_TIMEOUT_MS: '300',
      DB_POOL_MAX: '1',
    }),
    () => {
      void 0;
    },
  );
  try {
    await assert.rejects(
      database.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1`);
        await new Promise((r) => setTimeout(r, 1000));
        await tx.execute(sql`SELECT 1`);
      }),
    );
    assert.equal(
      Number(must((await database.db.execute(sql`SELECT 1 AS n`)).rows[0]).n),
      1,
    );
  } finally {
    await database.close();
  }
});

test('DB-42 each connection reports the host-given application name to the server', async () => {
  const f = await provision();
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: f.target.connectionString }, 'db-spec'),
    () => {
      void 0;
    },
  );
  try {
    const rows = await database.db.execute(
      sql`SELECT application_name FROM pg_stat_activity WHERE pid = pg_backend_pid()`,
    );
    assert.equal(must(rows.rows[0]).application_name, 'db-spec');
  } finally {
    await database.close();
  }
});

test('DB-43 a connection past its lifetime finishes its transaction, then is replaced', async () => {
  const f = await provision();
  const database = createDatabase(
    {
      ...readDatabaseConfig({
        DATABASE_URL: f.target.connectionString,
        DB_POOL_MAX: '1',
      }),
      maxLifetimeSeconds: 1,
    },
    () => {
      void 0;
    },
  );
  const pid = async (executor: { execute: Db['execute'] }) =>
    Number(
      must((await executor.execute(sql`SELECT pg_backend_pid() AS p`)).rows[0])
        .p,
    );
  try {
    const first = await pid(database.db);
    const [before, after] = await database.db.transaction(async (tx) => {
      const before = await pid(tx);
      await new Promise((r) => setTimeout(r, 1500));
      return [before, await pid(tx)];
    });
    assert.equal(before, first);
    assert.equal(after, first);
    assert.notEqual(await pid(database.db), first);
  } finally {
    await database.close();
  }
});

test('DB-7 a connection that stops answering the check is discarded, and the next check uses a new one', async () => {
  const f = await provision();
  const proxy = await stallableProxy(f.target.connectionString);
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: proxy.url, DB_POOL_MAX: '1' }),
    () => {
      void 0;
    },
  );
  try {
    await database.checkConnection();
    assert.equal(database.db.$client.totalCount, 1);
    proxy.state.stalled = true;
    const started = Date.now();
    await assert.rejects(database.checkConnection());
    assert.ok(Date.now() - started < 4000);
    assert.equal(database.db.$client.totalCount, 0);
    proxy.state.stalled = false;
    await database.checkConnection();
    assert.equal(database.db.$client.totalCount, 1);
  } finally {
    await database.close();
    await proxy.close();
  }
});

test('DB-10 a query on a connection that stops answering rejects within the statement bound', async () => {
  const f = await provision();
  const proxy = await stallableProxy(f.target.connectionString);
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: proxy.url,
      DB_POOL_MAX: '1',
      DB_STATEMENT_TIMEOUT_MS: '500',
    }),
    () => {
      void 0;
    },
  );
  try {
    await database.db.execute(sql`SELECT 1`);
    proxy.state.stalled = true;
    // A hung query must not hang the suite: give it three seconds.
    const outcome = await Promise.race([
      database.db.execute(sql`SELECT 1`).then(
        () => 'answered',
        () => 'rejected',
      ),
      new Promise((r) =>
        setTimeout(() => {
          r('still waiting');
        }, 3000),
      ),
    ]);
    assert.equal(outcome, 'rejected');
    assert.equal(database.db.$client.totalCount, 0);
  } finally {
    await proxy.close(); // ends a hung query before the pool closes
    await database.close();
  }
});
