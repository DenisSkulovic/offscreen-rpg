import { readTelemetryConfig } from '@offscreen/observability/config';
import { startTelemetry } from '@offscreen/observability/startup';
import { apiTelemetryOptions } from './observation/telemetry-options.mapper.js';
import type { OpenLocalAdmin } from './host/api-host.service.js';
import type { LocalInspectionRegistration } from './app.module.js';

/** What only the local development entries add; the release entry passes nothing. */
export type LocalStartup = Readonly<{
  openLocalAdmin?: OpenLocalAdmin;
  /** A loader, so the inspection routes import Nest only after telemetry has started. */
  loadLocalInspection?: () => Promise<LocalInspectionRegistration>;
}>;

/** The one startup of every entry file (`main.ts`, `dev-main.ts`, `admin-dev-main.ts`). */
export async function startApi(
  env: Record<string, string | undefined>,
  { openLocalAdmin, loadLocalInspection }: LocalStartup = {},
): Promise<void> {
  // Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
  const config = readTelemetryConfig(env);
  const telemetry = startTelemetry(apiTelemetryOptions(config));

  const { createLogger } = await import('@offscreen/observability');
  const { ApiHostService } = await import('./host/api-host.service.js');
  const { HostTlsClient } = await import('./config/host-tls.client.js');
  const { ProcessEndClient } = await import('./host/process-end.client.js');
  const { ProcessRedisClient } = await import('./host/redis.client.js');
  const { StoryRuntimeService } =
    await import('./host/story-runtime/story-runtime.service.js');
  const localInspection = await loadLocalInspection?.();
  const logger = createLogger({
    serviceName: 'game-api',
    level: config.level,
  });
  const host = new ApiHostService(
    logger,
    new StoryRuntimeService(logger),
    new ProcessEndClient(),
    new ProcessRedisClient(),
    new HostTlsClient(),
    telemetry.shutdown,
  );
  await host.start(env, { openLocalAdmin, localInspection });
}
