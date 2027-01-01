// A virtual host of a case's own on the test broker, with the exchange and queue of a release, and
// a port in front of the broker that a case can hold. Needs RABBITMQ_TEST_URL and
// RABBITMQ_TEST_ADMIN_URL (scripts/test-services.sh).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { connect as dial, createServer, type Socket } from 'node:net';
import { connect } from 'amqplib';
import { onTestFinished } from 'vitest';

const TOPOLOGY = new URL(
  '../../../../infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json',
  import.meta.url,
);

export async function openQueues() {
  const { RABBITMQ_TEST_ADMIN_URL: adminUrl, RABBITMQ_TEST_URL: brokerUrl } =
    process.env;
  assert.ok(
    adminUrl && brokerUrl,
    'start the services: scripts/test-services.sh start',
  );
  const admin = new URL(adminUrl);
  const vhost = `api-${randomBytes(6).toString('hex')}`;
  const manage = async (method: string, path: string, body?: string) => {
    const login = Buffer.from(`${admin.username}:${admin.password}`);
    const answer = await fetch(`${admin.origin}/api/${path}`, {
      method,
      headers: {
        authorization: `Basic ${login.toString('base64')}`,
        'content-type': 'application/json',
      },
      ...(body !== undefined && { body }),
    });
    assert.ok(answer.ok, `${path}: ${String(answer.status)}`);
  };
  await manage('PUT', `vhosts/${vhost}`);
  onTestFinished(() => manage('DELETE', `vhosts/${vhost}`));
  await manage('POST', `definitions/${vhost}`, readFileSync(TOPOLOGY, 'utf8'));
  await manage(
    'PUT',
    `permissions/${vhost}/${admin.username}`,
    JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
  );
  const url = new URL(brokerUrl);
  url.pathname = `/${vhost}`;
  return {
    url: url.href,
    /** Takes the next body of the work queue; `undefined` when there is none. */
    take: async () => {
      const connection = await connect(url.href);
      try {
        const channel = await connection.createChannel();
        const message = await channel.get('billing.stripe-events', {
          noAck: true,
        });
        return message === false ? undefined : message.content.toString();
      } finally {
        await connection.close();
      }
    },
  };
}

/** A port of this machine that reaches the broker of `url`, whose answers a case can hold back. */
export async function relay(url: string) {
  const target = new URL(url);
  const open = new Set<Socket>();
  const answering: Socket[] = [];
  const server = createServer((inbound) => {
    const outbound = dial(Number(target.port), target.hostname);
    for (const socket of [inbound, outbound]) {
      open.add(socket);
      socket.on('error', () => socket.destroy());
    }
    inbound.pipe(outbound).pipe(inbound);
    answering.push(outbound);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  onTestFinished(() => {
    server.close();
    for (const socket of open) {
      socket.destroy();
    }
  });
  const relayed = new URL(target);
  relayed.port = String(address.port);
  return {
    url: relayed.href,
    hold: () => {
      for (const socket of answering) {
        socket.pause();
      }
    },
    release: () => {
      for (const socket of answering) {
        socket.resume();
      }
    },
  };
}
