// A network between `pnpm dev:load:money` and its database (DEV-77).
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';

export interface DelayProxy {
  readonly port: number;
  close(): Promise<void>;
}

/**
 * A proxy on this machine to the port `target` that holds back, for `delayMs`, everything a client
 * sends. Timers of one length fire in the order they were set, so the order stays.
 */
export async function startDelayProxy(
  target: number,
  delayMs: number,
): Promise<DelayProxy> {
  const open = new Set<Socket>();
  // Half open, so that what a client sends before it closes still gets through late, and its answer back.
  const server = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = connect(target, '127.0.0.1');
    const later = (run: () => void) => setTimeout(run, delayMs);
    for (const socket of [client, upstream]) {
      // Without it Nagle's algorithm would add a delay of its own to small messages.
      socket.setNoDelay(true);
      open.add(socket);
      socket.on('close', () => open.delete(socket));
    }
    client.on('data', (data) => later(() => upstream.write(data)));
    client.on('end', () => later(() => upstream.end()));
    upstream.pipe(client);
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('dev: the proxy has no port');
  }
  return {
    port: address.port,
    close: async () => {
      for (const socket of open) {
        socket.destroy();
      }
      server.close();
      await once(server, 'close');
    },
  };
}
