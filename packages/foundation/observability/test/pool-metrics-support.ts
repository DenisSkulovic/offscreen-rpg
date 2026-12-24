// A real in-process meter provider and a real pg Pool for the pool metric tests.
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import pg from 'pg';

export const SECRET = 'SECRET-CANARY';

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

/** A fresh global meter provider; returns a function that reads what it would export. */
export function recording() {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics, errors } = await reader.collect();
    const exported = resourceMetrics.scopeMetrics.flatMap(
      ({ scope, metrics: list }) =>
        list.map((metric) => ({ scope: scope.name, ...metric })),
    );
    const points: Record<string, unknown> = {};
    for (const { descriptor, dataPoints } of exported) {
      for (const { attributes, value } of dataPoints) {
        const {
          'db.client.connection.pool.name': pool,
          'db.client.connection.state': state,
          ...others
        } = attributes;
        const key = [descriptor.name, pool, state, ...Object.keys(others)]
          .filter(Boolean)
          .join(' ');
        points[key] = value;
      }
    }
    return { points, exported, errors };
  };
}

/** What `createDatabase` gives the pool metrics: the pool as `db.$client`, and `close`. */
export function database(
  options: { readonly connectionString?: string; readonly max?: number } = {},
) {
  const pool = new pg.Pool({
    connectionString: `postgresql://${SECRET}:${SECRET}@127.0.0.1:1/${SECRET}`,
    ...options,
  });
  let closing: Promise<void> | undefined;
  return { db: { $client: pool }, close: () => (closing ??= pool.end()) };
}
