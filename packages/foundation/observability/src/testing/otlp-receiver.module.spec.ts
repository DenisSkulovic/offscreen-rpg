// The contract cases of the test collectors, exported in part from `./testing`: a plain HTTP/2 or
// HTTP client stands where an exporter stands. A unit test opens no port, so listening is stubbed
// and each connection is a pair of in-memory streams; both protocols run over them as they are.
import { once } from 'node:events';
import http from 'node:http';
import { connect } from 'node:http2';
import type {
  ClientHttp2Session,
  IncomingHttpHeaders,
  IncomingHttpStatusHeader,
} from 'node:http2';
import { Server } from 'node:net';
import { duplexPair } from 'node:stream';
import { expect, onTestFinished, test, vi } from 'vitest';

import { grpcReceiver, httpReceiver } from './otlp-receiver.module.js';

const PATHS = {
  logs: '/opentelemetry.proto.collector.logs.v1.LogsService/Export',
  metrics: '/opentelemetry.proto.collector.metrics.v1.MetricsService/Export',
  traces: '/opentelemetry.proto.collector.trace.v1.TraceService/Export',
};

function isCallback(value: unknown): value is () => void {
  return typeof value === 'function';
}

/** A collector that believes it listens, and the two ends of one connection to it. */
async function setup<Receiver>(start: () => Promise<Receiver>) {
  const servers: Server[] = [];
  vi.spyOn(Server.prototype, 'listen').mockImplementation(function (
    this: Server,
    ...args: unknown[]
  ) {
    servers.push(this);
    const listening: unknown = args.at(-1);
    if (isCallback(listening)) {
      listening();
    }
    return this;
  });
  vi.spyOn(Server.prototype, 'address').mockReturnValue({
    address: '127.0.0.1',
    family: 'IPv4',
    port: 4317,
  });
  const receiver = await start();
  const [sender, accepted] = duplexPair();
  servers[0]?.emit('connection', accepted);
  onTestFinished(() => {
    sender.destroy();
    accepted.destroy();
  });
  return { receiver, sender, accepted };
}

/** One export call; answers with the status of the response and of gRPC. */
async function send(
  session: ClientHttp2Session,
  path: string,
  body: string,
): Promise<unknown[]> {
  const call = session.request({
    ':method': 'POST',
    ':path': path,
    'content-type': 'application/grpc',
  });
  const statuses: unknown[] = [];
  call.on(
    'response',
    (headers: IncomingHttpHeaders & IncomingHttpStatusHeader) =>
      statuses.push(headers[':status']),
  );
  call.on('trailers', (trailers: IncomingHttpHeaders) =>
    statuses.push(trailers['grpc-status']),
  );
  call.resume();
  call.end(body);
  await once(call, 'close');
  return statuses;
}

test('OBS-63 the gRPC collector accepts each export and gives its text back by signal', async () => {
  const { receiver, sender } = await setup(grpcReceiver);
  const session = connect(receiver.endpoint, {
    createConnection: () => sender,
  });

  const answers = [
    await send(session, PATHS.logs, 'a log'),
    await send(session, PATHS.metrics, 'a figure'),
    await send(session, PATHS.traces, 'a span'),
    await send(session, PATHS.logs, 'another log'),
  ];
  await receiver.close();

  expect(answers).toStrictEqual(Array.from({ length: 4 }, () => [200, '0']));
  expect([
    receiver.bodies('logs'),
    receiver.bodies('metrics'),
    receiver.bodies('traces'),
  ]).toStrictEqual(['a log\nanother log', 'a figure', 'a span']);
});

test('OBS-64 closing the gRPC collector ends a connection that is still open', async () => {
  const { receiver, sender } = await setup(grpcReceiver);
  const session = connect(receiver.endpoint, {
    createConnection: () => sender,
  });
  await send(session, PATHS.logs, 'a log');
  const ended = once(session, 'close');

  await receiver.close();

  await expect(ended).resolves.toBeDefined();
});

test('OBS-63 OBS-64 the HTTP collector accepts an export, keeps body and headers, and ends the connection', async () => {
  const { receiver, sender, accepted } = await setup(httpReceiver);
  const request = http.request(receiver.endpoint, {
    method: 'POST',
    headers: { authorization: 'Bearer probe', connection: 'keep-alive' },
    createConnection: () => sender,
  });
  const answered = new Promise<number | undefined>((resolve) => {
    request.on('response', (response) => {
      response.resume();
      response.on('end', () => {
        resolve(response.statusCode);
      });
    });
  });
  request.end('a span');

  const status = await answered;
  await receiver.close();

  expect(status).toBe(200);
  expect(receiver.bodies()).toBe('a span');
  expect(receiver.requests[0]?.headers.authorization).toBe('Bearer probe');
  expect(accepted.destroyed).toBe(true);
});
