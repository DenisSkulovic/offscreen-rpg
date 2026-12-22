// Generic bounded Worker host: one role per process; the role's package owns the work.
import { readTelemetryConfig } from '@offscreen/observability/config';
import { startTelemetry } from '@offscreen/observability/startup';
// Loads only the OpenTelemetry API; its instruments are made after telemetry has started.
import { WORKER_SCOPE } from './units.js';

/** The host's unit spans and the content-free ones the role's packages declare (WRK-63). */
const EXPORTED_SCOPES: ReadonlySet<string> = new Set([
  WORKER_SCOPE,
  'offscreen.story-play',
  'offscreen.model-execution',
]);

/** Both refusals precede the logger, so they are printed locally. */
function startup() {
  let config: ReturnType<typeof readTelemetryConfig>;
  try {
    config = readTelemetryConfig(process.env);
  } catch (error) {
    // The reader names variables only.
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  try {
    const telemetry = startTelemetry({
      serviceName: 'game-worker',
      enabled: config.enabled,
      endpoint: config.endpoint,
      deployment: config.deployment,
      // Only declared scopes leave the process: other libraries' spans may carry content.
      traces: true,
      admitSpan: (span) => EXPORTED_SCOPES.has(span.instrumentationScope.name),
      postgres: config.deployment === 'development',
    });
    return { level: config.level, telemetry };
  } catch {
    // The SDK's own errors are arbitrary text.
    console.error('Worker telemetry could not start');
    process.exit(1);
  }
}

const { level, telemetry } = startup();
let succeeded = false;
try {
  // Loaded only now, so the telemetry hooks see Pino, Temporal and the role.
  const { run } = await import('./host.js');
  succeeded = await run(level);
} catch {
  // The workload records its own failures; this one has arbitrary text and maybe no logger.
  console.error('Worker host could not start');
} finally {
  await telemetry.shutdown();
}
// A failed start can leave connections open that would keep the process alive.
if (!succeeded) {
  process.exit(1);
}
