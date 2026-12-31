// A port of this machine that reaches `target`, until it is cut.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import { onTestFinished } from 'vitest';

export async function relay(target: URL) {
  const open = new Set<Socket>();
  const server = createServer((inbound) => {
    const outbound = connect(Number(target.port), target.hostname);
    for (const socket of [inbound, outbound]) {
      open.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => open.delete(socket));
    }
    inbound.pipe(outbound).pipe(inbound);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const cut = () => {
    server.close();
    for (const socket of open) {
      socket.destroy();
    }
  };
  onTestFinished(cut);
  const url = new URL(target);
  url.port = String(address.port);
  return {
    url: url.href,
    cut,
    restore: async () => {
      await once(server.listen(address.port, '127.0.0.1'), 'listening');
    },
  };
}
