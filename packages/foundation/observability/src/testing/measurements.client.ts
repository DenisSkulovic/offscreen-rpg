import {
  DataPointType,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';

/** One histogram point as the process would export it. */
export interface Measurement {
  readonly name: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly count: number;
  readonly sum: number | undefined;
  readonly boundaries: readonly number[];
}

/** A reader that exports nothing by itself: it is asked for what was recorded. */
export class MeasurementsClient extends MetricReader {
  /** A meter provider of which this reader reads every point. */
  readonly provider = new MeterProvider({ readers: [this] });

  /** The histogram points recorded so far. */
  async read(): Promise<Measurement[]> {
    const { resourceMetrics } = await this.collect();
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
  }

  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }

  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}
