import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import {
  MigrationLockBusyError,
  MigrationStateError,
  MigrationTargetError,
} from './errors';
import {
  assertAppliedPrefix,
  validateMigrationJournal,
  type AppliedMigrationLedgerRow,
} from './journal';

export { MigrationLockBusyError, MigrationStateError, MigrationTargetError };

const MIGRATION_LOCK = 683291351n;
const MIGRATION_SETTINGS = {
  connectionTimeoutMillis: 5000,
  statement_timeout: 60_000,
  idle_in_transaction_session_timeout: 60_000,
} as const;
const LOCK_TIMEOUT = '2s';
/** URL parameters that cannot change which server, role, database or schema is used. */
const ALLOWED_URL_PARAMS = new Set([
  'sslmode',
  'sslrootcert',
  'sslcert',
  'sslkey',
  'application_name',
]);

export type MigrationTarget = {
  /** Migrator login URL. Never the runtime or owner credential. */
  connectionString: string;
  expectedDatabase: string;
  expectedRole: string;
};

function parseTarget(target: MigrationTarget): void {
  let url: URL;
  try {
    url = new URL(target.connectionString);
  } catch {
    throw new MigrationTargetError('url');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new MigrationTargetError('url');
  }
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_URL_PARAMS.has(key)) {
      throw new MigrationTargetError('url-option');
    }
  }
  if (
    decodeURIComponent(url.username) !== target.expectedRole ||
    decodeURIComponent(url.pathname.slice(1)) !== target.expectedDatabase
  ) {
    throw new MigrationTargetError('url-identity');
  }
}

async function readLedger(
  client: Client,
): Promise<AppliedMigrationLedgerRow[]> {
  const exists = await client.query<{ ledger: string | null }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations') AS ledger",
  );
  if (!exists.rows[0]?.ledger) {
    return [];
  }
  const result = await client.query<AppliedMigrationLedgerRow>(
    'SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id ASC',
  );
  return result.rows;
}

async function publicTables(client: Client): Promise<string[]> {
  const result = await client.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
      ORDER BY 1`,
  );
  return result.rows.map((row) => row.name);
}

/** The migrator must be an ordinary login role, directly or through inherited membership. */
async function assertOrdinaryRole(client: Client): Promise<void> {
  const result = await client.query(
    `SELECT 1 FROM pg_roles r
      WHERE pg_has_role(current_user, r.oid, 'USAGE')
        AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)`,
  );
  if (result.rowCount !== 0) {
    throw new MigrationTargetError('privileged-role');
  }
}

/** Every relation in the application and ledger schemas belongs to the migrator and is usable. */
async function assertOwnedSchema(client: Client): Promise<void> {
  const foreign = await client.query(
    `SELECT 1 FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r','p','v','m','S','f')
        AND c.relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)
     UNION ALL
     SELECT 1 FROM pg_namespace n
      WHERE n.nspname IN ('public', 'drizzle')
        AND n.nspowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND NOT (n.nspowner = (SELECT oid FROM pg_roles WHERE rolname = 'pg_database_owner')
                 AND (SELECT datdba FROM pg_database WHERE datname = current_database())
                     = (SELECT oid FROM pg_roles WHERE rolname = current_user))
     UNION ALL
     SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'drizzle') AND NOT i.indisvalid`,
  );
  if (foreign.rowCount !== 0) {
    throw new MigrationStateError('ownership');
  }
}

function historyIdentity(migrationsFolder: string): string {
  return JSON.stringify(
    validateMigrationJournal(migrationsFolder).map((e) => [
      e.folderMillis,
      e.hash,
    ]),
  );
}

async function run(client: Client, target: MigrationTarget, folder: string) {
  const entries = validateMigrationJournal(folder);
  const before = historyIdentity(folder);

  const identity = await client.query<{
    session_user: string;
    current_user: string;
    db: string;
    recovery: boolean;
  }>(
    'SELECT session_user, current_user, current_database() AS db, pg_is_in_recovery() AS recovery',
  );
  const who = identity.rows[0];
  if (
    who?.session_user !== target.expectedRole ||
    who.current_user !== target.expectedRole ||
    who.db !== target.expectedDatabase ||
    who.recovery !== false
  ) {
    throw new MigrationTargetError('identity');
  }
  await assertOrdinaryRole(client);
  await client.query("SELECT set_config('search_path', 'public', false)");

  const lock = await client.query<{ acquired: boolean }>(
    'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
    [MIGRATION_LOCK.toString()],
  );
  if (lock.rows[0]?.acquired !== true) {
    throw new MigrationLockBusyError();
  }
  await client.query("SELECT set_config('lock_timeout', $1, false)", [
    LOCK_TIMEOUT,
  ]);

  const applied = await readLedger(client);
  assertAppliedPrefix(entries, applied);
  if (applied.length === 0 && (await publicTables(client)).length > 0) {
    // A missing ledger is not permission to adopt unrelated objects.
    throw new MigrationStateError('occupied-without-ledger');
  }
  await assertOwnedSchema(client);
  await migrate(drizzle(client, { logger: false }), {
    migrationsFolder: folder,
    migrationsSchema: 'drizzle',
    migrationsTable: '__drizzle_migrations',
  });

  const after = await readLedger(client);
  assertAppliedPrefix(entries, after);
  if (after.length !== entries.length) {
    throw new MigrationStateError('ledger-length');
  }
  await assertOwnedSchema(client);
  if (historyIdentity(folder) !== before) {
    throw new MigrationStateError('input-changed');
  }
}

/**
 * Applies the reviewed history with the public native Drizzle migrator on one dedicated
 * client after verifying the exact target and migrator role. Success means the native
 * migration or no-op, the expected ledger and schema, and the client close all settled.
 * A failure after DDL began is unconfirmed: inspect the durable ledger; never replay blindly.
 */
export async function applyMigrations(
  target: MigrationTarget,
  migrationsFolder: string,
): Promise<void> {
  parseTarget(target);
  const client = new Client({
    connectionString: target.connectionString,
    ...MIGRATION_SETTINGS,
  });
  let connectionError: Error | undefined;
  client.on('error', (error) => {
    connectionError = error;
  });

  let failure: { error: unknown } | undefined;
  try {
    await client.connect();
    await run(client, target, migrationsFolder);
    if (connectionError) {
      throw connectionError;
    }
  } catch (error) {
    failure = { error };
  }
  try {
    await client.end();
  } catch (error) {
    failure ??= { error };
  }
  if (failure) {
    throw failure.error;
  }
}
