// Where the API turns tracing and query metrics on. Own process (node --test runs each file separately):
// telemetry is process-global.
import assert from 'node:assert/strict';
import { Socket } from 'node:net';
import { test } from 'node:test';
import { trace } from '@opentelemetry/api';
import { startTelemetry } from '@offscreen/observability/startup';
import { apiTelemetryOptions } from '../dist/src/observation/telemetry-options.mapper.js';
import { readTelemetryConfig } from '../dist/src/config/telemetry.js';

const options = (deployment) =>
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
  assert.equal(options('development').postgres, true);
  for (const deployment of [undefined, 'development-poc', 'production']) {
    const chosen = options(deployment);
    assert.equal(chosen.enabled, true, String(deployment));
    assert.equal(chosen.traces, false, String(deployment));
    assert.equal(chosen.postgres, false, String(deployment));
  }
});

test('API-51 an enabled non-development API makes no trace identity', async (t) => {
  // The last export finds nobody listening.
  t.mock.method(Socket.prototype, 'connect', function refused() {
    return this.destroy(new Error('no network'));
  });
  const telemetry = startTelemetry(options('production'));
  const span = trace.getTracer('offscreen.http').startSpan('GET');
  // So its log records carry no trace_id that would point at nothing.
  assert.equal(trace.isSpanContextValid(span.spanContext()), false);
  span.end();
  await telemetry.shutdown();
});
