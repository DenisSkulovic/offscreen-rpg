// An AMQP source across a restart of its broker, one that is the case's own, so that no other test
// loses its broker. Needs Docker.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { freePort } from '@offscreen/config/free-port';
import { onTestFinished, test } from 'vitest';
import { AmqpConnectClient } from '../../src/host/amqp/amqp-connect.client.js';
import { AmqpQueueService } from '../../src/host/amqp/amqp-queue.service.js';
import { UnitObservationService } from '../../src/host/observation/unit-observation.service.js';
import { gate } from '../fixtures/gate.js';
import { recordingLogger } from '../fixtures/logger.js';
import { manage, openQueues, WORK_QUEUE } from '../fixtures/queue.js';
import { becomes } from '../fixtures/running-worker.js';

const IMAGE =
  'rabbitmq:4.4.2-management-alpine@sha256:83234e1db7e689cc6cdc0bc1f2d05ca73262f172d5755964d02231332a996794';

const docker = (...args: string[]) => execFileSync('docker', args);

/** A broker of the case's own on fixed ports, so that a restart keeps its address. */
async function startBroker() {
  const [amqp, management] = [await freePort(), await freePort()];
  const name = `worker-restart-${String(amqp)}`;
  onTestFinished(() => void docker('rm', '-fv', name));
  docker(
    'run',
    '-d',
    '--name',
    name,
    '--hostname',
    'rabbitmq',
    '-p',
    `127.0.0.1:${String(amqp)}:5672`,
    '-p',
    `127.0.0.1:${String(management)}:15672`,
    '-e',
    'RABBITMQ_DEFAULT_USER=test',
    '-e',
    'RABBITMQ_DEFAULT_PASS=local-test-only',
    IMAGE,
  );
  const admin = `http://test:local-test-only@127.0.0.1:${String(management)}`;
  const up = () => manage(new URL(admin), 'GET', 'overview').then(() => true);
  await becomes(up, true, 90);
  const users: unknown = JSON.parse(
    readFileSync(
      new URL(
        '../../../../infra/development/rabbitmq-test-users.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await manage(new URL(admin), 'POST', 'definitions', users);
  return {
    admin,
    url: `amqp://test:local-test-only@127.0.0.1:${String(amqp)}`,
    restart: () => docker('restart', name),
    up,
  };
}

test('WRK-106 MQ-6: a restart of the broker loses no message, waiting or in hand, and the source takes again', async () => {
  const broker = await startBroker();
  const queues = await openQueues(broker.admin, broker.url);
  const held = gate();
  const settled: string[] = [];
  const reports: string[] = [];
  const source = new AmqpQueueService(
    new AmqpConnectClient(),
    new UnitObservationService(recordingLogger().logger),
    {
      url: queues.workerUrl,
      queue: WORK_QUEUE,
      prefetch: 1,
      drainMs: 10_000,
      cancelMs: 1_000,
    },
    'billing',
  );
  await source.open({
    unitKind: 'thing',
    findUnitId: (body) => body.toString(),
    settle: async (id) => {
      settled.push(id);
      await held.passed;
    },
    checkDependencies: () => Promise.resolve(),
    report: (message) => void reports.push(message),
  });
  const ended = source.takeUnits();
  onTestFinished(async () => {
    source.shutdown();
    await ended;
    await source.close();
  });
  await queues.publish('in-hand');
  await queues.publish('waiting');
  await becomes(() => Promise.resolve(settled.length), 1, 10);

  broker.restart();
  await becomes(
    () => Promise.resolve(reports.includes('rabbitmq connection restored')),
    true,
    90,
  );
  held.open();

  await becomes(() => Promise.resolve(new Set(settled).size), 2, 30);
  await becomes(() => source.isServing(1), true, 10);
  assert.ok(reports.includes('rabbitmq connection lost'));
  assert.equal(source.state(), 'RUNNING');
}, 180_000);
