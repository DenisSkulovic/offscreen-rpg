import { metrics } from '@opentelemetry/api';
import {
  DataPointType,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

export interface Measurement {
  readonly name: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly count: number;
  readonly sum: number | undefined;
  readonly boundaries: readonly number[];
}

/** Makes a fresh meter provider the process's own; the answer reads the histogram points it would export. */
export function measurements(): () => Promise<Measurement[]> {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .flatMap((scope) => scope.metrics)
      .flatMap((metric) =>
        metric.dataPointType === DataPointType.HISTOGRAM
          ? metric.dataPoints.map(({ attributes, value }) => ({
              name: metric.descriptor.name,
              unit: metric.descriptor.unit,
              attributes,
              count: value.count,
              sum: value.sum,
              boundaries: value.buckets.boundaries,
            }))
          : [],
      );
  };
}
