import { expect, test, vi } from 'vitest';

import { thrownBy } from '../../test/fixtures/thrown.js';
import { readTelemetryConfig } from './telemetry-config.rules.js';

test('OBS-3 with no variables, export is off and the level is info', () => {
  const config = readTelemetryConfig({});

  expect(config).toStrictEqual({
    level: 'info',
    enabled: false,
    endpoint: undefined,
    deployment: undefined,
  });
});

test('OBS-3 export stays off when OTEL_SDK_DISABLED is true', () => {
  const env = { OTEL_SDK_DISABLED: 'true' };

  const config = readTelemetryConfig(env);

  expect(config.enabled).toBe(false);
});

test('OBS-3 the variables map to the configuration, and export is on when OTEL_SDK_DISABLED is false', () => {
  const env = {
    LOG_LEVEL: 'warn',
    OTEL_SDK_DISABLED: 'false',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4317',
    DEPLOYMENT_ENVIRONMENT: 'development',
  };

  const config = readTelemetryConfig(env);

  expect(config).toStrictEqual({
    level: 'warn',
    enabled: true,
    endpoint: 'http://collector:4317',
    deployment: 'development',
  });
});

test('OBS-42 it reads only the environment it is given', () => {
  vi.stubEnv('LOG_LEVEL', 'trace');

  const config = readTelemetryConfig({});

  expect(config.level).toBe('info');
});

test('OBS-4 a refusal carries the invalid variables as a field', () => {
  const env = {
    LOG_LEVEL: 'secret-canary',
    OTEL_EXPORTER_OTLP_ENDPOINT: '',
  };

  expect(() => readTelemetryConfig(env)).toThrow(
    expect.objectContaining({
      name: 'InvalidTelemetryConfigError',
      variables: ['LOG_LEVEL', 'OTEL_EXPORTER_OTLP_ENDPOINT'],
    }),
  );
});

test('OBS-4 OBS-43 a refusal names the invalid variables and none of their values', () => {
  const env = {
    LOG_LEVEL: 'secret-canary',
    OTEL_SDK_DISABLED: 'secret-canary',
    DEPLOYMENT_ENVIRONMENT: 'secret-canary'.repeat(10),
  };

  const error = thrownBy(() => readTelemetryConfig(env));

  expect(error).toMatchObject({
    message:
      'Invalid telemetry configuration: LOG_LEVEL, OTEL_SDK_DISABLED, DEPLOYMENT_ENVIRONMENT',
  });
  expect(JSON.stringify(error)).not.toContain('secret-canary');
});
