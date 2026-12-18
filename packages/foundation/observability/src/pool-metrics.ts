import {
  metrics,
  type Attributes,
  type BatchObservableCallback,
} from '@opentelemetry/api';

/** The counts of a native `pg` Pool that are read here. Reading them runs no SQL. */
export interface PoolCounts {
  /** Every connection the pool holds, including ones still connecting. */
  readonly totalCount: number;
  readonly idleCount: number;
  /** Callers waiting for a connection. */
  readonly waitingCount: number;
  readonly options: { readonly max?: number | undefined };
}

/** The fixed names of the pools. Never derived from configuration or identity. */
export type PoolName = 'runtime' | 'admin';

/** A count that is not a whole number of zero or more is left out, not reported as zero. */
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Starts reading the pool at every metric export. Returns the function that stops it. */
function reportPool(pool: PoolCounts, poolName: PoolName): () => void {
  try {
    const meter = metrics.getMeter('offscreen.db.pool');
    const instrument = (name: string, unit: string) =>
      meter.createObservableUpDownCounter(name, { unit });
    const connections = instrument(
      'db.client.connection.count',
      '{connection}',
    );
    const limit = instrument('db.client.connection.limit', '{connection}');
    const pending = instrument(
      'db.client.connection.pending_requests',
      '{request}',
    );
    const named: Attributes = { 'db.client.connection.pool.name': poolName };

    const read: BatchObservableCallback = (result) => {
      try {
        const { totalCount, idleCount, waitingCount } = pool;
        const { max } = pool.options;
        if (isCount(idleCount)) {
          result.observe(connections, idleCount, {
            ...named,
            'db.client.connection.state': 'idle',
          });
        }
        // "used" is every entry that is not idle, so it includes connections still opening.
        const used = totalCount - idleCount;
        if (isCount(totalCount) && isCount(idleCount) && isCount(used)) {
          result.observe(connections, used, {
            ...named,
            'db.client.connection.state': 'used',
          });
        }
        if (isCount(max)) {
          result.observe(limit, max, named);
        }
        if (isCount(waitingCount)) {
          result.observe(pending, waitingCount, named);
        }
      } catch {
        // An unreadable pool is not reported.
      }
    };
    const observed = [connections, limit, pending];
    meter.addBatchObservableCallback(read, observed);
    return () => {
      try {
        meter.removeBatchObservableCallback(read, observed);
      } catch {
        // Closing the pool matters more than this.
      }
    };
  } catch {
    // A telemetry fault never stops the database from opening.
    return () => {
      void 0;
    };
  }
}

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
