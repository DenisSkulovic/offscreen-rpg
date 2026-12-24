import assert from 'node:assert/strict';
import { onTestFinished, test } from 'vitest';
import { readTelemetryConfig } from './telemetry-config.rules.js';

test('OBS-3 export is off unless OTEL_SDK_DISABLED is false, and the variables map to the configuration', () => {
  assert.deepEqual(readTelemetryConfig({}), {
    level: 'info',
    enabled: false,
    endpoint: undefined,
    deployment: undefined,
  });
  assert.equal(
    readTelemetryConfig({ OTEL_SDK_DISABLED: 'true' }).enabled,
    false,
  );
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

test('OBS-3 it reads only the environment it is given', () => {
  const before = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'trace';
  onTestFinished(() => {
    if (before === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = before;
    }
  });
  assert.equal(readTelemetryConfig({}).level, 'info');
});

test('OBS-4 a refusal carries the invalid variables as a field', () => {
  assert.throws(
    () =>
      readTelemetryConfig({
        LOG_LEVEL: 'secret-canary',
        OTEL_EXPORTER_OTLP_ENDPOINT: '',
      }),
    {
      name: 'InvalidTelemetryConfigError',
      variables: ['LOG_LEVEL', 'OTEL_EXPORTER_OTLP_ENDPOINT'],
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
    (error: Error) =>
      error.message.includes('LOG_LEVEL') &&
      error.message.includes('OTEL_SDK_DISABLED') &&
      error.message.includes('DEPLOYMENT_ENVIRONMENT') &&
      !error.message.includes('secret-canary') &&
      !JSON.stringify(error).includes('secret-canary'),
  );
});
