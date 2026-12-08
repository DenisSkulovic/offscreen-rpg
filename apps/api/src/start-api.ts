import { startTelemetry } from '@offscreen/observability/startup';
import { readTelemetryConfig } from './config/telemetry.js';
import type { OpenLocalAdmin } from './bootstrap/local-admin.js';
import type { LocalInspectionRegistration } from './app.module.js';

/** What only the local development entries add; the release entry passes nothing. */
export type LocalStartup = Readonly<{
  openLocalAdmin?: OpenLocalAdmin;
  /** A loader, so the inspection routes import Nest only after telemetry has started. */
  loadLocalInspection?: () => Promise<LocalInspectionRegistration>;
}>;

/** The one startup of every entry file (`main.ts`, `dev-main.ts`, `admin-dev-main.ts`). */
export async function startApi({
  openLocalAdmin,
  loadLocalInspection,
}: LocalStartup = {}): Promise<void> {
  // Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
  const config = readTelemetryConfig(process.env);
  const telemetry = startTelemetry({
    serviceName: 'game-api',
    enabled: config.enabled,
    endpoint: config.endpoint,
    deployment: config.deployment,
    traces: false,
  });

  const { run } = await import('./server.js');
  await run(
    config.level,
    telemetry.shutdown,
    openLocalAdmin,
    await loadLocalInspection?.(),
  );
}
