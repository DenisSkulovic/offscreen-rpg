import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { QueryConfig } from 'pg';
import { CleaningClient } from './cleaning.client.js';
import type { DatabaseConfig } from './database-config.schema.js';
import { toNoConnectionError } from './statement-error.rules.js';

export type Database = DatabaseClient;
/** The native Drizzle client and its native transaction; no wrapper. */
export type Db = Database['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Either of the two. A function that must be atomic asks for `Tx`. */
export type Executor = Db | Tx;

/** The read-only readiness probe must answer within this time or the connection is discarded. */
const PROBE_TIMEOUT_MS = 1000;

/**
 * One lazy native pg Pool and the native Drizzle client over it. Transactions are the
 * native `db.transaction` (corrected by the repository's pinned Drizzle patch); there is
 * no wrapper, queue, retry or telemetry here. `onBackgroundError` receives errors from
 * idle pooled connections and must not log raw error text or connection strings.
 *
 * The operations are own properties, not prototype methods: a host may copy the object
 * with spread to add its own cleanup to `close`.
 */
export class DatabaseClient {
  readonly db;
  private readonly pool;
  private closing: Promise<void> | undefined;

  constructor(
    config: DatabaseConfig,
    onBackgroundError: (error: Error) => void,
  ) {
    const pool = new Pool({ ...config, Client: CleaningClient });
    // Required: an unhandled 'error' on an idle client would crash the process.
    pool.on('error', (error) => {
      try {
        onBackgroundError(error);
      } catch {
        // The sink must never throw into the pool.
      }
    });
    this.pool = pool;
    // Every query and transaction asks the pool for its connection here.
    Reflect.set(pool, 'connect', (callback?: unknown) =>
      this.checkOut(callback),
    );
    this.db = drizzle(pool, { logger: false });
  }

  checkConnection = async (): Promise<void> => {
    // node-postgres supports a per-query `query_timeout`; its typings omit it.
    const probe: QueryConfig & { readonly query_timeout: number } = {
      text: 'SELECT 1',
      query_timeout: PROBE_TIMEOUT_MS,
    };
    await this.pool.query(probe);
  };

  /** Idempotent; the host stops its own intake and awaits admitted work first. */
  close = (): Promise<void> => {
    this.closing ??= this.pool.end();
    return this.closing;
  };

  /** pg-pool's `connect`, read at each call, so that instrumentation that wraps it still runs. */
  private checkOut(callback: unknown): unknown {
    const connect: unknown = Reflect.get(Pool.prototype, 'connect');
    if (typeof connect !== 'function') {
      throw new TypeError('pg has no connect');
    }
    if (typeof callback !== 'function') {
      const connected: unknown = Reflect.apply(connect, this.pool, []);
      return Promise.resolve(connected).catch((error: unknown) => {
        throw toNoConnectionError(error);
      });
    }
    const answer = (error: unknown, ...rest: unknown[]): void => {
      Reflect.apply(callback, undefined, [
        error === null || error === undefined
          ? error
          : toNoConnectionError(error),
        ...rest,
      ]);
    };
    return Reflect.apply(connect, this.pool, [answer]) as unknown;
  }
}
