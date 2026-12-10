/**
 * Next calls `register` once per server process. Logs and Node runtime metrics only:
 * no tracer provider, so Next emits no spans. Export is off unless explicitly enabled;
 * a collector outage is best-effort loss.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  const { startTelemetry } = await import('@offscreen/observability/startup');
  const { readTelemetryConfig } =
    await import('@offscreen/observability/config');
  const config = readTelemetryConfig(process.env);
  startTelemetry({
    serviceName: 'game-web',
    enabled: config.enabled,
    endpoint: config.endpoint,
    deployment: config.deployment,
    traces: false,
    // Next standalone does not trace the hook package, and Web logs no Pino records yet.
    esmHook: false,
  });
}
