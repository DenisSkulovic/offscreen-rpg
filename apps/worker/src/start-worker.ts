// The process's start and end around its host: telemetry first, then the host, then the exit.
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

/** What runs around and as the host; tests pass stand-ins. */
const workerParts = {
  startTelemetry,
  // Loaded only once telemetry has started, so its hooks see Pino, Temporal and the role.
  loadHost: () => import('./host.js'),
};
type Environment = Record<string, string | undefined>;

/** Undefined after a refusal. Both refusals precede the logger, so they are printed locally. */
function openTelemetry(env: Environment, start: typeof startTelemetry) {
  let config: ReturnType<typeof readTelemetryConfig>;
  try {
    config = readTelemetryConfig(env);
  } catch (error) {
    // The reader names variables only.
    console.error(error instanceof Error ? error.message : String(error));
    return undefined;
  }
  try {
    const telemetry = start({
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
    return undefined;
  }
}

/** Runs the host between telemetry's start and its flush; a failure exits 1 only after both. */
export async function startWorker(
  env: Environment,
  exit: (code: number) => void,
  parts: typeof workerParts = workerParts,
): Promise<void> {
  const opened = openTelemetry(env, parts.startTelemetry);
  if (opened === undefined) {
    exit(1);
    return;
  }
  let succeeded = false;
  try {
    const { run } = await parts.loadHost();
    succeeded = await run(opened.level, env);
  } catch {
    // The workload records its own failures; this one has arbitrary text and maybe no logger.
    console.error('Worker host could not start');
  } finally {
    await opened.telemetry.shutdown();
  }
  // A failed start can leave connections open that would keep the process alive.
  if (!succeeded) {
    exit(1);
  }
}
