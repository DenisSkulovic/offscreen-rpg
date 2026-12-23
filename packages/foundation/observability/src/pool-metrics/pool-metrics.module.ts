import {
  reportPool,
  type PoolCounts,
  type PoolName,
} from './pool-report.client.js';

export type { PoolCounts, PoolName } from './pool-report.client.js';

/**
 * The same database, with its pool reported until `close` is called. Call after telemetry
 * has started: a meter taken earlier stays a no-op, which is also what it is with
 * telemetry off.
 *
 * The SDK keeps exporting the last value of a series it has seen, also after `close`, so
 * a process that closes a pool and lives on still shows it.
 */
export function withPoolMetrics<
  Database extends {
    readonly db: { readonly $client: PoolCounts };
    close(): Promise<void>;
  },
>(database: Database, poolName: PoolName): Database {
  const stop = reportPool(database.db.$client, poolName);
  return {
    ...database,
    close(): Promise<void> {
      stop();
      return database.close();
    },
  };
}
