// A fake OTLP/gRPC collector for a started process. Protobuf carries names and string values as
// plain bytes, so a test reads what was exported by searching the request bodies.
import { once } from 'node:events';
import { createServer } from 'node:http2';
import { onTestFinished } from 'vitest';

/** Listens on a free loopback port; `bodies()` is the text of every request received. */
export async function otlpReceiver() {
  const received: Buffer[] = [];
  const server = createServer();
  server.on('stream', (stream) => {
    stream.on('data', (chunk: Buffer) => received.push(chunk));
    stream.on('end', () => {
      stream.respond(
        { ':status': 200, 'content-type': 'application/grpc' },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () => {
        stream.sendTrailers({ 'grpc-status': '0' });
      });
      stream.end(Buffer.alloc(5));
    });
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  onTestFinished(() => void server.close());
  const address = server.address();
  if (address === null || typeof address !== 'object') {
    throw new Error('not listening');
  }
  return {
    endpoint: `http://127.0.0.1:${String(address.port)}`,
    bodies: () => Buffer.concat(received).toString('latin1'),
  };
}
