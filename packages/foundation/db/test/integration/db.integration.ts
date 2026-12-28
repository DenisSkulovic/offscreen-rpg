// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates and drops
// only uniquely named databases and roles of its own; never point at a real instance.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer, connect } from 'node:net';
import type { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Database, Db } from '../../src/connection/database.client.js';
import { createDatabase } from '../../src/connection/database.module.js';
import { readDatabaseFailure } from '../../src/index.js';
import { readDatabaseConfig } from '../../src/connection/database-config.rules.js';
import { must } from '../fixtures/must.js';
import { readJournal } from '../fixtures/journal.js';
import { allOf } from '../fixtures/server-refusal.js';
import { createMigrationService } from '../../src/migrations/migration.module.js';
import { MigrationService } from '../../src/migrations/migration.service.js';
import { MigratorClient } from '../../src/migrations/migrator.client.js';
import { TargetDatabaseRepository } from '../../src/migrations/target-database.repository.js';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from '../../src/migrations/migration.errors.js';
import type { MigrationRefusal } from '../../src/migrations/migration.errors.js';
import type { MigrationTarget } from '../../src/migrations/migration.types.js';

const ADMIN_URL = process.env.DB_TEST_ADMIN_URL;
assert.ok(
  ADMIN_URL !== undefined && ADMIN_URL !== '',
  'DB_TEST_ADMIN_URL is required (disposable instance only)',
);
const adminUrl: string = ADMIN_URL;
const migrations = createMigrationService();
const FIXTURE = resolve(import.meta.dirname, '../fixtures/migrations');
const CLI = resolve(
  import.meta.dirname,
  '../../dist/src/migrations/migrate.entry.js',
);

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

/** A database owned by a fresh migration role, with a runtime role allowed to connect. */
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
    connectionString: urlFor('postgres', new URL(adminUrl).password, db),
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

/** What the migrate command reads to reach this database. */
function commandEnv({ target }: Fixture) {
  return {
    PATH: process.env.PATH,
    DATABASE_URL: target.connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: target.expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: target.expectedRole,
  };
}

function ledgerCount(url: string): Promise<number> {
  return withClient(
    url,
    async (c) =>
      must(
        (
          await c.query<{ entries: number }>(
            `
  SELECT
    count(*)::int AS entries
  FROM
    drizzle.__drizzle_migrations
`,
          )
        ).rows[0],
      ).entries,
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

/** The columns of every table of the application schema. */
function readStructure(url: string): Promise<unknown[]> {
  return withClient(
    url,
    async (c) =>
      (
        await c.query<Record<string, unknown>>(
          `
  SELECT
    table_name,
    column_name,
    data_type
  FROM
    information_schema.columns
  WHERE
    table_schema = 'public'
  ORDER BY
    table_name,
    column_name
`,
        )
      ).rows,
  );
}

/** No ledger exists: nothing was ever applied. */
async function assertUntouched(url: string) {
  await assert.rejects(() => ledgerCount(url));
}

/** After the client has sent `muteAfter`, the server still gets it, but its answer is withheld. */
interface Muting {
  readonly muteAfter: string;
  /** Whether the connection to the client is then ended instead of left silent. */
  readonly end: boolean;
}

function isStallPoint(data: Buffer, at: unknown): boolean {
  return (typeof at === 'string' || Buffer.isBuffer(at)) && data.includes(at);
}

/** A TCP proxy to the server whose traffic can be silently stopped, one way or both. */
async function stallableProxy(
  upstreamUrl: string,
  stallAt?: string | Buffer | Muting,
) {
  const upstream = new URL(upstreamUrl);
  const state = { stalled: false, muted: false };
  const muting =
    typeof stallAt === 'object' && 'muteAfter' in stallAt ? stallAt : undefined;
  const sockets = new Set<Socket>();
  // Half open, so that a silent server does not answer the end of a connection either.
  const proxy: Server = createServer({ allowHalfOpen: true }, (client) => {
    client.on('end', () => {
      if (!state.stalled) {
        client.end();
      }
    });
    const server = connect(Number(upstream.port), upstream.hostname);
    sockets.add(client);
    sockets.add(server);
    client.on('data', (d) => {
      if (muting !== undefined) {
        state.muted ||= d.includes(muting.muteAfter);
      } else if (isStallPoint(d, stallAt)) {
        state.stalled = true;
      }
      if (!state.stalled) {
        server.write(d);
      }
    });
    server.on('data', (d) => {
      if (state.muted) {
        if (muting?.end === true) {
          client.destroy();
        }
      } else if (!state.stalled) {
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

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
});
afterAll(async () => {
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
    c.query(`
  INSERT INTO
    db_component_fixture
  VALUES
    (1, 5)
`),
  );
  await migrations.applyMigrations(f.target, FIXTURE);
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));
  assert.equal(await ledgerCount(f.target.connectionString), 2);
  const rows = await withClient(f.target.connectionString, (c) =>
    c.query(`
  SELECT
    id,
    amount,
    note
  FROM
    db_component_fixture
`),
  );
  assert.deepEqual(rows.rows, [{ id: 1, amount: 5, note: null }]);
});

test('DB-20 DB-23 the runtime credential migrates nothing, whatever the expected names say', async () => {
  const f = await provision();
  await assert.rejects(
    migrations.applyMigrations(
      { ...f.target, connectionString: f.runtimeUrl },
      FIXTURE,
    ),
    refused('identity'),
  );
  await assertUntouched(f.target.connectionString);
});

test('DB-20 DB-27 a database that holds tables but no ledger is refused and left as it was', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, (c) =>
    c.query('CREATE TABLE foreign_thing (id int)'),
  );
  await assert.rejects(
    migrations.applyMigrations(f.target, FIXTURE),
    refused('occupied-without-ledger'),
  );
  await assertUntouched(f.target.connectionString);
});

test('DB-20 DB-26 a database whose ledger holds another migration takes no further one', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  await withClient(f.target.connectionString, (c) =>
    c.query(`
  UPDATE drizzle.__drizzle_migrations
  SET
    hash = 'x'
`),
  );
  await assert.rejects(
    migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE)),
    refused('ledger-mismatch'),
  );
  assert.equal(await ledgerCount(f.target.connectionString), 1);
});

test('DB-29 an older version run on a database that is ahead changes nothing, succeeds and counts the further entries', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));
  const before = await readStructure(f.target.connectionString);

  const run = migrations.applyMigrations(f.target, FIXTURE);

  assert.deepEqual(await Promise.all([run]), [1]);
  assert.deepEqual(await readStructure(f.target.connectionString), before);
  assert.equal(await ledgerCount(f.target.connectionString), 2);
});

test('DB-31 DB-32 the built command exits 0 on a database that is ahead and says so', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));

  const run = spawnSync(process.execPath, [CLI, FIXTURE], {
    env: commandEnv(f),
    encoding: 'utf8',
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    run.stdout,
    'The database is ahead of this version by 1 migration(s). Nothing was changed.\n',
  );
});

test.each([
  { name: 'its own pending entry instead of the one applied', own: true },
  { name: 'a shorter history whose known part differs', own: false },
])(
  'DB-20 DB-26 a version with $name is refused by a database that holds more, and changes nothing',
  async ({ own }) => {
    const f = await provision();
    await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));
    if (!own) {
      await withClient(f.target.connectionString, (c) =>
        c.query(`
  UPDATE drizzle.__drizzle_migrations
  SET
    hash = 'x'
  WHERE
    created_at = 1
`),
      );
    }
    const before = await readStructure(f.target.connectionString);

    await assert.rejects(
      migrations.applyMigrations(
        f.target,
        own
          ? historyPlus(
              'ALTER TABLE db_component_fixture ADD COLUMN other int;\n',
            )
          : FIXTURE,
      ),
      refused('ledger-mismatch'),
    );

    assert.deepEqual(await readStructure(f.target.connectionString), before);
    assert.equal(await ledgerCount(f.target.connectionString), 2);
  },
);

test('DB-20 DB-25 a concurrent run is refused at once, not queued', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, async (holder) => {
    await holder.query(`
  SELECT
    pg_advisory_lock(683291351::bigint)
`);
    const started = Date.now();
    await assert.rejects(
      migrations.applyMigrations(f.target, FIXTURE),
      refused('lock-busy'),
    );
    assert.ok(Date.now() - started < 3000);
    await holder.query(`
  SELECT
    pg_advisory_unlock(683291351::bigint)
`);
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

/** `statement` run in the database of `f` by the server's superuser, another role than its migrator. */
function asSuperuser(f: Fixture, statement: string) {
  return withClient(urlFor('postgres', new URL(adminUrl).password, f.db), (c) =>
    c.query(statement),
  );
}

test('DB-18 an object of another role that no migration touches does not stop the run', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  await asSuperuser(f, 'CREATE TABLE public.alien (id int)');

  await migrations.applyMigrations(f.target, historyPlus(APPEND_NOTE));

  assert.equal(await ledgerCount(f.target.connectionString), 2);
});

test('DB-19 DB-30 a migration of a table that another role owns changes nothing', async () => {
  const f = await provision();
  await migrations.applyMigrations(f.target, FIXTURE);
  await asSuperuser(f, 'ALTER TABLE db_component_fixture OWNER TO postgres');

  await assert.rejects(
    migrations.applyMigrations(
      f.target,
      historyPlus(
        `CREATE TABLE half_done (id int);\n--> statement-breakpoint\n${APPEND_NOTE}`,
      ),
    ),
    (error: unknown) => error instanceof MigrationUnconfirmedError,
  );

  assert.equal(await ledgerCount(f.target.connectionString), 1);
  const { rows } = await asSuperuser(
    f,
    "SELECT to_regclass('public.half_done') AS found",
  );
  assert.deepEqual(rows, [{ found: null }]);
});

test('DB-19 a ledger schema that another role owns leaves the database empty', async () => {
  const f = await provision();
  await asSuperuser(f, 'CREATE SCHEMA drizzle');

  await assert.rejects(migrations.applyMigrations(f.target, FIXTURE), {
    code: '42501',
  });

  const { rows } = await asSuperuser(
    f,
    "SELECT to_regclass('public.db_component_fixture') AS found",
  );
  assert.deepEqual(rows, [{ found: null }]);
});

test('DB-31 the migrate command applies the history of the folder it is given, exits 0, and exits 0 again with nothing pending', async () => {
  const f = await provision();
  const env = commandEnv(f);
  for (let run = 0; run < 2; run += 1) {
    const result = spawnSync(process.execPath, [CLI, FIXTURE], {
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await ledgerCount(f.target.connectionString), 1);
  }
});

test('DB-31 the migrate command without a folder exits 1, says so and changes nothing', async () => {
  const f = await provision();

  const result = spawnSync(process.execPath, [CLI], {
    env: commandEnv(f),
    encoding: 'utf8',
    timeout: 60_000,
  });

  assert.equal(
    result.stderr,
    'Migration not started: migrations folder argument not set.\n',
  );
  assert.equal(result.status, 1);
  const { rows } = await asSuperuser(
    f,
    "SELECT to_regclass('drizzle.__drizzle_migrations') AS found",
  );
  assert.deepEqual(rows, [{ found: null }]);
});

test('DB-31 DB-32 a migrate command that cannot run exits 1 and prints nothing but its reason', () => {
  const result = spawnSync(process.execPath, [CLI, FIXTURE], {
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
          await c.query<{ entries: number }>(
            `
  SELECT
    count(*)::int AS entries
  FROM
    drizzle.__drizzle_migrations
`,
          )
        ).rows[0],
      ).entries,
      0,
    );
    for (const table of ['db_component_fixture', 'half_done']) {
      assert.equal(
        must(
          (
            await c.query<{ found: string | null }>(
              `
  SELECT
    to_regclass($1) AS found
`,
              [`public.${table}`],
            )
          ).rows[0],
        ).found,
        null,
      );
    }
    assert.equal(
      must(
        (
          await c.query<{ ok: boolean }>(
            `
  SELECT
    pg_try_advisory_lock(683291351::bigint) AS ok
`,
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

describe('transactions', () => {
  let database: Database;
  beforeAll(async () => {
    const f = await provision();
    await migrations.applyMigrations(f.target, FIXTURE);
    database = createDatabase(
      readDatabaseConfig({ DATABASE_URL: f.target.connectionString }),
      () => undefined,
    );
  });
  afterAll(() => database.close());

  const insert = (executor: Pick<Db, 'execute'>, id: number, amount = 1) =>
    executor.execute(
      sql`
  INSERT INTO
    db_component_fixture
  VALUES
    (
      ${id},
      ${amount}
    )
`,
    );
  /** Which of these rows another connection sees. */
  const stored = async (...ids: number[]) => {
    const { rows } = await database.db.execute<{ id: number }>(
      sql`
  SELECT
    id
  FROM
    db_component_fixture
  WHERE
    id IN ${ids}
  ORDER BY
    id
`,
    );
    return rows.map((row) => row.id);
  };

  test('DB-11 a transaction that resolves is committed and returns its value', async () => {
    const value = await database.db.transaction(async (tx) => {
      await insert(tx, 10);
      return 'committed';
    });
    assert.equal(value, 'committed');
    assert.deepEqual(await stored(10), [10]);
  });

  test('DB-12 a transaction that throws leaves nothing and rejects with what was thrown', async () => {
    const boom = new Error('boom');
    await assert.rejects(
      database.db.transaction(async (tx) => {
        await insert(tx, 20);
        throw boom;
      }),
      (error) => error === boom,
    );
    assert.deepEqual(await stored(20), []);
  });

  test('DB-14 a failed savepoint undoes its own work only, though the server refused a statement in it', async () => {
    await database.db.transaction(async (tx) => {
      await insert(tx, 30);
      await assert.rejects(
        tx.transaction(async (inner) => {
          await insert(inner, 31);
          await insert(inner, 32, -1);
        }),
        (error: { cause?: { code?: string } }) => error.cause?.code === '23514',
      );
      await tx.transaction((inner) => insert(inner, 33));
    });
    assert.deepEqual(await stored(30, 31, 32, 33), [30, 33]);
  });
});

test('DB-6 DB-39 DB-40 the check fails within its bound while the pool is saturated, and succeeds once it is not', async () => {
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
    database.db.execute(sql`
  SELECT
    pg_sleep(5)
`),
    (e: { cause?: { code?: string } }) => e.cause?.code === '57014',
  );
  assert.ok(Date.now() - started < 3000);
  assert.equal(
    Number(
      must(
        (
          await database.db.execute(sql`
  SELECT
    1 AS one
`)
        ).rows[0],
      ).one,
    ),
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
        await tx.execute(sql`
  SELECT
    1
`);
        await new Promise((r) => setTimeout(r, 1000));
        await tx.execute(sql`
  SELECT
    1
`);
      }),
    );
    assert.equal(
      Number(
        must(
          (
            await database.db.execute(sql`
  SELECT
    1 AS one
`)
          ).rows[0],
        ).one,
      ),
      1,
    );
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
      must(
        (
          await executor.execute(sql`
  SELECT
    pg_backend_pid() AS pid
`)
        ).rows[0],
      ).pid,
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

test('DB-10 a connection that stops answering the check is discarded, and the next check uses a new one', async () => {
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

test('DB-10 DB-74 a transaction whose connection stops answering rejects within twice the statement bound', async () => {
  const f = await provision();
  const proxy = await stallableProxy(f.target.connectionString);
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: proxy.url,
      DB_POOL_MAX: '1',
      DB_STATEMENT_TIMEOUT_MS: '200',
    }),
    () => {
      void 0;
    },
  );
  try {
    const started = Date.now();
    await assert.rejects(
      database.db.transaction(async (tx) => {
        proxy.state.stalled = true;
        await tx.execute(sql`
  SELECT
    1
`);
      }),
    );
    // Twice the 200 ms and the margin of one second; the rest is for a slow machine.
    assert.ok(Date.now() - started < 4000);
    assert.equal(database.db.$client.totalCount, 0);
  } finally {
    await proxy.close(); // ends a hung query before the pool closes
    await database.close();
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
    await database.db.execute(sql`
  SELECT
    1
`);
    proxy.state.stalled = true;
    // A hung query must not hang the suite: give it three seconds.
    const outcome = await Promise.race([
      database.db
        .execute(
          sql`
  SELECT
    1
`,
        )
        .then(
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

function quiet(): void {
  void 0;
}

/** A pool of one connection, as the migrator, whose transactions are limited to `limit` ms. */
function limitedDatabase(url: string, limit: number): Database {
  return createDatabase(
    readDatabaseConfig({
      DATABASE_URL: url,
      DB_POOL_MAX: '1',
      DB_TRANSACTION_TIMEOUT_MS: String(limit),
    }),
    quiet,
  );
}

async function backend(executor: { execute: Db['execute'] }): Promise<number> {
  const { rows } = await executor.execute(sql`
  SELECT
    pg_backend_pid() AS pid
`);
  return Number(must(rows[0]).pid);
}

/** The server's own code for a transaction that ran past its limit. */
function timedOut(error: { cause?: { code?: string } }): boolean {
  return error.cause?.code === '25P04';
}

test('DB-76 many short statements in one transaction are ended at the limit, nothing is saved and the next query uses another connection', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, (c) =>
    c.query('CREATE TABLE step (n integer)'),
  );
  const database = limitedDatabase(f.target.connectionString, 500);
  try {
    const before = await backend(database.db);
    await assert.rejects(
      database.db.transaction(async (tx) => {
        for (let n = 0; n < 30; n += 1) {
          await tx.execute(sql`
  INSERT INTO
    step
  VALUES
    (${n})
`);
          await tx.execute(sql`
  SELECT
    pg_sleep(0.05)
`);
        }
      }),
    );
    assert.notEqual(await backend(database.db), before);
    const saved = await database.db.execute(sql`
  SELECT
    n
  FROM
    step
`);
    assert.equal(saved.rows.length, 0);
  } finally {
    await database.close();
  }
});

test('DB-76 a statement outside a transaction is under the limit too', async () => {
  const f = await provision();
  const database = limitedDatabase(f.target.connectionString, 1000);
  try {
    await assert.rejects(
      database.db.execute(sql`
  SELECT
    pg_sleep(3)
`),
      timedOut,
    );
    await database.checkConnection();
  } finally {
    await database.close();
  }
});

test('DB-77 a shorter limit of a transaction holds only after the limit was set to 0', async () => {
  const f = await provision();
  const database = limitedDatabase(f.target.connectionString, 8000);
  const shorter = (first: boolean) =>
    database.db.transaction(async (tx) => {
      if (first) {
        await tx.execute(sql`
  SET
    LOCAL transaction_timeout = 0
`);
      }
      await tx.execute(sql`
  SET
    LOCAL transaction_timeout = 1000
`);
      await tx.execute(sql`
  SELECT
    pg_sleep(3)
`);
      return 'ran past 1 s';
    });
  try {
    assert.equal(await shorter(false), 'ran past 1 s');
    await assert.rejects(shorter(true), timedOut);
  } finally {
    await database.close();
  }
});

/** What `asked` is refused with, as db reads it. */
async function failureOf(asked: Promise<unknown>) {
  const error: unknown = await asked.then(
    () => assert.fail('it succeeded'),
    (failure: unknown) => failure,
  );
  return readDatabaseFailure(error);
}

/** A table whose deferred rule refuses a second `n` at the commit, not before. */
async function noteTable(url: string) {
  await withClient(url, (c) =>
    c.query(`
  CREATE TABLE note (
    n integer CONSTRAINT note_once UNIQUE DEFERRABLE INITIALLY DEFERRED
  )
`),
  );
}

function addNote(executor: { execute: Db['execute'] }, n: number) {
  return executor.execute(sql`
  INSERT INTO
    note (n)
  VALUES
    (${n})
`);
}

async function countNotes(executor: { execute: Db['execute'] }) {
  const { rows } = await executor.execute(sql`
  SELECT
    n
  FROM
    note
`);
  return rows.length;
}

test('DB-71 DB-81 a commit that the server refuses or rolls back is refused, and nothing is stored', async () => {
  const f = await provision();
  await noteTable(f.target.connectionString);
  const database = limitedDatabase(f.target.connectionString, 8000);
  try {
    await addNote(database.db, 1);
    assert.deepEqual(
      await failureOf(database.db.transaction((tx) => addNote(tx, 1))),
      { kind: 'refused', sqlstate: '23505' },
    );
    assert.deepEqual(
      await failureOf(
        database.db.transaction(async (tx) => {
          await addNote(tx, 2);
          await addNote(tx, 3);
          // A refused statement that the caller swallows: the commit is answered ROLLBACK.
          await tx
            .execute(
              sql`
  SELECT
    1 / 0
`,
            )
            .catch(quiet);
        }),
      ),
      { kind: 'refused' },
    );
    assert.equal(await countNotes(database.db), 1);
  } finally {
    await database.close();
  }
});

test.each([
  { name: 'gets no answer', end: false, code: 'NO_ANSWER' },
  { name: 'ends the connection', end: true, code: 'CONNECTION_LOST' },
])(
  'DB-71 DB-80 DB-83 a commit that the server stored and that $name is unanswered',
  async ({ end, code }) => {
    const f = await provision();
    await noteTable(f.target.connectionString);
    const proxy = await stallableProxy(f.target.connectionString, {
      muteAfter: 'commit',
      end,
    });
    const database = createDatabase(
      readDatabaseConfig({
        DATABASE_URL: proxy.url,
        DB_STATEMENT_TIMEOUT_MS: '300',
      }),
      quiet,
    );
    try {
      assert.deepEqual(
        await failureOf(database.db.transaction((tx) => addNote(tx, 1))),
        { kind: 'unanswered', code },
      );
      await withClient(f.target.connectionString, async (c) => {
        const { rows } = await c.query(`
  SELECT
    n
  FROM
    note
`);
        assert.equal(rows.length, 1);
      });
    } finally {
      await proxy.close();
      await database.close();
    }
  },
);

test('DB-71 DB-83 a connection that the server or the network ends is unanswered, in a transaction too', async () => {
  const f = await provision();
  const database = limitedDatabase(f.target.connectionString, 8000);
  const end = (pid: number) =>
    admin.query(
      `
  SELECT
    pg_terminate_backend($1)
`,
      [pid],
    );
  try {
    // Ended while a statement runs: the server says why.
    const pid = await backend(database.db);
    const running = failureOf(
      database.db.execute(sql`
  SELECT
    pg_sleep(5)
`),
    );
    await new Promise((r) => setTimeout(r, 300));
    await end(pid);
    assert.deepEqual(await running, { kind: 'unanswered', sqlstate: '57P01' });
    // Ended between two statements: the transaction rejects with the connection's own error.
    assert.equal(
      (
        await failureOf(
          database.db.transaction(async (tx) => {
            await end(await backend(tx));
            await new Promise((r) => setTimeout(r, 300));
          }),
        )
      )?.kind,
      'unanswered',
    );
  } finally {
    await database.close();
  }
  const proxy = await stallableProxy(f.target.connectionString);
  const cut = createDatabase(
    readDatabaseConfig({ DATABASE_URL: proxy.url }),
    quiet,
  );
  try {
    assert.deepEqual(
      await failureOf(
        cut.db.transaction(async () => {
          await proxy.close();
          await new Promise((r) => setTimeout(r, 300));
        }),
      ),
      { kind: 'unanswered', code: 'CONNECTION_LOST' },
    );
  } finally {
    await cut.close();
  }
});

test('DB-71 DB-81 no free connection in time is no_connection, and the server’s waits have their own kinds', async () => {
  const f = await provision();
  await noteTable(f.target.connectionString);
  const one = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: f.target.connectionString,
      DB_POOL_MAX: '1',
      DB_CONNECT_TIMEOUT_MS: '500',
    }),
    quiet,
  );
  const many = limitedDatabase(f.target.connectionString, 8000);
  const lock = sql`
  LOCK TABLE note IN ACCESS EXCLUSIVE MODE
`;
  try {
    const held = await one.db.$client.connect();
    assert.deepEqual(await failureOf(addNote(one.db, 1)), {
      kind: 'no_connection',
    });
    held.release();
    await withClient(f.target.connectionString, async (holder) => {
      await holder.query('BEGIN');
      await holder.query('LOCK TABLE note');
      assert.deepEqual(
        await failureOf(
          one.db.transaction(async (tx) => {
            await tx.execute(sql`
  SET
    LOCAL lock_timeout = 200
`);
            await tx.execute(lock);
          }),
        ),
        { kind: 'lock_timeout', sqlstate: '55P03' },
      );
      await holder.query('ROLLBACK');
    });
    await addNote(one.db, 1);
    assert.deepEqual(
      await failureOf(
        one.db.transaction(
          async (tx) => {
            await countNotes(tx);
            await many.db.execute(sql`
  UPDATE note
  SET
    n = 2
`);
            await tx.execute(sql`
  UPDATE note
  SET
    n = 3
`);
          },
          { isolationLevel: 'repeatable read' },
        ),
      ),
      { kind: 'serialization', sqlstate: '40001' },
    );
    assert.deepEqual(
      await failureOf(
        one.db.transaction(async (tx) => {
          await tx.execute(sql`
  SET
    LOCAL statement_timeout = 200
`);
          await tx.execute(sql`
  SELECT
    pg_sleep(3)
`);
        }),
      ),
      { kind: 'canceled', sqlstate: '57014' },
    );
  } finally {
    await one.close();
    await many.close();
  }
});

test('DB-72 a real address connects with its TLS setting and is refused with any other parameter', async () => {
  const f = await provision();
  const url = f.target.connectionString;
  const database = limitedDatabase(`${url}?sslmode=disable`, 5000);
  try {
    await database.checkConnection();
  } finally {
    await database.close();
  }

  assert.throws(
    () => readDatabaseConfig({ DATABASE_URL: `${url}?statement_timeout=0` }),
    new Error(
      'Invalid database configuration: DATABASE_URL (parameter statement_timeout)',
    ),
  );
});

/** The migration run's own bounds, short enough to wait for. */
const SHORT_BOUNDS = {
  connectionTimeoutMillis: 2000,
  statement_timeout: 500,
  idle_in_transaction_session_timeout: 500,
  query_timeout: 700,
};

/** How one run against a server that falls silent at `stallAt` ends; a run that hangs is told apart. */
async function runAgainstSilence(stallAt: string | Buffer): Promise<unknown> {
  const f = await provision();
  const proxy = await stallableProxy(f.target.connectionString, stallAt);
  const service = new MigrationService(
    new MigratorClient(SHORT_BOUNDS),
    new TargetDatabaseRepository(),
  );
  let timer: NodeJS.Timeout | undefined;
  const run = service
    .applyMigrations({ ...f.target, connectionString: proxy.url }, FIXTURE)
    .then(
      () => 'succeeded',
      (error: unknown) => error,
    );
  try {
    return await Promise.race([
      run,
      new Promise((resolve) => {
        timer = setTimeout(resolve, 5000, 'still waiting');
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await proxy.close(); // ends a run that still waits
    await run;
  }
}

test('DB-70 a run whose server falls silent before applying fails in time, as not begun', async () => {
  const outcome = await runAgainstSilence('pg_is_in_recovery');

  assert.ok(outcome instanceof Error, String(outcome));
  assert.ok(!(outcome instanceof MigrationUnconfirmedError), outcome.message);
  assert.equal(outcome.message, 'Query read timeout');
});

test('DB-70 DB-30 a run whose server falls silent while applying fails in time, as unconfirmed', async () => {
  const outcome = await runAgainstSilence('db_component_fixture');

  assert.ok(outcome instanceof MigrationUnconfirmedError, String(outcome));
});

/** What a client sends last: the message that ends its session. */
const TERMINATE = Buffer.from([0x58, 0, 0, 0, 4]);

test('DB-79 a run whose server falls silent after the last answer still ends, as succeeded', async () => {
  assert.equal(await runAgainstSilence(TERMINATE), 'succeeded');
});

/** A value that no error may hold. */
const PRIVATE = 'private-words-424242';

test('DB-67 DB-68 no refused, cancelled or unsent statement leaves its values or a row in the error', async () => {
  const f = await provision();
  await asSuperuser(
    f,
    `
      CREATE TABLE said (
        id int PRIMARY KEY,
        body text NOT NULL,
        words text CONSTRAINT said_short CHECK (length(words) < 5),
        once text CONSTRAINT said_once UNIQUE DEFERRABLE INITIALLY DEFERRED
      );
      GRANT SELECT, INSERT ON said TO ${new URL(f.runtimeUrl).username}
    `,
  );
  const open = () =>
    createDatabase(
      readDatabaseConfig({
        DATABASE_URL: f.runtimeUrl,
        DB_STATEMENT_TIMEOUT_MS: '300',
      }),
      () => {
        void 0;
      },
    );
  const { db, close } = open();
  const closed = open();
  await closed.close();
  await db.execute(sql`
    INSERT INTO
      said (id, body, once)
    VALUES
      (1, 'x', ${PRIVATE})
  `);
  const cases: [string | undefined, () => Promise<unknown>][] = [
    [
      '23505',
      () =>
        db.execute(sql`
          INSERT INTO
            said (id, body)
          VALUES
            (1, ${PRIVATE})
        `),
    ],
    [
      '23514',
      () =>
        db.execute(sql`
          INSERT INTO
            said (id, body, words)
          VALUES
            (2, 'x', ${PRIVATE})
        `),
    ],
    [
      '23502',
      () =>
        db.execute(sql`
          INSERT INTO
            said (id, words)
          VALUES
            (3, ${PRIVATE})
        `),
    ],
    [
      '22P02',
      () =>
        db.execute(sql`
          SELECT
            ${PRIVATE}::int
        `),
    ],
    [
      '57014',
      () =>
        db.execute(sql`
          SELECT
            pg_sleep(5),
            ${PRIVATE}::text
        `),
    ],
    // Refused at the commit, where the deferred rule is checked.
    [
      '23505',
      () =>
        db.transaction((tx) =>
          tx.execute(sql`
            INSERT INTO
              said (id, body, once)
            VALUES
              (4, 'x', ${PRIVATE})
          `),
        ),
    ],
    [
      'NO_CONNECTION',
      () =>
        closed.db.execute(sql`
          SELECT
            ${PRIVATE}::text
        `),
    ],
  ];
  for (const [code, run] of cases) {
    const failure: unknown = await run().then(
      () => undefined,
      (error: unknown) => error,
    );
    assert.ok(failure instanceof Error, `${String(code)} succeeded`);
    assert.ok(!allOf(failure).includes(PRIVATE), allOf(failure));
    const cause: unknown = Object(failure.cause);
    assert.ok(typeof cause === 'object' && cause !== null);
    assert.equal(Reflect.get(cause, 'code'), code);
    assert.equal(
      Reflect.get(cause, 'severity'),
      code === 'NO_CONNECTION' ? undefined : 'ERROR',
    );
  }
  await close();
});

test('DB-82 a run that a row refuses says the code, the constraint, the table and the statement, and not the row', async () => {
  const f = await provision();
  const insert = 'INSERT INTO db_component_fixture VALUES (424242, 0);';
  const history = historyPlus(
    `${insert}\n--> statement-breakpoint\n${insert}\n`,
  );

  const { line } = await migrations.migrateFromEnvironment(
    {
      DATABASE_URL: f.target.connectionString,
      DB_MIGRATE_EXPECTED_DATABASE: f.target.expectedDatabase,
      DB_MIGRATE_EXPECTED_ROLE: f.target.expectedRole,
    },
    history,
  );

  assert.match(line, /code 23505/);
  assert.match(line, /constraint db_component_fixture_pkey/);
  assert.match(line, /table db_component_fixture/);
  assert.ok(line.includes(insert), line);
  assert.doesNotMatch(line, /already exists|Key \(id\)/);
});
