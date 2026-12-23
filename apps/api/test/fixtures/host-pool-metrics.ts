// The database pool series as a metric export sees them, without an SDK exporter.
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';

/** Delta, so that a pool no longer read has no point at all. */
class CollectingReader extends MetricReader {
  constructor() {
    super({
      aggregationTemporalitySelector: () => AggregationTemporality.DELTA,
    });
  }
  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

/** Takes the process's meters; the answer is every pool's connection limit at that moment. */
export function recordPoolLimits(): () => Promise<unknown[][]> {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .filter(({ scope }) => scope.name === 'offscreen.db.pool')
      .flatMap(({ metrics: list }) => list)
      .filter(
        ({ descriptor }) => descriptor.name === 'db.client.connection.limit',
      )
      .flatMap(({ dataPoints }) =>
        dataPoints.map(({ attributes, value }) => [
          attributes['db.client.connection.pool.name'],
          value,
        ]),
      );
  };
}
