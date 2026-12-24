import type { Client } from 'pg';
import type { SessionIdentity } from './migration.rules.js';
import type { LedgerRow } from './migration.types.js';

const MIGRATION_LOCK = 683291351n;
const LOCK_TIMEOUT = '2s';

/** The catalog, lock and ledger of the database one migration run targets, on its connection. */
export class TargetDatabaseRepository {
  async findIdentity(client: Client): Promise<SessionIdentity | undefined> {
    const identity = await client.query<SessionIdentity>(
      'SELECT session_user, current_user, current_database() AS db, pg_is_in_recovery() AS recovery',
    );
    return identity.rows[0];
  }

  /** The role holds, directly or through membership, more than an ordinary role does. */
  async isPrivilegedRole(client: Client): Promise<boolean> {
    const privileged = await client.query(
      `SELECT 1 FROM pg_roles r
      WHERE pg_has_role(current_user, r.oid, 'USAGE')
        AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)`,
    );
    return privileged.rowCount !== 0;
  }

  async setSearchPath(client: Client): Promise<void> {
    await client.query("SELECT set_config('search_path', 'public', false)");
  }

  /** The session lock of one migration run; false when another run holds it. */
  async tryLock(client: Client): Promise<boolean> {
    const lock = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
      [MIGRATION_LOCK.toString()],
    );
    return lock.rows[0]?.acquired === true;
  }

  async setLockTimeout(client: Client): Promise<void> {
    await client.query("SELECT set_config('lock_timeout', $1, false)", [
      LOCK_TIMEOUT,
    ]);
  }

  /** Something in the application or ledger schema belongs to another role or is an invalid index. */
  async hasForeignObjects(client: Client): Promise<boolean> {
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
    return foreign.rowCount !== 0;
  }

  async readLedger(client: Client): Promise<LedgerRow[]> {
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

  async isOccupied(client: Client): Promise<boolean> {
    const result = await client.query(
      `SELECT 1 FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
      LIMIT 1`,
    );
    return result.rowCount !== 0;
  }
}
