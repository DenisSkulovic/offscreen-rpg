import { metrics } from '@opentelemetry/api';
import { MeasurementsClient } from './measurements.client.js';
import type { Measurement } from './measurements.client.js';

/** Makes a fresh meter provider the process's own; the answer reads the histogram points it would export (OBS-75). */
export function measurements(): () => Promise<Measurement[]> {
  const reader = new MeasurementsClient();
  metrics.disable();
  metrics.setGlobalMeterProvider(reader.provider);
  return () => reader.read();
}
