import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http2';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/startup.js';

// Own process (node --test runs each file separately): telemetry is process-global.
test('a span that is not admitted never leaves the process', async () => {
  // An OTLP/gRPC receiver that accepts every call and keeps the trace requests. Protobuf
  // carries span names as plain text, which is all this test needs to read.
  const received = [];
  const server = createServer();
  server.on('stream', (stream, headers) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => {
      if (headers[':path'].includes('TraceService')) {
        received.push(Buffer.concat(chunks).toString('latin1'));
      }
      stream.respond(
        { ':status': 200, 'content-type': 'application/grpc' },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () =>
        stream.sendTrailers({ 'grpc-status': '0' }),
      );
      stream.end(Buffer.alloc(5));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const sdkRequire = createRequire(
    createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
  );
  const { trace } = sdkRequire('@opentelemetry/api');
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: `http://127.0.0.1:${server.address().port}`,
    traces: true,
    sampleRatio: 1,
    admitSpan: (span) => {
      if (span.name === 'unreadable') throw new Error('predicate failed');
      return span.name === 'admitted';
    },
  });
  for (const name of ['admitted', 'refused', 'unreadable']) {
    trace.getTracer('probe').startSpan(name).end();
  }
  await telemetry.shutdown();
  server.close();

  const sent = received.join('');
  assert.match(sent, /admitted/);
  assert.doesNotMatch(sent, /refused|unreadable/);
});
