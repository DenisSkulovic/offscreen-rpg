import { once } from 'node:events';
import net from 'node:net';
import { trace } from '@opentelemetry/api';
import { onTestFinished, test } from 'vitest';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import { close, listen } from '../../src/testing/otlp-receiver.module.js';
import { passTheBound } from '../shutdown-bound.js';

test('OBS-14 OBS-29 shutdown resolves at its bound though the collector accepts the export and never answers', async () => {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => sockets.add(socket));
  const endpoint = await listen(server);
  onTestFinished(() => close(server, sockets));
  const telemetry = startTelemetry({
    serviceName: 's',
    enabled: true,
    endpoint,
    traces: true,
    deployment: 'development',
  });
  trace.getTracer('probe').startSpan('span').end();
  await passTheBound(() => telemetry.shutdown(), once(server, 'connection'));
});
