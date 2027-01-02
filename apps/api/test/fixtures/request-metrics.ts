// The API's own request metrics as an export sees them, without an SDK exporter.
import { metrics, type Attributes } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

/** The event streams count under the same meter. */
const REQUEST_DURATION = 'http.server.request.duration';

class CollectingReader extends MetricReader {
  protected override onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected override onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

export type RequestSeries = Readonly<{ attributes: Attributes; count: number }>;

/** Takes the process's meters; the answer is every request series so far with its count. */
export function recordRequests(): () => Promise<RequestSeries[]> {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .filter(({ scope }) => scope.name === 'offscreen.http')
      .flatMap((scope) => scope.metrics)
      .filter(({ descriptor }) => descriptor.name === REQUEST_DURATION)
      .flatMap(({ dataPoints }) =>
        dataPoints.map(({ attributes, value }) => {
          if (typeof value === 'number') {
            throw new Error('a request is recorded in a histogram');
          }
          return { attributes, count: value.count };
        }),
      );
  };
}
