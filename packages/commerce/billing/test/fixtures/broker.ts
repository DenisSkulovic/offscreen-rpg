// A virtual host of a case's own on the test broker, with the topology of a release in it, and a
// port in front of the broker that a case can cut. Needs RABBITMQ_TEST_URL and
// RABBITMQ_TEST_ADMIN_URL (scripts/test-services.sh).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { connect as dial, createServer } from 'node:net';
import type { Socket } from 'node:net';
import { connect } from 'amqplib';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

export const WORK_QUEUE = 'billing.stripe-events';

const Topology = z.looseObject({
  permissions: z.array(
    z.looseObject({ user: z.string(), configure: z.string() }),
  ),
});

/** The queues of one case; `url` signs the producer's user in, as the API is given it. */
export async function openQueues() {
  const { RABBITMQ_TEST_ADMIN_URL: adminUrl, RABBITMQ_TEST_URL: brokerUrl } =
    process.env;
  assert.ok(
    adminUrl !== undefined && brokerUrl !== undefined,
    'start the services: scripts/test-services.sh start',
  );
  const admin = new URL(adminUrl);
  const vhost = `billing-${randomBytes(6).toString('hex')}`;
  const manage = async (method: string, path: string, body?: unknown) => {
    const login = Buffer.from(`${admin.username}:${admin.password}`);
    const answer = await fetch(`${admin.origin}/api/${path}`, {
      method,
      headers: {
        authorization: `Basic ${login.toString('base64')}`,
        'content-type': 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    assert.ok(answer.ok, `${path}: ${String(answer.status)}`);
  };
  const topology = Topology.parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../../../../infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  await manage('PUT', `vhosts/${vhost}`);
  onTestFinished(() => manage('DELETE', `vhosts/${vhost}`));
  await manage('POST', `definitions/${vhost}`, topology);
  for (const { user, ...rights } of topology.permissions) {
    await manage('PUT', `permissions/${vhost}/${user}`, rights);
  }
  await manage('PUT', `permissions/${vhost}/${admin.username}`, {
    configure: '.*',
    write: '.*',
    read: '.*',
  });
  const urlOf = (user: string) => {
    const url = new URL(brokerUrl);
    url.username = user;
    url.password = 'local-test-only';
    url.pathname = `/${vhost}`;
    return url.href;
  };
  return {
    url: urlOf('api'),
    /** Takes the next message of the work queue; `undefined` when there is none. */
    take: async () => {
      const connection = await connect(urlOf(admin.username));
      try {
        const channel = await connection.createChannel();
        const message = await channel.get(WORK_QUEUE, { noAck: true });
        return message === false
          ? undefined
          : {
              body: message.content.toString(),
              exchange: message.fields.exchange,
              routingKey: message.fields.routingKey,
              properties: message.properties,
            };
      } finally {
        await connection.close();
      }
    },
    /** Without its queue, the exchange routes nothing. */
    removeWorkQueue: () => manage('DELETE', `queues/${vhost}/${WORK_QUEUE}`),
  };
}

/** A port of this machine that reaches the broker of `url`, until it is cut, as a stopped broker. */
export async function relay(url: string) {
  const target = new URL(url);
  const open = new Set<Socket>();
  const server = createServer((inbound) => {
    const outbound = dial(Number(target.port), target.hostname);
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
  const relayed = new URL(target);
  relayed.port = String(address.port);
  return {
    url: relayed.href,
    cut,
    restore: async () => {
      await once(server.listen(address.port, '127.0.0.1'), 'listening');
    },
  };
}
