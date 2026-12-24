import assert from 'node:assert/strict';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  configured,
  mutate,
  run,
  setRedisPort,
  tree,
} from './launcher.fixture.mjs';

const POSTGRES_COMPOSE = (verb) =>
  new RegExp(
    `^docker --context ctx compose .*-f ${tree}/compose\\.yaml ${verb}$`,
    'm',
  );

test('DEV-26 up starts PostgreSQL and passes over what is not set up', async () => {
  const { status, stdout, stderr, log } = await run(['up']);
  assert.equal(status, 0, stderr);
  assert.match(log, POSTGRES_COMPOSE('up -d --wait postgres'));
  assert.doesNotMatch(log, /redis|temporal|objects|observability/);
  assert.match(stdout, /^postgres +up$/m);
});

test('DEV-27 status prints one line for each service and only reads', async () => {
  const { status, stdout, stderr, log } = await run(['status']);
  assert.equal(status, 0, stderr);
  assert.deepEqual(stdout.trim().split(/ *\n/), [
    'postgres       up',
    'redis          not set up',
    'temporal       not set up',
    'objects        not set up',
    'observability  not set up',
    'phoenix        not set up',
  ]);
  assert.doesNotMatch(log, / (up|start|stop|restart|rm) /);
  const stopped = await run(
    ['status'],
    mutate((s) => {
      s.container.status = 'exited';
    }),
  );
  assert.match(stopped.stdout, /^postgres +stopped$/m);
  const unhealthy = await run(
    ['status'],
    mutate((s) => {
      s.container.health = { Status: 'unhealthy' };
    }),
  );
  assert.match(unhealthy.stdout, /^postgres +not healthy$/m);
});

test('DEV-26 DEV-27 up and stop name the service that fails and still handle the others', async () => {
  await configured();
  // The stand-in Docker answers with the PostgreSQL container, which is not this checkout's Redis.
  const up = await run(['up']);
  assert.notEqual(up.status, 0);
  assert.match(up.log, POSTGRES_COMPOSE('up -d --wait postgres'));
  assert.match(up.stdout, /^redis +failed$/m);
  assert.match(up.stderr, /Redis resource is not owned/);
  const stop = await run(['stop-all']);
  assert.notEqual(stop.status, 0);
  assert.match(stop.log, POSTGRES_COMPOSE('stop postgres'));
  assert.match(stop.stdout, /^redis +failed$/m);
  // The tests after this one start without Redis.
  for (const name of readdirSync(tree))
    if (name.startsWith('.env.redis')) rmSync(join(tree, name));
  rmSync(join(tree, '.offscreen-dev-runtime/redis'), {
    recursive: true,
    force: true,
  });
  setRedisPort(undefined);
});
