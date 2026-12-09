import {
  startTelemetry,
  type TelemetryOptions,
} from '@offscreen/observability/startup';
import { isApiSpan } from './bootstrap/request-span-admission.js';
import { readTelemetryConfig } from './config/telemetry.js';
import type { OpenLocalAdmin } from './bootstrap/local-admin.js';

export function apiTelemetryOptions(
  config: ReturnType<typeof readTelemetryConfig>,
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

/** The one startup of both entry files (`main.ts` and `admin-dev-main.ts`). */
export async function startApi(openLocalAdmin?: OpenLocalAdmin): Promise<void> {
  // Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
  const config = readTelemetryConfig(process.env);
  const telemetry = startTelemetry(apiTelemetryOptions(config));

  const { run } = await import('./server.js');
  await run(config.level, telemetry.shutdown, openLocalAdmin);
}
