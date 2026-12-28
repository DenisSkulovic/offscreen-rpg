// The wire between a call and PostgreSQL, which can fail as a real one does: refuse connections, or
// break around the commit of a settlement, before the server has it or before its answer is back.
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';

/** Where the commit of the next settlement is lost: on its way there, or on its way back. */
export type LostCommit = 'request' | 'answer';

export async function databaseProxy(upstreamUrl: string) {
  const upstream = new URL(upstreamUrl);
  const sockets = new Set<Socket>();
  let refusing = false;
  let losing: LostCommit | undefined;
  let lost = 0;

  const forward = (client: Socket, server: Socket): void => {
    let settling = false;
    let unanswered = false;
    const cut = (): void => {
      lost += 1;
      client.destroy();
      server.destroy();
    };
    client.on('data', (chunk) => {
      settling ||= chunk.includes('usage_settlement');
      if (losing === undefined || !settling || !chunk.includes('commit\0')) {
        server.write(chunk);
        return;
      }
      const where = losing;
      losing = undefined;
      if (where === 'request') {
        cut();
        return;
      }
      unanswered = true;
      server.write(chunk);
    });
    // An answer to the commit says that the server has done it.
    server.on('data', (chunk) => {
      if (unanswered) {
        cut();
        return;
      }
      client.write(chunk);
    });
  };

  const proxy = createServer((client) => {
    if (refusing) {
      client.destroy();
      return;
    }
    const server = connect(Number(upstream.port), upstream.hostname);
    for (const [from, to] of [
      [client, server],
      [server, client],
    ] as const) {
      sockets.add(from);
      from.on('error', () => undefined);
      from.on('close', () => {
        sockets.delete(from);
        to.destroy();
      });
    }
    forward(client, server);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('the proxy has no port');
  }
  const url = new URL(upstreamUrl);
  url.hostname = '127.0.0.1';
  url.port = String(address.port);

  const dropAll = (): void => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };

  return {
    url: url.toString(),
    /** How many commits were lost. */
    lost: (): number => lost,
    loseNextCommit: (where: LostCommit): void => {
      losing = where;
    },
    refuse: (): void => {
      refusing = true;
      dropAll();
    },
    mend: (): void => {
      refusing = false;
    },
    close: async (): Promise<void> => {
      dropAll();
      proxy.close();
      await once(proxy, 'close');
    },
  };
}
