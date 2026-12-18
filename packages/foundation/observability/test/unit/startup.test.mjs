import assert from 'node:assert/strict';
import net from 'node:net';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { boundedShutdown } from '../../dist/shutdown.js';
import { startTelemetry } from '../../dist/startup.js';
import { createLogger } from '../../dist/index.js';
import { grpcReceiver, sleep } from '../otlp-receivers.mjs';

// The API instance the SDK registers its global providers in.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const api = sdkRequire('@opentelemetry/api');

// Runs first in its own process: nothing global is registered before it.
test('OBS-6 telemetry that is not enabled starts nothing and sends nothing', async () => {
  const receiver = await grpcReceiver();
  for (const options of [
    { serviceName: 's', endpoint: receiver.endpoint },
    {
      serviceName: 's',
      enabled: false,
      endpoint: receiver.endpoint,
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
  await sleep(200);
  await receiver.close();
  assert.equal(
    api.trace.getTracer('probe').startSpan('x').isRecording(),
    false,
  );
  assert.equal(
    receiver.bodies('logs') +
      receiver.bodies('metrics') +
      receiver.bodies('traces'),
    '',
  );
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

// Accepts connections and never answers: every export hangs until its own timeout.
async function silentEndpoint() {
  const sockets = new Set();
  const server = net.createServer((socket) => sockets.add(socket));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(resolve);
      }),
  };
}

test(
  'OBS-14 OBS-29 shutdown with a silent or absent endpoint resolves once, within the bound, and never rejects',
  { timeout: 20_000 },
  async () => {
    const silent = await silentEndpoint();
    for (const endpoint of [silent.endpoint, 'http://127.0.0.1:9']) {
      const telemetry = startTelemetry({
        serviceName: 's',
        enabled: true,
        endpoint,
        traces: true,
        deployment: 'development',
      });
      for (let i = 0; i < 50; i++) {
        api.trace.getTracer('probe').startSpan(`span-${i}`).end();
      }
      const started = performance.now();
      const first = telemetry.shutdown();
      assert.equal(telemetry.shutdown(), first);
      await first;
      assert.ok(
        performance.now() - started < 5_500,
        'shutdown exceeded its bound',
      );
    }
    await silent.close();
  },
);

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

test(
  'OBS-14 a stop that never finishes resolves false within the bound; one that fails resolves false; one that finishes resolves true',
  { timeout: 10_000 },
  async () => {
    assert.equal(await boundedShutdown(async () => void 0), true);
    assert.equal(
      await boundedShutdown(async () => {
        throw new Error('stop failed');
      }),
      false,
    );
    const started = performance.now();
    assert.equal(await boundedShutdown(() => new Promise(() => void 0)), false);
    assert.ok(performance.now() - started < 5_500);
  },
);
