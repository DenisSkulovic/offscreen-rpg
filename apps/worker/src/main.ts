// Generic bounded Worker host: one role per process; the role's package owns the work.
import { readTelemetryConfig } from '@offscreen/observability/config';
import { startTelemetry } from '@offscreen/observability/startup';

/** Both refusals precede the logger, so they are printed locally. */
function startup() {
  let config: ReturnType<typeof readTelemetryConfig>;
  try {
    config = readTelemetryConfig(process.env);
  } catch (error) {
    // The reader names variables only.
    console.error((error as Error).message);
    process.exit(1);
  }
  try {
    const telemetry = startTelemetry({
      serviceName: 'game-worker',
      enabled: config.enabled,
      endpoint: config.endpoint,
      deployment: config.deployment,
      traces: false,
    });
    return { level: config.level, shutdownTelemetry: telemetry.shutdown };
  } catch {
    // The SDK's own errors are arbitrary text.
    console.error('Worker telemetry could not start');
    process.exit(1);
  }
}

const { level, shutdownTelemetry } = startup();
// Loaded only now, so the telemetry hooks see Pino, Temporal and the role.
const { run } = await import('./host.js');
await run(level, shutdownTelemetry);
