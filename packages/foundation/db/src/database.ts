import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type QueryConfig } from 'pg';
import type { DatabaseConfig } from './config';

/** The read-only readiness probe must answer within this time or the connection is discarded. */
const PROBE_TIMEOUT_MS = 1000;

/**
 * One lazy native pg Pool and the native Drizzle client over it. Transactions are the
 * native `db.transaction` (corrected by the repository's pinned Drizzle patch); there is
 * no wrapper, queue, retry or telemetry here. `onBackgroundError` receives errors from
 * idle pooled connections and must not log raw error text or connection strings.
 */
export function createDatabase(
  config: DatabaseConfig,
  onBackgroundError: (error: Error) => void,
) {
  const pool = new Pool(config);
  // Required: an unhandled 'error' on an idle client would crash the process.
  pool.on('error', (error) => {
    try {
      onBackgroundError(error);
    } catch {
      // The sink must never throw into the pool.
    }
  });

  let closing: Promise<void> | undefined;
  return {
    db: drizzle(pool, { logger: false }),
    async checkConnection(): Promise<void> {
      // node-postgres supports a per-query `query_timeout`; its typings omit it.
      const probe: QueryConfig & { query_timeout: number } = {
        text: 'SELECT 1',
        query_timeout: PROBE_TIMEOUT_MS,
      };
      await pool.query(probe);
    },
    /** Idempotent; the host stops its own intake and awaits admitted work first. */
    close(): Promise<void> {
      closing ??= pool.end();
      return closing;
    },
  };
}

export type Database = ReturnType<typeof createDatabase>;

/** The native Drizzle client and its native transaction; no wrapper. */
export type Db = Database['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Either of the two. A function that must be atomic asks for `Tx`. */
export type Executor = Db | Tx;
