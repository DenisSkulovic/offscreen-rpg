// Fake OTLP endpoints for the specification tests. Protobuf carries names, string values and
// UUIDs as plain bytes, so a test reads what was exported by searching the request bodies.
import { Buffer } from 'node:buffer';
import http from 'node:http';
import { createServer } from 'node:http2';

/** An OTLP/gRPC receiver. `bodies(signal)` is the text of every `logs`, `metrics` or `traces` request. */
export async function grpcReceiver() {
  const received = { logs: [], metrics: [], traces: [] };
  const server = createServer();
  server.on('stream', (stream, headers) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => {
      const path = headers[':path'];
      const signal = path.includes('LogsService')
        ? 'logs'
        : path.includes('MetricsService')
          ? 'metrics'
          : 'traces';
      received[signal].push(Buffer.concat(chunks).toString('latin1'));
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
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    bodies: (signal) => received[signal].join('\n'),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * An OTLP/HTTP trace receiver on loopback. `handler(request, response)` may answer differently;
 * by default every request is accepted. `requests` holds each body and its headers.
 */
export async function httpReceiver(handler) {
  const requests = [];
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      requests.push({
        headers: request.headers,
        body: Buffer.concat(chunks).toString('latin1'),
      });
      if (handler) {
        handler(request, response);
      } else {
        response.writeHead(200).end();
      }
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}/v1/traces`,
    requests,
    bodies: () => requests.map(({ body }) => body).join('\n'),
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(resolve);
      }),
  };
}

/** Resolves after `ms`; for letting a batch processor export. */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
