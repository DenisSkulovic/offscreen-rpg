import { metrics } from '@opentelemetry/api';
import type {
  Attributes,
  BatchObservableCallback,
  BatchObservableResult,
  ObservableUpDownCounter,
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
export type PoolName = 'runtime' | 'admin' | 'billing';

type PoolInstruments = Record<
  'connections' | 'limit' | 'pending',
  ObservableUpDownCounter
>;

/** Reads one pool's counts at every metric export. */
export class PoolReportClient {
  constructor(
    private readonly pool: PoolCounts,
    private readonly poolName: PoolName,
  ) {}

  /** Starts the reading. Returns the function that stops it. */
  startReporting(): () => void {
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
      const read: BatchObservableCallback = (result) => {
        try {
          this.observeCounts(result, { connections, limit, pending });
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

  private observeCounts(
    result: BatchObservableResult,
    { connections, limit, pending }: PoolInstruments,
  ): void {
    const named: Attributes = {
      'db.client.connection.pool.name': this.poolName,
    };
    const { totalCount, idleCount, waitingCount } = this.pool;
    const { max } = this.pool.options;
    if (this.isCount(idleCount)) {
      result.observe(connections, idleCount, {
        ...named,
        'db.client.connection.state': 'idle',
      });
    }
    // "used" is every entry that is not idle, so it includes connections still opening.
    const used = totalCount - idleCount;
    if (
      this.isCount(totalCount) &&
      this.isCount(idleCount) &&
      this.isCount(used)
    ) {
      result.observe(connections, used, {
        ...named,
        'db.client.connection.state': 'used',
      });
    }
    if (this.isCount(max)) {
      result.observe(limit, max, named);
    }
    if (this.isCount(waitingCount)) {
      result.observe(pending, waitingCount, named);
    }
  }

  /** A count that is not a whole number of zero or more is left out, not reported as zero. */
  private isCount(value: unknown): value is number {
    return (
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    );
  }
}
