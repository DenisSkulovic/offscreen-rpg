import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTelemetryConfig } from '../../dist/telemetry/telemetry-config.rules.js';

test('OBS-3 export is off unless OTEL_SDK_DISABLED is false, and the variables map to the configuration', () => {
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

test('OBS-4 a refusal names the invalid variables and none of their values', () => {
  assert.throws(
    () =>
      readTelemetryConfig({
        LOG_LEVEL: 'secret-canary',
        OTEL_SDK_DISABLED: 'secret-canary',
        DEPLOYMENT_ENVIRONMENT: 'secret-canary'.repeat(10),
      }),
    (error) =>
      /LOG_LEVEL/.test(error.message) &&
      /OTEL_SDK_DISABLED/.test(error.message) &&
      /DEPLOYMENT_ENVIRONMENT/.test(error.message) &&
      !error.message.includes('secret-canary'),
  );
});
