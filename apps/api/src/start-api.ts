import {
  startTelemetry,
  type TelemetryOptions,
} from '@offscreen/observability/startup';
import { isApiSpan } from './bootstrap/request-span-admission.js';
import { readTelemetryConfig } from './config/telemetry.js';
import type { OpenLocalAdmin } from './bootstrap/local-admin.js';
import type { LocalInspectionRegistration } from './app.module.js';

/** What only the local development entries add; the release entry passes nothing. */
export type LocalStartup = Readonly<{
  openLocalAdmin?: OpenLocalAdmin;
  /** A loader, so the inspection routes import Nest only after telemetry has started. */
  loadLocalInspection?: () => Promise<LocalInspectionRegistration>;
}>;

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

/** The one startup of every entry file (`main.ts`, `dev-main.ts`, `admin-dev-main.ts`). */
export async function startApi(
  env: Record<string, string | undefined>,
  { openLocalAdmin, loadLocalInspection }: LocalStartup = {},
): Promise<void> {
  // Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
  const config = readTelemetryConfig(env);
  const telemetry = startTelemetry(apiTelemetryOptions(config));

  const { run } = await import('./server.js');
  await run({ env, level: config.level }, telemetry.shutdown, {
    openLocalAdmin,
    localInspection: await loadLocalInspection?.(),
  });
}
