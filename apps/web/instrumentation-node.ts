import type { Logger } from '@offscreen/observability';

/**
 * WEB-49. Kubernetes counts the pre-stop delay against the grace period, so this deadline plus the
 * release chart's pre-stop delay (5 s) stays under its 30 s `terminationGracePeriodSeconds`.
 */
const SHUTDOWN_DEADLINE_MS = 20_000;

/**
 * The only span attributes Web exports (WEB-47): methods, statuses, route templates, outcomes
 * and error types. Next's own spans and `fetch` spans also carry URLs, peers and exceptions.
 */
const SPAN_ATTRIBUTES = [
  'http.request.method',
  'http.response.status_code',
  'http.route',
  'offscreen.http.outcome',
  'error.type',
  'http.method',
  'http.status_code',
  'next.span_type',
  'next.route',
  'next.rsc',
];

/**
 * The Node server's startup, imported by `instrumentation.ts` only in the Node runtime. It refuses
 * invalid configuration, enrolls in telemetry (export off unless enabled), observes requests,
 * makes an unhandled failure end the process, and bounds shutdown.
 */
export async function registerNodeServer() {
  // First, so that little can arrive unchecked before Web reports ready (WEB-90). Development
  // forwards `/api` through this server, with bodies the API limits itself.
  if (process.env.NODE_ENV === 'production') {
    const { limitRequestBodies } =
      await import('./src/server/request-body-limit');
    limitRequestBodies();
  }
  const { InvalidTelemetryConfigError, readTelemetryConfig } =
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
    invalid.push(
      ...(error instanceof InvalidTelemetryConfigError
        ? error.variables
        : ['telemetry settings']),
    );
  }
  if (!telemetry || invalid.length > 0) {
    const { createLogger } = await import('@offscreen/observability');
    createLogger({ serviceName: 'game-web' }).fatal(
      { invalid },
      'web startup refused',
    );
    process.exit(1);
  }

  // Next's own fetch spans name the URL; the `fetch` instrumentation's span replaces them.
  process.env.NEXT_OTEL_FETCH_DISABLED = '1';
  const { startTelemetry } = await import('@offscreen/observability/startup');
  startTelemetry({
    serviceName: 'game-web',
    enabled: telemetry.enabled,
    endpoint: telemetry.endpoint,
    deployment: telemetry.deployment,
    traces: true,
    fetch: true,
    spanAttributes: SPAN_ATTRIBUTES,
    // Next starts the proxy's span from the browser's trace context, whatever is active; it is
    // the only span outside the request's own trace (WEB-41).
    admitSpan: (span) =>
      span.attributes['next.span_type'] !== 'Middleware.execute',
    // Next standalone does not trace the hook package.
    esmHook: false,
  });

  // Loaded after the start, so its records are exported.
  const { createLogger } = await import('@offscreen/observability');
  const logger = createLogger({
    serviceName: 'game-web',
    level: telemetry.level,
  });
  const { observeRequests } = await import('./src/server/request-telemetry');
  observeRequests(logger);
  // Crash-only in production; `next dev` keeps Next's overlay for an unhandled failure.
  if (process.env.NODE_ENV === 'production') {
    exitOnUnhandledFailure(logger);
  }
  limitShutdown(logger);
}

/**
 * Crash-only: one record with the error's class, then exit. Placed ahead of Next's own
 * listeners, which log the whole error and keep the process running.
 */
function exitOnUnhandledFailure(logger: Logger): void {
  const fail = (error: unknown) => {
    const errorClass = error instanceof Error ? error.name : typeof error;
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
