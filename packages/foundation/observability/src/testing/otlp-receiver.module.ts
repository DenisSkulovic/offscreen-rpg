import type { RequestListener } from 'node:http';
import type { Server, Socket } from 'node:net';
import { OtlpReceiverClient } from './otlp-receiver.client.js';
import type { GrpcReceiver, HttpReceiver } from './otlp-receiver.client.js';

const receivers = new OtlpReceiverClient();

/** The collector of the `./testing` export. */
export async function grpcReceiver(): Promise<GrpcReceiver> {
  return await receivers.grpc();
}

// The rest serves this package's own tests.
export async function httpReceiver(
  handler?: RequestListener,
): Promise<HttpReceiver> {
  return await receivers.http(handler);
}

export async function listen(server: Server): Promise<string> {
  return await receivers.listen(server);
}

export async function close(
  server: Server,
  sockets?: Iterable<Socket>,
): Promise<void> {
  await receivers.close(server, sockets);
}
