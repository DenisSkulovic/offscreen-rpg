// A wire to Redis that can do what a frozen server does: connections stay open, new ones are
// accepted, and nothing is answered. Redis itself is shared with other cases, so it is not paused.
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';

export async function silenceableProxy(target: URL) {
  const sockets = new Set<Socket>();
  const held: (() => void)[] = [];
  let silent = false;
  let refusing = false;

  const forward = (from: Socket, to: Socket): void => {
    sockets.add(from);
    from.on('error', () => undefined);
    from.on('data', (chunk) => {
      const send = () => void to.write(chunk);
      if (silent) {
        held.push(send);
      } else {
        send();
      }
    });
    from.on('close', () => {
      sockets.delete(from);
      to.destroy();
    });
  };

  const server = createServer((client) => {
    if (refusing) {
      client.destroy();
      return;
    }
    const redis = connect(Number(target.port), target.hostname);
    forward(client, redis);
    forward(redis, client);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('the proxy has no port');
  }

  const dropAll = (): void => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };

  return {
    port: address.port,
    silence: (): void => {
      silent = true;
    },
    answer: (): void => {
      silent = false;
      for (const send of held.splice(0)) {
        send();
      }
    },
    cut: (): void => {
      refusing = true;
      dropAll();
    },
    mend: (): void => {
      refusing = false;
    },
    close: async (): Promise<void> => {
      dropAll();
      server.close();
      await once(server, 'close');
    },
  };
}
