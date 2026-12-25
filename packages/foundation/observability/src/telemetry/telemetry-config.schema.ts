import { z } from 'zod';

export type TelemetryEnv = z.infer<typeof telemetryEnvSchema>;

export const telemetryEnvSchema = z.object({
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  OTEL_SDK_DISABLED: z.enum(['true', 'false']).default('true'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().min(1).optional(),
  DEPLOYMENT_ENVIRONMENT: z.string().min(1).max(64).optional(),
});
