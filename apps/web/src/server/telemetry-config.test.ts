import { describe, expect, it } from 'vitest';
import { readTelemetryConfig } from './telemetry-config';

describe('telemetry config', () => {
  it('is disabled by default', () => {
    expect(readTelemetryConfig({})).toEqual({
      enabled: false,
      endpoint: undefined,
      deployment: undefined,
    });
  });

  it('enables only with an explicit OTEL_SDK_DISABLED=false', () => {
    const config = readTelemetryConfig({
      OTEL_SDK_DISABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://obs-collector:4317',
      DEPLOYMENT_ENVIRONMENT: 'development',
    });
    expect(config).toEqual({
      enabled: true,
      endpoint: 'http://obs-collector:4317',
      deployment: 'development',
    });
  });

  it('refuses an invalid value without echoing it', () => {
    expect(() =>
      readTelemetryConfig({ OTEL_SDK_DISABLED: 'sk-secret' }),
    ).toThrow('Invalid telemetry configuration: OTEL_SDK_DISABLED');
  });
});
