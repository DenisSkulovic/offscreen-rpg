import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/startup.js';

test('absent or disabled configuration starts nothing', async () => {
  for (const options of [
    { serviceName: 's' },
    { serviceName: 's', enabled: false, endpoint: 'http://127.0.0.1:4317' },
    { serviceName: 's', enabled: false, endpoint: 'not a url' },
    { serviceName: 's', endpoint: 'ftp://h:1', sampleRatio: 2 },
  ]) {
    const telemetry = startTelemetry(options);
    await telemetry.shutdown();
  }
});

test('enabled but invalid configuration fails without echoing values', () => {
  const secret = 'http://user:hunter2@bad host';
  assert.throws(
    () => startTelemetry({ serviceName: 's', enabled: true, endpoint: secret }),
    (error) => !String(error.message).includes('hunter2'),
  );
  assert.throws(
    () => startTelemetry({ serviceName: 's', enabled: true }),
    /without an endpoint/,
  );
  assert.throws(
    () =>
      startTelemetry({
        serviceName: 's',
        enabled: true,
        endpoint: 'ftp://h:1',
      }),
    /http or https/,
  );
  assert.throws(
    () =>
      startTelemetry({
        serviceName: 's',
        enabled: true,
        endpoint: 'http://127.0.0.1:4317',
        sampleRatio: 2,
      }),
    /sample ratio/,
  );
});

// The test timeout is the bound: a hanging exporter fails here instead of stalling shutdown.
const bounded = { timeout: 10_000 };

test(
  'an unreachable collector is best-effort loss: start and shutdown succeed once',
  bounded,
  async () => {
    const telemetry = startTelemetry({
      serviceName: 's',
      enabled: true,
      endpoint: 'http://127.0.0.1:9',
      traces: true,
      sampleRatio: 0.5,
      deployment: 'development',
    });
    const first = telemetry.shutdown();
    assert.equal(telemetry.shutdown(), first);
    await first;
  },
);
