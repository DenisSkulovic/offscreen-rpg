import { z } from 'zod';

const schema = z.object({
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  OTEL_SDK_DISABLED: z.enum(['true', 'false']).default('true'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().min(1).optional(),
  DEPLOYMENT_ENVIRONMENT: z.string().min(1).max(64).optional(),
});

/** Standard OpenTelemetry settings. Export stays off unless `OTEL_SDK_DISABLED=false`. */
export function readTelemetryConfig(env: Record<string, string | undefined>) {
  const parsed = schema.safeParse(env);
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
