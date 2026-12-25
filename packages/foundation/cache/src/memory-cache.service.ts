import { metrics } from '@opentelemetry/api';
import { LRUCache } from 'lru-cache';

export interface MemoryCacheOptions {
  /** What the cache holds, as its metrics name it: never a key. */
  readonly name: string;
  readonly maxBytes: number;
  readonly lifetimeMs: number;
}

/** In seconds: from a read of one row to one that hangs. */
const LOAD_BOUNDARIES = [
  0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];

/** Values that never change, kept in this process's memory until they expire or make room. */
export class MemoryCacheService<Value extends object> {
  private readonly entries: LRUCache<string, Value>;
  private readonly labels: Readonly<Record<string, string>>;
  private readonly requests;
  private readonly loads;

  constructor(private readonly options: MemoryCacheOptions) {
    this.labels = { 'offscreen.cache.name': options.name };
    const meter = metrics.getMeter('offscreen.cache');
    this.requests = meter.createCounter('offscreen.cache.requests', {
      unit: '{request}',
    });
    this.loads = meter.createHistogram('offscreen.cache.load.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: LOAD_BOUNDARIES },
    });
    const evictions = meter.createCounter('offscreen.cache.evictions', {
      unit: '{entry}',
    });
    this.entries = new LRUCache({
      maxSize: options.maxBytes,
      // The clock that `readStartedAt` is a time of.
      perf: { now: () => performance.now() },
      // Two bytes are the most a character takes in memory.
      sizeCalculation: (value, key) =>
        2 * (key.length + JSON.stringify(value).length),
      dispose: (_value, key, reason) => {
        // An expired value that nobody asked for again also leaves as `evict`.
        if (reason === 'evict' && this.entries.getRemainingTTL(key) > 0) {
          evictions.add(1, this.labels);
        }
      },
    });
  }

  /** The kept object itself, so its owner freezes a value before it keeps it. */
  find(key: string): Value | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.countRequest('hit');
    }
    return value;
  }

  /** After a miss: `readStartedAt` is the `performance.now()` at which the source was asked. */
  keep(key: string, value: Value, readStartedAt: number): void {
    this.countRequest('miss');
    this.loads.record((performance.now() - readStartedAt) / 1000, this.labels);
    // Shortened by chance, so that values kept together do not all end together.
    const ttl = this.options.lifetimeMs * (1 - Math.random() / 10);
    this.entries.set(key, value, { ttl, start: readStartedAt });
  }

  private countRequest(outcome: 'hit' | 'miss'): void {
    this.requests.add(1, {
      ...this.labels,
      'offscreen.cache.outcome': outcome,
    });
  }
}
