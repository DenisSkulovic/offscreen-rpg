import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTelemetryConfig } from '../../dist/config.js';

test('export is off unless explicitly enabled', () => {
  assert.deepEqual(readTelemetryConfig({}), {
    level: 'info',
    enabled: false,
    endpoint: undefined,
    deployment: undefined,
  });
  assert.deepEqual(
    readTelemetryConfig({
      LOG_LEVEL: 'warn',
      OTEL_SDK_DISABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4317',
      DEPLOYMENT_ENVIRONMENT: 'development',
    }),
    {
      level: 'warn',
      enabled: true,
      endpoint: 'http://collector:4317',
      deployment: 'development',
    },
  );
});

test('a refusal names the variables and never their values', () => {
  assert.throws(
    () =>
      readTelemetryConfig({
        LOG_LEVEL: 'secret-canary',
        OTEL_SDK_DISABLED: 'secret-canary',
        DEPLOYMENT_ENVIRONMENT: 'secret-canary'.repeat(10),
      }),
    {
      message:
        'Invalid telemetry configuration: LOG_LEVEL, OTEL_SDK_DISABLED, DEPLOYMENT_ENVIRONMENT',
    },
  );
});
