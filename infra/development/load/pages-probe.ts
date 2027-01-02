// Preloaded into the API process that `pnpm dev:load:pages` measures (DEV-95): it keeps the
// process's own instruments and answers the driver over the channel between the two.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import process from 'node:process';
import { metrics } from '@opentelemetry/api';
import {
  DataPointType,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';
import type { ProcessSample } from './pages-sample.ts';

/** The timer of the delay monitor fires this often, so this much of each delay is its own. */
const RESOLUTION_MS = 10;
/** A burst of reads takes seconds, so this misses none. */
const LOOK_EVERY_MS = 50;

class Reader extends MetricReader {
  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }

  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

const reader = new Reader();
// With telemetry off nothing else registers one, so the API's instruments are read here.
metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
const delay = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
delay.enable();

async function countWaiting(): Promise<number> {
  const { resourceMetrics } = await reader.collect();
  const points = resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter(
      (metric) =>
        metric.descriptor.name === 'db.client.connection.pending_requests',
    )
    .flatMap((metric) =>
      metric.dataPointType === DataPointType.SUM ? metric.dataPoints : [],
    );
  // Without the figure a run would report that nothing ever waited.
  if (points.length === 0) {
    throw new Error('dev: the API reports no waits for a connection');
  }
  return points.reduce((sum, point) => sum + point.value, 0);
}

const overMs = (nanoseconds: number) =>
  Math.max(0, nanoseconds / 1e6 - RESOLUTION_MS);

/** What was seen since the last `reset`. */
const seen = { looks: 0, waited: 0, waitingMost: 0, rssMb: 0 };
let looking: NodeJS.Timeout | undefined;

async function look(): Promise<void> {
  const waiting = await countWaiting();
  seen.looks += 1;
  seen.waited += waiting > 0 ? 1 : 0;
  seen.waitingMost = Math.max(seen.waitingMost, waiting);
  seen.rssMb = Math.max(seen.rssMb, process.memoryUsage.rss() / 2 ** 20);
}

function lookOn(): void {
  looking = setTimeout(() => {
    look().then(lookOn, () => process.exit(1));
  }, LOOK_EVERY_MS).unref();
}

function reset(): void {
  Object.assign(seen, { looks: 0, waited: 0, waitingMost: 0, rssMb: 0 });
  delay.reset();
  // From the first one on: the API then listens, and so has its pool.
  if (looking === undefined) {
    lookOn();
  }
}

function sample(): ProcessSample {
  return {
    rssMb: seen.rssMb,
    waitingMost: seen.waitingMost,
    waitingShare: seen.looks === 0 ? 0 : seen.waited / seen.looks,
    loopP99Ms: overMs(delay.percentile(99)),
    loopMaxMs: overMs(delay.max),
  };
}

process.on('message', (message) => {
  if (message === 'reset') {
    reset();
  } else {
    process.send?.(sample());
  }
});
// A driver that is gone leaves no API process behind (DEV-97).
process.on('disconnect', () => process.exit(1));
process.channel?.unref();
