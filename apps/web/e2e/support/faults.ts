// W6-11 T05. A spec-owned stack with a loopback proxy in front of Redis, so Redis can be stopped and
// started for this stack alone. One stack per PostgreSQL instance, so a second disposable instance is
// named by E2E_FAULT_DB_ADMIN_URL. Process faults only; no production hook. NOT RUN at authorship.
import { connect, createServer, type Server, type Socket } from 'node:net';
import { checkPreconditions } from './preconditions';
import { startStack, type Stack } from './stack';
import { REPO_ROOT } from './workspace';

export const FAULT_DATABASE = 'E2E_FAULT_DB_ADMIN_URL';

export interface FaultStack {
  readonly stack: Stack;
  stopRedis(): Promise<void>;
  startRedis(): Promise<void>;
  stop(): Promise<void>;
}

export async function startFaultStack(): Promise<FaultStack> {
  const adminUrl = process.env[FAULT_DATABASE];
  if (!adminUrl) {
    throw new Error(`NOT RUN: unset ${FAULT_DATABASE}`);
  }
  const pre = checkPreconditions(
    { ...process.env, DB_TEST_ADMIN_URL: adminUrl },
    REPO_ROOT,
  );
  const upstream = new URL(pre.redisUrl);
  const sockets = new Set<Socket>();
  let server: Server | undefined;
  let port = 0;

  const startRedis = async () => {
    server = createServer((client) => {
      const target = connect(
        Number(upstream.port || 6379),
        upstream.hostname.replace(/^\[|\]$/g, ''),
      );
      for (const socket of [client, target]) {
        sockets.add(socket);
        socket.on('error', () => socket.destroy());
        socket.on('close', () => {
          sockets.delete(socket);
          client.destroy();
          target.destroy();
        });
      }
      client.pipe(target).pipe(client);
    });
    await new Promise<void>((done) => server?.listen(port, '127.0.0.1', done));
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('E2E harness: the Redis proxy has no TCP address');
    }
    port = address.port;
  };
  const stopRedis = async () => {
    const closing = server;
    server = undefined;
    if (!closing) {
      return;
    }
    const closed = new Promise<void>((done) =>
      closing.close(() => {
        done();
      }),
    );
    for (const socket of sockets) {
      socket.destroy();
    }
    await closed;
  };

  await startRedis();
  const proxied = new URL(pre.redisUrl);
  proxied.hostname = '127.0.0.1';
  proxied.port = String(port);
  // The shared stack of this run has already built the workspace.
  const stack = await startStack(pre, {
    build: false,
    overrides: { REDIS_URL: proxied.href },
  });
  return {
    stack,
    stopRedis,
    startRedis,
    async stop() {
      await stack.stop();
      await stopRedis();
    },
  };
}
