// The topology file on a real broker (MQ-6 to MQ-8), in a virtual host of its own. Needs
// RABBITMQ_TEST_ADMIN_URL (scripts/test-services.sh).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, test, vi } from 'vitest';
import { z } from 'zod';
import { Management } from './management.fixture.ts';

const QUEUE = 'billing.stripe-events';

const DEAD = `${QUEUE}.dead`;

const PASSWORD = 'local-test-only';

/** The whole file goes to the broker as it is; the test itself reads its rights. */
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

const Queues = z.array(
  z.object({
    name: z.string(),
    type: z.string(),
    effective_policy_definition: z.record(z.string(), z.unknown()),
  }),
);

const vhost = `mq-${randomBytes(6).toString('hex')}`;

let admin: Management;
let api: Management;
let worker: Management;

beforeAll(async () => {
  const address = process.env.RABBITMQ_TEST_ADMIN_URL;
  assert.ok(address, 'start the services: scripts/test-services.sh start');
  const url = new URL(address);
  admin = new Management(url.origin, url.username, url.password, vhost);
  api = admin.as('api', PASSWORD);
  worker = admin.as('billing-worker', PASSWORD);
  const topology = Topology.parse(
    JSON.parse(
      readFileSync(
        new URL('../chart/definitions/topology.json', import.meta.url),
        'utf8',
      ),
    ),
  );
  const done = async (method: string, path: string, body?: unknown) => {
    const answer = await admin.call(method, path, body);
    assert.ok(answer.status < 300, `${path}: ${answer.body}`);
  };
  await done('PUT', `vhosts/${vhost}`);
  // Into one virtual host, the broker takes its exchanges, queues, bindings and policies.
  await done('POST', `definitions/${vhost}`, topology);
  for (const { user, ...rights } of topology.permissions) {
    await done('PUT', `permissions/${vhost}/${user}`, rights);
  }
  await done('PUT', `permissions/${vhost}/${url.username}`, {
    configure: '.*',
    write: '.*',
    read: '.*',
  });
});

afterAll(async () => {
  await admin.call('DELETE', `vhosts/${vhost}`);
});

beforeEach(async () => {
  for (const queue of [QUEUE, DEAD]) {
    await admin.call('DELETE', `queues/${vhost}/${queue}/contents`);
  }
});

const refused = /ACCESS_REFUSED|Access refused/;

test('MQ-6 MQ-8 a message of api reaches billing-worker, and one that no queue takes is reported', async () => {
  assert.match((await api.publish()).body, /"routed":true/);
  assert.match(
    (await api.publish('billing.events', 'another.key')).body,
    /"routed":false/,
  );
  const [taken] = await worker.take(QUEUE, 'ack_requeue_false');
  assert.equal(taken?.payload, '{"eventId":"evt_1"}');
  assert.deepEqual(await worker.take(QUEUE, 'ack_requeue_false'), []);
});

test('MQ-8 api publishes to billing.events only and reads nothing', async () => {
  for (const exchange of ['billing.dead', 'amq.default', 'amq.direct']) {
    assert.match((await api.publish(exchange, QUEUE)).body, refused, exchange);
  }
  for (const queue of [QUEUE, DEAD]) {
    assert.match(
      (await api.get(queue, 'ack_requeue_false')).body,
      refused,
      queue,
    );
  }
});

test('MQ-8 billing-worker reads the work queue only and publishes nothing', async () => {
  for (const exchange of ['billing.events', 'billing.dead', 'amq.default']) {
    assert.match((await worker.publish(exchange)).body, refused, exchange);
  }
  assert.match((await worker.get(DEAD, 'ack_requeue_false')).body, refused);
});

test.each(['api', 'billing-worker'])(
  'MQ-8 %s declares and deletes nothing',
  async (user) => {
    const own = admin.as(user, PASSWORD);
    for (const [method, path, body] of [
      ['PUT', `queues/${vhost}/more`, { durable: true }],
      ['PUT', `exchanges/${vhost}/more`, { type: 'direct' }],
      ['DELETE', `queues/${vhost}/${QUEUE}`],
      ['DELETE', `exchanges/${vhost}/billing.events`],
    ] as const) {
      const answer = await own.call(method, path, body);
      assert.equal(answer.status, 401, `${method} ${path}: ${answer.body}`);
    }
  },
);

test('MQ-7 a message that comes back more than five times is one dead letter', async () => {
  await api.publish();
  let deliveries = 0;
  while (
    deliveries < 20 &&
    (await worker.take(QUEUE, 'reject_requeue_true')).length > 0
  ) {
    deliveries += 1;
  }
  assert.equal(deliveries, 6);
  assert.equal((await admin.arrival(DEAD)).length, 1);
  assert.deepEqual(await admin.take(DEAD, 'ack_requeue_false'), []);
});

test('MQ-7 a message refused without requeue is a dead letter at once', async () => {
  await api.publish();
  assert.equal((await worker.take(QUEUE, 'reject_requeue_false')).length, 1);
  assert.equal((await admin.arrival(DEAD)).length, 1);
  assert.deepEqual(await worker.take(QUEUE, 'ack_requeue_false'), []);
});

test('MQ-6 MQ-7 both queues are replicated queues with their limits', async () => {
  // The limits a queue has, not those a policy lists: one that matches no queue would limit nothing.
  // The broker shows them with its next statistics, every 5 seconds.
  const queues = await vi.waitFor(
    async () => {
      const answer = await admin.call(
        'GET',
        `queues/${vhost}?columns=name,type,effective_policy_definition`,
      );
      return Queues.parse(JSON.parse(answer.body));
    },
    { timeout: 8000, interval: 200 },
  );
  assert.deepEqual(
    queues.map(({ type }) => type),
    ['quorum', 'quorum'],
  );
  assert.deepEqual(
    Object.fromEntries(
      queues.map((queue) => [queue.name, queue.effective_policy_definition]),
    ),
    {
      [QUEUE]: {
        'delivery-limit': 5,
        'dead-letter-exchange': 'billing.dead',
        overflow: 'reject-publish',
        'max-length': 10_000,
      },
      [DEAD]: { 'message-ttl': 14 * 24 * 3_600_000, 'max-length': 10_000 },
    },
  );
});
