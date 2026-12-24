import assert from 'node:assert/strict';
import net from 'node:net';
import { trace } from '@opentelemetry/api';
import { test } from 'vitest';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import { close, listen } from '../otlp-receivers.js';

// Accepts connections and never answers: every export hangs until its own timeout.
async function silentEndpoint() {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => sockets.add(socket));
  return {
    endpoint: await listen(server),
    close: () => close(server, sockets),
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
        trace
          .getTracer('probe')
          .startSpan(`span-${String(i)}`)
          .end();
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
