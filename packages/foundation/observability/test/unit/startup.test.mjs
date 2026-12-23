import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { BoundedShutdown } from '../../dist/shutdown/bounded-shutdown.state.js';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { createLogger } from '../../dist/index.js';
import { stubExporters } from '../stub-exporters.mjs';

// The API instance the SDK registers its global providers in.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const api = sdkRequire('@opentelemetry/api');
const ENDPOINT = 'http://collector.test:4317';

// Shutdown against an endpoint that never answers is in test/integration/shutdown.integration.mjs.
// Runs first in its own process: nothing global is registered before it.
test('OBS-6 telemetry that is not enabled starts nothing and sends nothing', async () => {
  const exported = stubExporters();
  for (const options of [
    { serviceName: 's', endpoint: ENDPOINT },
    {
      serviceName: 's',
      enabled: false,
      endpoint: ENDPOINT,
      traces: true,
    },
    { serviceName: 's', endpoint: 'ftp://h:1', sampleRatio: 2 },
  ]) {
    const telemetry = startTelemetry(options);
    api.trace.getTracer('probe').startSpan('probe').end();
    createLogger(
      { serviceName: 's' },
      {
        write: () => {
          void 0;
        },
      },
    ).info('probe');
    await telemetry.shutdown();
  }
  assert.equal(
    api.trace.getTracer('probe').startSpan('x').isRecording(),
    false,
  );
  assert.equal(exported.sends, 0);
});

test('OBS-7 enabled but invalid configuration throws naming the fault and no value', () => {
  const secret = 'http://user:hunter2@bad host';
  const cases = [
    [{ endpoint: secret }, /endpoint/],
    [{}, /endpoint/],
    [{ endpoint: 'ftp://hunter2:1' }, /http or https/],
    [{ endpoint: 'http://127.0.0.1:4317', sampleRatio: 2 }, /sample ratio/],
    [
      { endpoint: 'http://127.0.0.1:4317', sampleRatio: Number.NaN },
      /sample ratio/,
    ],
  ];
  for (const [options, fault] of cases) {
    assert.throws(
      () => startTelemetry({ serviceName: 's', enabled: true, ...options }),
      (error) =>
        fault.test(error.message) && !error.message.includes('hunter2'),
    );
  }
  assert.equal(
    api.trace.getTracer('probe').startSpan('x').isRecording(),
    false,
  );
});

test('OBS-13 telemetry that cannot start returns with export off, one fixed stderr line and no throw', () => {
  const written = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    written.push(String(chunk));
    return true;
  };
  let telemetry;
  try {
    telemetry = startTelemetry({
      serviceName: 's',
      enabled: true,
      endpoint: 'http://127.0.0.1:4317',
      traces: true,
      spanAttributes: 42,
    });
  } finally {
    process.stderr.write = write;
  }
  assert.deepEqual(written, ['telemetry failed to start; export is off\n']);
  return telemetry.shutdown();
});

test('OBS-14 a stop that never finishes resolves false at the bound; one that fails resolves false; one that finishes resolves true', async (t) => {
  assert.equal(await new BoundedShutdown(async () => void 0).finished(), true);
  assert.equal(
    await new BoundedShutdown(async () => {
      throw new Error('stop failed');
    }).finished(),
    false,
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settled = [];
  const stopping = new BoundedShutdown(
    () => new Promise(() => void 0),
  ).finished();
  stopping.then((value) => settled.push(value));
  t.mock.timers.tick(4_999);
  await Promise.resolve();
  assert.deepEqual(settled, []);
  t.mock.timers.tick(1);
  assert.equal(await stopping, false);
});
