// The development broker as compose.rabbitmq.yaml starts it, with the files that setup makes, on a
// real Docker (DEV-80). A project of its own, removed with its volume when the file ends.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, test } from 'vitest';
import { Management } from '../../kubernetes/platform/rabbitmq/tests/management.fixture.ts';
import { projectName } from '../config/checkout.ts';
import { setupService } from '../config/services.ts';
import { dbOnly, read } from './config.fixture.ts';
import { freePort } from './free-port.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const QUEUE = 'billing.stripe-events';

let root: string;
let managementPort: string;

// Relative paths from the checkout's folder: also with a Docker client outside the Linux file system.
const compose = (...args: string[]): string =>
  execFileSync(
    'docker',
    [
      ...['compose', '--project-name', projectName(root)],
      ...['--env-file', '.env.rabbitmq.ports'],
      ...['--file', 'compose.rabbitmq.yaml', ...args],
    ],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

const passwordIn = (file: string): string => {
  const value = read(root, file).trim().split('=').slice(1).join('=');
  return value.startsWith('amqp://') ? new URL(value).password : value;
};

/** A program's login, which this test alone lets use the management interface. */
function login(user: string, file: string): Management {
  compose(
    ...['exec', '-T', 'rabbitmq', 'rabbitmqctl', '-q'],
    ...['set_user_tags', user, 'management'],
  );
  return new Management(
    `http://127.0.0.1:${managementPort}`,
    user,
    passwordIn(file),
    'billing',
  );
}

beforeAll(async () => {
  root = dbOnly();
  managementPort = await freePort();
  setupService(root, 'rabbitmq', await freePort(), managementPort);
  for (const file of [
    'compose.rabbitmq.yaml',
    'infra/development/rabbitmq.conf',
    'infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json',
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(join(REPO, file), join(root, file));
  }
  compose('up', '-d', '--wait');
}, 180_000);

afterAll(() => {
  compose('down', '--volumes', '--timeout', '5');
}, 60_000);

test('DEV-80 DEV-82 the logins of setup work, no other account exists and developer only looks', async () => {
  const listed = compose(
    ...['exec', '-T', 'rabbitmq', 'rabbitmqctl', '-q'],
    ...['list_users', '--no-table-headers'],
  );
  assert.deepEqual(
    listed
      .trim()
      .split('\n')
      .map((line) => line.split('\t')[0])
      .sort(),
    ['api', 'billing-worker', 'developer'],
  );
  const developer = new Management(
    `http://127.0.0.1:${managementPort}`,
    'developer',
    passwordIn('.env.rabbitmq.developer'),
    'billing',
  );
  const queues = await developer.call('GET', 'queues/billing?columns=name');
  assert.match(queues.body, /billing\.stripe-events\.dead/);
  assert.equal((await developer.publish()).status, 400);
  assert.equal((await developer.get(QUEUE, 'ack_requeue_false')).status, 401);
}, 60_000);

test('DEV-80 a waiting message outlives a new container', async () => {
  const api = login('api', '.env.rabbitmq.api');
  assert.match((await api.publish()).body, /"routed":true/);
  compose('down', '--timeout', '30');
  compose('up', '-d', '--wait');
  const worker = login('billing-worker', '.env.rabbitmq.billing-worker');
  const [kept] = await worker.take(QUEUE, 'ack_requeue_false');
  assert.equal(kept?.payload, '{"eventId":"evt_1"}');
}, 120_000);
