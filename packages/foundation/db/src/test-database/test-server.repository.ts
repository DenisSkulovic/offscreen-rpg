import type { Client } from 'pg';
import { MIGRATOR, PASSWORD, RUNTIME } from './test-server.rules.js';

const PREPARATION_LOCK = 7_140_926;

/**
 * What test databases ask of and set on their server. The rights are those of a checkout's own
 * server (infra/development/postgres-init.sh). It has no connection limits: files run side by side.
 */
export class TestServerRepository {
  async lock(server: Client): Promise<void> {
    await server.query(
      `
        SELECT
          pg_advisory_lock($1)
      `,
      [PREPARATION_LOCK],
    );
  }

  async unlock(server: Client): Promise<void> {
    await server.query(
      `
        SELECT
          pg_advisory_unlock($1)
      `,
      [PREPARATION_LOCK],
    );
  }

  /** Those of the two shared roles that exist. */
  async listRoles(server: Client): Promise<readonly string[]> {
    const { rows } = await server.query<{ readonly rolname: string }>(
      `
        SELECT
          rolname
        FROM
          pg_roles
        WHERE
          rolname = ANY ($1)
      `,
      [[MIGRATOR, RUNTIME]],
    );
    return rows.map(({ rolname }) => rolname);
  }

  async createRole(server: Client, role: string): Promise<void> {
    await server.query(
      `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${PASSWORD}'`,
    );
  }

  /** The database `name` with its own rights, which a copy does not take over from its template. */
  async createDatabase(
    server: Client,
    name: string,
    template: string,
  ): Promise<void> {
    await server.query(`CREATE DATABASE ${name} TEMPLATE ${template}`);
    await server.query(`
      REVOKE CONNECT, TEMPORARY ON DATABASE ${name} FROM PUBLIC;
      GRANT CONNECT, CREATE ON DATABASE ${name} TO ${MIGRATOR};
      GRANT CONNECT ON DATABASE ${name} TO ${RUNTIME};`);
  }

  async dropDatabase(server: Client, name: string): Promise<void> {
    await server.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }

  /** Who owns the application schema and what the runtime login gets on its later tables. */
  async grantSchema(database: Client): Promise<void> {
    await database.query(`
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      ALTER SCHEMA public OWNER TO ${MIGRATOR};
      GRANT USAGE, CREATE ON SCHEMA public TO ${MIGRATOR};
      GRANT USAGE ON SCHEMA public TO ${RUNTIME};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${RUNTIME};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public
        GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${RUNTIME};`);
  }

  /**
   * A finished template accepts no connections. That is its mark, and it keeps it copyable:
   * PostgreSQL refuses to copy a database someone is connected to.
   */
  async markFinished(server: Client, template: string): Promise<void> {
    await server.query(`ALTER DATABASE ${template} ALLOW_CONNECTIONS false`);
  }

  async isFinished(server: Client, template: string): Promise<boolean> {
    const { rowCount } = await server.query(
      `
        SELECT
          1
        FROM
          pg_database
        WHERE
          datname = $1
          AND NOT datallowconn
      `,
      [template],
    );
    return rowCount === 1;
  }

  /** How many sessions of the database `name` wait for a lock another session holds. */
  async countBlocked(server: Client, name: string): Promise<number> {
    const { rowCount } = await server.query(
      `
        SELECT
          1
        FROM
          pg_stat_activity
        WHERE
          datname = $1
          AND wait_event_type = 'Lock'
      `,
      [name],
    );
    return rowCount ?? 0;
  }
}
