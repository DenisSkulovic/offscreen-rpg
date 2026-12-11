import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { MigrationRefusedError, MigrationUnconfirmedError } from './errors';
import { assertLedgerPrefix, readHistory, type LedgerRow } from './history';

export {
  MigrationRefusedError,
  MigrationUnconfirmedError,
  type MigrationRefusal,
} from './errors';

const MIGRATION_LOCK = 683291351n;
const MIGRATION_SETTINGS = {
  connectionTimeoutMillis: 5000,
  statement_timeout: 60_000,
  idle_in_transaction_session_timeout: 60_000,
} as const;
const LOCK_TIMEOUT = '2s';
/** URL parameters that cannot change the role, database, schema or the run's own bounds. */
const ALLOWED_URL_PARAMS = new Set([
  'sslmode',
  'sslrootcert',
  'sslcert',
  'sslkey',
  'application_name',
]);

export interface MigrationTarget {
  /** Migrator login URL. Never the runtime or owner credential. */
  connectionString: string;
  expectedDatabase: string;
  expectedRole: string;
}

function checkUrl(connectionString: string): void {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new MigrationRefusedError('url');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new MigrationRefusedError('url');
  }
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_URL_PARAMS.has(key)) {
      throw new MigrationRefusedError('url-option');
    }
  }
}

async function readLedger(client: Client): Promise<LedgerRow[]> {
  const exists = await client.query<{ ledger: string | null }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations') AS ledger",
  );
  if (!exists.rows[0]?.ledger) {
    return [];
  }
  const result = await client.query<LedgerRow>(
    'SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id',
  );
  return result.rows;
}

/** The connection is the expected role on the expected writable database, and that role is ordinary. */
async function checkIdentity(client: Client, target: MigrationTarget) {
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
    who.recovery
  ) {
    throw new MigrationRefusedError('identity');
  }
  const privileged = await client.query(
    `SELECT 1 FROM pg_roles r
      WHERE pg_has_role(current_user, r.oid, 'USAGE')
        AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)`,
  );
  if (privileged.rowCount !== 0) {
    throw new MigrationRefusedError('privileged-role');
  }
}

/** Nothing in the application and ledger schemas belongs to another role or is an invalid index. */
async function checkOwnership(client: Client): Promise<void> {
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
    throw new MigrationRefusedError('ownership');
  }
}

async function isOccupied(client: Client): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
      LIMIT 1`,
  );
  return result.rowCount !== 0;
}

/**
 * Applies the pending entries of the reviewed history in `migrationsFolder` with the native
 * Drizzle migrator, on one dedicated connection, after checking the exact target. Rejects
 * with `MigrationRefusedError` before any change, or `MigrationUnconfirmedError` once
 * applying began: then read the ledger; never replay blindly.
 */
export async function applyMigrations(
  target: MigrationTarget,
  migrationsFolder: string,
): Promise<void> {
  checkUrl(target.connectionString);
  const history = readHistory(migrationsFolder);
  const client = new Client({
    connectionString: target.connectionString,
    ...MIGRATION_SETTINGS,
  });
  // A broken connection rejects the next query; an unhandled 'error' event would crash the process.
  client.on('error', () => {
    void 0;
  });
  try {
    await client.connect();

    // 1. Before any change: the exact target, the session lock, then the ledger and schema.
    await checkIdentity(client, target);
    await client.query("SELECT set_config('search_path', 'public', false)");
    const lock = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
      [MIGRATION_LOCK.toString()],
    );
    if (lock.rows[0]?.acquired !== true) {
      throw new MigrationRefusedError('lock-busy');
    }
    await client.query("SELECT set_config('lock_timeout', $1, false)", [
      LOCK_TIMEOUT,
    ]);
    // Ownership first: a foreign-owned ledger schema would otherwise fail the ledger read.
    await checkOwnership(client);
    const applied = await readLedger(client);
    assertLedgerPrefix(history, applied);
    if (applied.length === 0 && (await isOccupied(client))) {
      // A missing ledger is not permission to adopt unrelated objects.
      throw new MigrationRefusedError('occupied-without-ledger');
    }

    // 2. Apply in one native transaction, then require the ledger to record the full history.
    try {
      await migrate(drizzle(client, { logger: false }), {
        migrationsFolder,
        migrationsSchema: 'drizzle',
        migrationsTable: '__drizzle_migrations',
      });
      const recorded = await readLedger(client);
      assertLedgerPrefix(history, recorded);
      if (recorded.length !== history.length) {
        throw new MigrationRefusedError('ledger-mismatch', recorded.length);
      }
    } catch (error) {
      throw new MigrationUnconfirmedError(error);
    }
  } finally {
    // Ending the session releases the advisory lock. The outcome is already settled above.
    await client.end().catch(() => {
      void 0;
    });
  }
}
