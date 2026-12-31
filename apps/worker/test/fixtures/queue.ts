// A virtual host of a case's own on the test broker, with the topology of a release in it. Needs
// RABBITMQ_TEST_URL and RABBITMQ_TEST_ADMIN_URL (scripts/test-services.sh).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'amqplib';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

export const WORK_QUEUE = 'billing.stripe-events';
export const DEAD_QUEUE = `${WORK_QUEUE}.dead`;

const PASSWORD = 'local-test-only';

/** The whole file goes to the broker as it is; the case gives the file's users their rights. */
const Topology = z.looseObject({
  permissions: z.array(
    z.object({
      user: z.string(),
      configure: z.string(),
      write: z.string(),
      read: z.string(),
    }),
  ),
});

const readTopology = () =>
  Topology.parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../../../infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );

/** One call to a broker's management interface. */
export async function manage(
  admin: URL,
  method: string,
  path: string,
  body?: unknown,
): Promise<void> {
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
}

/** Loads the release's topology and the rights of its users into `vhost`. */
async function load(admin: URL, vhost: string): Promise<void> {
  const topology = readTopology();
  await manage(admin, 'PUT', `vhosts/${vhost}`);
  await manage(admin, 'POST', `definitions/${vhost}`, topology);
  for (const { user, ...rights } of topology.permissions) {
    await manage(admin, 'PUT', `permissions/${vhost}/${user}`, rights);
  }
  await manage(admin, 'PUT', `permissions/${vhost}/${admin.username}`, {
    configure: '.*',
    write: '.*',
    read: '.*',
  });
}

/** The queues of one case, at the broker of `adminUrl` and `brokerUrl`, by default the set's. */
export async function openQueues(
  adminUrl = process.env.RABBITMQ_TEST_ADMIN_URL,
  brokerUrl = process.env.RABBITMQ_TEST_URL,
) {
  assert.ok(
    adminUrl && brokerUrl,
    'start the services: scripts/test-services.sh start',
  );
  const admin = new URL(adminUrl);
  const vhost = `worker-${randomBytes(6).toString('hex')}`;
  await load(admin, vhost);
  onTestFinished(() => manage(admin, 'DELETE', `vhosts/${vhost}`));
  /** The address of this virtual host as `user` of the topology signs in. */
  const urlOf = (user: string) => {
    const url = new URL(brokerUrl);
    url.username = user;
    url.password = PASSWORD;
    url.pathname = `/${vhost}`;
    return url.href;
  };
  async function onChannel<T>(
    user: string,
    work: (
      channel: Awaited<
        ReturnType<Awaited<ReturnType<typeof connect>>['createConfirmChannel']>
      >,
    ) => Promise<T>,
  ): Promise<T> {
    const connection = await connect(urlOf(user));
    try {
      return await work(await connection.createConfirmChannel());
    } finally {
      await connection.close();
    }
  }
  return {
    workerUrl: urlOf('billing-worker'),
    /** As the API publishes: persistent, confirmed and routed. */
    publish: (body: string, headers: Record<string, string> = {}) =>
      onChannel('api', async (channel) => {
        channel.publish(
          'billing.events',
          'stripe.event.received',
          Buffer.from(body),
          { persistent: true, mandatory: true, headers },
        );
        await channel.waitForConfirms();
      }),
    /** Takes and drops the next message of a queue; false when there is none. */
    take: (queue: string) =>
      onChannel(
        admin.username,
        async (channel) =>
          (await channel.get(queue, { noAck: true })) !== false,
      ),
  };
}
