import { once } from 'node:events';
import type { Socket } from 'node:net';
import { connect, createServer } from 'node:net';

/**
 * A loopback port for a program that a test starts, held for it (CFG-52). Temporal's SDK picks one
 * the same way: a connection that the listening side closes first stays in TIME_WAIT, so the system
 * hands the port to nobody who asks for any, while a server that names it can still listen there.
 * @public Tests that start a program use it.
 */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('freePort: the server has no TCP address');
  }
  const accepted = new Promise<Socket>((resolve) =>
    server.once('connection', resolve),
  );
  const client = connect(address.port, '127.0.0.1');
  const [socket] = await Promise.all([accepted, once(client, 'connect')]);
  socket.end();
  await once(client.resume(), 'close');
  server.close();
  await once(server, 'close');
  return address.port;
}
