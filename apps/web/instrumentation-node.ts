import type { Logger } from '@offscreen/observability';

/**
 * WEB-49. Kubernetes counts the pre-stop delay against the grace period, so this deadline plus the
 * release chart's pre-stop delay (5 s) stays under its 30 s `terminationGracePeriodSeconds`.
 */
const SHUTDOWN_DEADLINE_MS = 20_000;

/**
 * The Node server's startup, imported by `instrumentation.ts` only in the Node runtime. It refuses
 * invalid configuration, makes an unhandled failure end the process, bounds shutdown, and enrolls
 * in telemetry: logs and Node runtime metrics, no tracer provider, export off unless enabled.
 */
export async function registerNodeServer() {
  const { createLogger } = await import('@offscreen/observability');
  const logger = createLogger({ serviceName: 'game-web' });
  // Crash-only in production; `next dev` keeps Next's overlay for an unhandled failure.
  if (process.env.NODE_ENV === 'production') {
    exitOnUnhandledFailure(logger);
  }
  limitShutdown(logger);

  const { readTelemetryConfig } =
    await import('@offscreen/observability/config');
  const { resolveApiInternalUrl } =
    await import('./src/config/api-internal-url');
  const invalid: string[] = [];
  if (
    !resolveApiInternalUrl(process.env.API_INTERNAL_URL, process.env.NODE_ENV)
  ) {
    invalid.push('API_INTERNAL_URL');
  }
  let telemetry: ReturnType<typeof readTelemetryConfig> | undefined;
  try {
    telemetry = readTelemetryConfig(process.env);
  } catch (error) {
    // The message lists the invalid setting names after a colon, never their values.
    const names = (error as Error).message.split(': ')[1];
    invalid.push(...(names ? names.split(', ') : ['telemetry settings']));
  }
  if (!telemetry || invalid.length > 0) {
    logger.fatal({ invalid }, 'web startup refused');
    process.exit(1);
  }

  const { startTelemetry } = await import('@offscreen/observability/startup');
  startTelemetry({
    serviceName: 'game-web',
    enabled: telemetry.enabled,
    endpoint: telemetry.endpoint,
    deployment: telemetry.deployment,
    traces: false,
    // Next standalone does not trace the hook package.
    esmHook: false,
  });
}

/**
 * Crash-only: one record with the error's class, then exit. Placed ahead of Next's own
 * listeners, which log the whole error and keep the process running.
 */
function exitOnUnhandledFailure(logger: Logger): void {
  const fail = (error: unknown) => {
    const errorClass =
      error instanceof Error ? error.constructor.name : typeof error;
    logger.fatal({ errorClass }, 'web process failed');
    process.exit(1);
  };
  process.prependListener('uncaughtException', fail);
  process.prependListener('unhandledRejection', fail);
}

/** Next drains on SIGTERM and SIGINT; this ends a drain that outlives the deadline. */
function limitShutdown(logger: Logger): void {
  const startDeadline = () => {
    setTimeout(() => {
      logger.error('web shutdown deadline passed');
      process.exit(1);
    }, SHUTDOWN_DEADLINE_MS).unref();
  };
  process.once('SIGTERM', startDeadline);
  process.once('SIGINT', startDeadline);
}
