// The figures of the event streams as an export sees them, without an SDK exporter.
import { metrics, type Attributes } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

class CollectingReader extends MetricReader {
  protected override onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected override onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

export type StreamSeries = Readonly<{
  name: string;
  attributes: Attributes;
  value: unknown;
}>;

/** Takes the process's meters; the answer is every stream series so far. */
export function recordStreams(): () => Promise<StreamSeries[]> {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .filter(({ scope }) => scope.name === 'offscreen.http')
      .flatMap((scope) => scope.metrics)
      .flatMap(({ descriptor, dataPoints }) =>
        dataPoints.map(({ attributes, value }) => ({
          name: descriptor.name,
          attributes,
          value,
        })),
      );
  };
}

/** The series of `open` streams of one kind. */
export const open = (kind: string, value: number): StreamSeries => ({
  name: 'offscreen.http.stream.open',
  attributes: { 'offscreen.stream.kind': kind },
  value,
});

/** The series of streams of one kind that ended for one reason. */
export const ended = (kind: string, end: string, value = 1): StreamSeries => ({
  name: 'offscreen.http.stream.ended',
  attributes: { 'offscreen.stream.kind': kind, 'offscreen.stream.end': end },
  value,
});
