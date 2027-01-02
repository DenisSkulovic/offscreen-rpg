// A network between a load command and a server of its own: it delays what the program sends to
// the database (DEV-77), or takes the server away for a while (DEV-98).
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';

export interface DelayProxy {
  readonly port: number;
  /** Drops the open connections and every new one, until `restore`. */
  cut(): void;
  restore(): void;
  close(): Promise<void>;
}

/**
 * A proxy on this machine to the port `target` that holds back, for `delayMs`, everything a client
 * sends; with no delay it passes it on at once. Timers of one length fire in the order they were set, so the order stays.
 */
export async function startDelayProxy(
  target: number,
  delayMs: number,
): Promise<DelayProxy> {
  const open = new Set<Socket>();
  let away = false;
  const drop = () => {
    for (const socket of open) {
      socket.destroy();
    }
  };
  const later =
    delayMs === 0
      ? (run: () => void) => {
          run();
        }
      : (run: () => void) => void setTimeout(run, delayMs);
  // Half open, so that what a client sends before it closes still gets through late, and its answer back.
  const server = createServer({ allowHalfOpen: true }, (client) => {
    if (away) {
      client.resetAndDestroy();
      return;
    }
    const upstream = connect(target, '127.0.0.1');
    for (const socket of [client, upstream]) {
      // Without it Nagle's algorithm would add a delay of its own to small messages.
      socket.setNoDelay(true);
      open.add(socket);
      socket.on('close', () => open.delete(socket));
    }
    client.on('data', (data) => {
      later(() => upstream.write(data));
    });
    client.on('end', () => {
      later(() => upstream.end());
    });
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
    cut: () => {
      away = true;
      drop();
    },
    restore: () => {
      away = false;
    },
    close: async () => {
      drop();
      server.close();
      await once(server, 'close');
    },
  };
}
