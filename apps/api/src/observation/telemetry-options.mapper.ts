// Loaded before telemetry starts, so it must not import Pino or a framework.
import type { TelemetryOptions } from '@offscreen/observability/startup';
import { isApiSpan } from './span-admission.rules.js';

export function apiTelemetryOptions(
  config: Pick<TelemetryOptions, 'enabled' | 'endpoint' | 'deployment'>,
): TelemetryOptions {
  return {
    serviceName: 'game-api',
    enabled: config.enabled,
    endpoint: config.endpoint,
    deployment: config.deployment,
    // Request traces are for local development only, where every request is sampled.
    // Elsewhere logs and metrics still follow `enabled`.
    traces: config.deployment === 'development',
    sampleRatio: 1,
    admitSpan: isApiSpan,
    postgres: config.deployment === 'development',
  };
}
