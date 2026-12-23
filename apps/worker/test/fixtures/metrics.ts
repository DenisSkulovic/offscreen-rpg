// The real OpenTelemetry meter, collected in memory. Importing this registers it for the file.
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

class Reader extends MetricReader {
  protected override onForceFlush() {
    return Promise.resolve();
  }
  protected override onShutdown() {
    return Promise.resolve();
  }
}
const reader = new Reader();
metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));

/** One of the Worker's own metrics, as last collected. */
export async function metric(name: string) {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .filter((scope) => scope.scope.name === 'offscreen.worker')
    .flatMap((scope) => scope.metrics)
    .find((found) => found.descriptor.name === name);
}

/** The data points of the metric that belong to one source. */
export async function points(name: string, source: string) {
  const found = await metric(name);
  const all: readonly {
    readonly attributes: Readonly<Record<string, unknown>>;
    readonly value: unknown;
  }[] = found?.dataPoints ?? [];
  return all.filter(
    ({ attributes }) => attributes['messaging.destination.name'] === source,
  );
}
