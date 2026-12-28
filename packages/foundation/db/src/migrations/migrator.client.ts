import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { MigrationMeta } from 'drizzle-orm/migrator';
import type { Client } from 'pg';
import { CleaningClient } from '../connection/cleaning.client.js';

/** The bounds of one run's connection. */
export interface MigrationSettings {
  readonly connectionTimeoutMillis: number;
  readonly statement_timeout: number;
  readonly idle_in_transaction_session_timeout: number;
  readonly query_timeout: number;
}

const MIGRATION_SETTINGS: MigrationSettings = {
  connectionTimeoutMillis: 5000,
  statement_timeout: 60_000,
  idle_in_transaction_session_timeout: 60_000,
  // The server watches a statement's time; this ends the wait for a server that says nothing.
  query_timeout: 61_000,
};

/** The migration run's dedicated pg connection, and Drizzle's own history reader and migrator. */
export class MigratorClient {
  constructor(
    private readonly settings: MigrationSettings = MIGRATION_SETTINGS,
  ) {}

  /** The reviewed history, read with Drizzle's own reader. */
  readHistory(folder: string): MigrationMeta[] {
    return readMigrationFiles({ migrationsFolder: folder });
  }

  /** `work` on a connection of its own, which is ended however it settles. */
  async onDedicatedConnection(
    connectionString: string,
    work: (connection: Client) => Promise<void>,
  ): Promise<void> {
    // A migration's own `RAISE` is how it says why it stopped (DB-82).
    const client = new CleaningClient(
      { connectionString, ...this.settings },
      true,
    );
    // A broken connection rejects the next query; an unhandled 'error' event would crash the process.
    client.on('error', () => {
      void 0;
    });
    try {
      await client.connect();
      await work(client);
    } finally {
      // Ending the session releases the advisory lock. The outcome is already settled above.
      await this.endWithin(client);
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

  /** Ends the connection; a server that does not answer that gets its socket closed (DB-79). */
  private async endWithin(client: Client): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const cut = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        client.connection.stream.destroy();
        resolve();
      }, this.settings.connectionTimeoutMillis);
    });
    // The run's outcome stands however the end went.
    const ended = client.end().catch(() => {
      void 0;
    });
    await Promise.race([ended, cut]);
    clearTimeout(timer);
  }
}
