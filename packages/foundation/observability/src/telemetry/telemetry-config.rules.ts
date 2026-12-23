import { telemetryEnvSchema } from './telemetry-config.schema.js';

/** Standard OpenTelemetry settings. Export stays off unless `OTEL_SDK_DISABLED=false`. */
export function readTelemetryConfig(env: Record<string, string | undefined>) {
  const parsed = telemetryEnvSchema.safeParse(env);
  if (!parsed.success) {
    // Field names only; values may be sensitive.
    throw new Error(
      `Invalid telemetry configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return {
    level: parsed.data.LOG_LEVEL,
    enabled: parsed.data.OTEL_SDK_DISABLED === 'false',
    endpoint: parsed.data.OTEL_EXPORTER_OTLP_ENDPOINT,
    deployment: parsed.data.DEPLOYMENT_ENVIRONMENT,
  };
}
