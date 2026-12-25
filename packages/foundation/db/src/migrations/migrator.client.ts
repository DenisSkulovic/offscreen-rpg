import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { MigrationMeta } from 'drizzle-orm/migrator';
import { Client } from 'pg';

const MIGRATION_SETTINGS = {
  connectionTimeoutMillis: 5000,
  statement_timeout: 60_000,
  idle_in_transaction_session_timeout: 60_000,
} as const;

/** The migration run's dedicated pg connection, and Drizzle's own history reader and migrator. */
export class MigratorClient {
  /** The reviewed history, read with Drizzle's own reader. */
  readHistory(folder: string): MigrationMeta[] {
    return readMigrationFiles({ migrationsFolder: folder });
  }

  /** `work` on a connection of its own, which is ended however it settles. */
  async onDedicatedConnection(
    connectionString: string,
    work: (connection: Client) => Promise<void>,
  ): Promise<void> {
    const client = new Client({ connectionString, ...MIGRATION_SETTINGS });
    // A broken connection rejects the next query; an unhandled 'error' event would crash the process.
    client.on('error', () => {
      void 0;
    });
    try {
      await client.connect();
      await work(client);
    } finally {
      // Ending the session releases the advisory lock. The outcome is already settled above.
      await client.end().catch(() => {
        void 0;
      });
    }
  }

  /** Drizzle's native migrator: every pending entry, in one transaction. */
  async applyPending(connection: Client, folder: string): Promise<void> {
    await migrate(drizzle(connection, { logger: false }), {
      migrationsFolder: folder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
  }
}
