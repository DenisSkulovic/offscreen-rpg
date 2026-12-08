import { startTelemetry } from '@offscreen/observability/startup';
import { isRequestSpan } from './bootstrap/request-span-admission.js';
import { readTelemetryConfig } from './config/telemetry.js';
import type { OpenLocalAdmin } from './bootstrap/local-admin.js';

/** The one startup of both entry files (`main.ts` and `admin-dev-main.ts`). */
export async function startApi(openLocalAdmin?: OpenLocalAdmin): Promise<void> {
  // Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
  const config = readTelemetryConfig(process.env);
  const telemetry = startTelemetry({
    serviceName: 'game-api',
    enabled: config.enabled,
    endpoint: config.endpoint,
    deployment: config.deployment,
    // Every request of this checkout-local development API; export off means no spans.
    traces: true,
    sampleRatio: 1,
    admitSpan: isRequestSpan,
  });

  const { run } = await import('./server.js');
  await run(config.level, telemetry.shutdown, openLocalAdmin);
}
