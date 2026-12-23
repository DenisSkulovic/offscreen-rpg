import assert from 'node:assert/strict';
import { test } from 'node:test';
import { telemetryEnvSchema } from './telemetry-config.schema.js';

const accepts = (env: Record<string, string>) =>
  telemetryEnvSchema.safeParse(env).success;

test('OBS-3 LOG_LEVEL is one of the Pino levels', () => {
  for (const level of ['fatal', 'error', 'warn', 'info', 'debug', 'trace']) {
    assert.equal(accepts({ LOG_LEVEL: level }), true, level);
  }
  for (const level of ['silent', 'INFO', '']) {
    assert.equal(accepts({ LOG_LEVEL: level }), false, level);
  }
});

test('OBS-3 OTEL_SDK_DISABLED is true or false', () => {
  for (const value of ['true', 'false']) {
    assert.equal(accepts({ OTEL_SDK_DISABLED: value }), true, value);
  }
  for (const value of ['1', 'FALSE', '']) {
    assert.equal(accepts({ OTEL_SDK_DISABLED: value }), false, value);
  }
});

test('OBS-3 the endpoint is not empty, and the deployment name has 1 to 64 characters', () => {
  assert.equal(accepts({ OTEL_EXPORTER_OTLP_ENDPOINT: '' }), false);
  for (const name of ['d', 'd'.repeat(64)]) {
    assert.equal(accepts({ DEPLOYMENT_ENVIRONMENT: name }), true);
  }
  for (const name of ['', 'd'.repeat(65)]) {
    assert.equal(accepts({ DEPLOYMENT_ENVIRONMENT: name }), false);
  }
});
