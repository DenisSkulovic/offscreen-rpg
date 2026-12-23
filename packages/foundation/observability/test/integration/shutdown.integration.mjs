import assert from 'node:assert/strict';
import net from 'node:net';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';

// The API instance the SDK registers its global providers in.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const api = sdkRequire('@opentelemetry/api');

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
