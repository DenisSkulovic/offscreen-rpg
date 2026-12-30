// Where the API turns tracing on. Own process (`vitest.config.ts`):
// telemetry is process-global.
import assert from 'node:assert/strict';
import { Socket } from 'node:net';
import { test, vi } from 'vitest';
import { trace } from '@opentelemetry/api';
import { readTelemetryConfig } from '@offscreen/observability/config';
import { startTelemetry } from '@offscreen/observability/startup';
import { isApiSpan } from './span-admission.rules.js';
import { apiTelemetryOptions } from './telemetry-options.mapper.js';

const options = (deployment: string | undefined) =>
  apiTelemetryOptions(
    readTelemetryConfig({
      OTEL_SDK_DISABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9',
      DEPLOYMENT_ENVIRONMENT: deployment,
    }),
  );

test('API-51 only the development deployment traces; export stays on elsewhere', () => {
  assert.equal(options('development').traces, true);
  assert.equal(options('development').sampleRatio, 1);
  for (const deployment of [undefined, 'development-poc', 'production']) {
    const chosen = options(deployment);
    assert.equal(chosen.enabled, true, String(deployment));
    assert.equal(chosen.traces, false, String(deployment));
  }
});

test('API-53 no deployment decides whether the durations of queries are recorded', () => {
  for (const deployment of [undefined, 'development', 'production']) {
    assert.equal('postgres' in options(deployment), false, String(deployment));
  }
});

test("API-62 the settings pass through and only the API's own spans are admitted", () => {
  const chosen = apiTelemetryOptions({
    enabled: false,
    endpoint: 'http://collector.example:4317',
    deployment: 'production',
  });
  assert.deepEqual(
    [chosen.enabled, chosen.endpoint, chosen.deployment],
    [false, 'http://collector.example:4317', 'production'],
  );
  assert.equal(chosen.admitSpan, isApiSpan);
});

test('API-51 an enabled non-development API makes no trace identity', async () => {
  // The last export finds nobody listening.
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(function refused(
    this: Socket,
  ) {
    return this.destroy(new Error('no network'));
  });
  const telemetry = startTelemetry(options('production'));
  const span = trace.getTracer('offscreen.http').startSpan('GET');
  // So its log records carry no trace_id that would point at nothing.
  assert.equal(trace.isSpanContextValid(span.spanContext()), false);
  span.end();
  await telemetry.shutdown();
});
