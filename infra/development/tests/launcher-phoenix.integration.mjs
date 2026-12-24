import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  PHX,
  REDIS_COMPOSE,
  bin,
  configured,
  configuredPhoenix,
  freePort,
  ownedRedis,
  phoenixPort,
  project,
  run,
  tree,
} from './launcher.fixture.mjs';

/** `members` are the stand-in's successive ownership answers for the Phoenix project; null is foreign. */
function phoenixRun(action, members = [], { ready = true } = {}) {
  writeFileSync(join(bin, 'phoenix-members.json'), JSON.stringify(members));
  writeFileSync(join(bin, 'phoenix-ready.json'), JSON.stringify(ready));
  return run(['service', 'phoenix', ...action.split(' ')]);
}

const phoenixComposeCalls = (log) =>
  log
    .split('\n')
    .filter(
      (line) =>
        line.startsWith('docker') && line.includes('/compose.phoenix.yaml '),
    )
    .map((line) => line.split('/compose.phoenix.yaml ')[1]);

test('OBP-6 an unconfigured phoenix refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'phoenix', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service phoenix setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('OBP-6 service phoenix setup forwards one port and never overwrites', async () => {
  const port = await freePort();
  const created = await run(['service', 'phoenix', 'setup', port]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const again = await run(['service', 'phoenix', 'setup', await freePort()]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
});

test('OBP-7 a service created from another directory refuses every action before Compose', async () => {
  await configuredPhoenix();
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await phoenixRun(action, [null]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /not confirmed as this checkout's/, action);
    assert.deepEqual(phoenixComposeCalls(result.log), [], action);
    assert.match(
      result.log,
      new RegExp(
        `^members ${tree} ctx ${project}-phoenix phoenix haproxy$`,
        'm',
      ),
      action,
    );
  }
});

test('OBP-9 ps and logs only read, and stop keeps the data', async () => {
  await configuredPhoenix();
  const ps = await phoenixRun('ps', [PHX('running')]);
  assert.equal(ps.status, 0, ps.stderr);
  assert.equal(
    ps.stdout,
    `${PHX('running')}Phoenix http://127.0.0.1:${phoenixPort}\n`,
  );
  assert.deepEqual(phoenixComposeCalls(ps.log), []);
  const logs = await phoenixRun('logs', [PHX('running')]);
  assert.deepEqual(phoenixComposeCalls(logs.log), [
    'logs --no-color --tail 200',
  ]);
  const stop = await phoenixRun('stop', [PHX('running')]);
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(
    stop.stdout,
    'dev: Phoenix stopped; traces and API keys are kept\n',
  );
  assert.deepEqual(phoenixComposeCalls(stop.log), ['stop']);
  assert.match(
    stop.log,
    new RegExp(` compose --project-name ${project}-phoenix `),
  );
});

test('OBP-8 OBP-9 up and restart succeed only when Phoenix answers on its port', async () => {
  await configuredPhoenix();
  for (const [action, verb] of [
    ['up', 'up --detach --pull never'],
    ['restart', 'restart'],
  ]) {
    const ready = await phoenixRun(action, [PHX('running')]);
    assert.equal(ready.status, 0, `${action}: ${ready.stderr}`);
    assert.match(
      ready.stdout,
      new RegExp(`http://127\\.0\\.0\\.1:${phoenixPort}\\n$`),
    );
    assert.deepEqual(phoenixComposeCalls(ready.log), [verb]);
    assert.match(
      ready.log,
      new RegExp(`^phoenix ready ${phoenixPort} key=unset$`, 'm'),
    );
    const late = await phoenixRun(action, [PHX('running')], { ready: false });
    assert.notEqual(late.status, 0, action);
    assert.match(
      late.stderr,
      new RegExp(`Phoenix did not answer on 127\\.0\\.0\\.1:${phoenixPort}`),
      action,
    );
  }
});

test('OBP-10 no phoenix action removes, prunes or pulls', async () => {
  await configuredPhoenix();
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await phoenixRun(action, [PHX('running')]);
    for (const line of result.log
      .split('\n')
      .filter((entry) => entry.startsWith('docker'))) {
      assert.doesNotMatch(
        line,
        / (down|rm|prune|pull)( |$)|--volumes|(^| )-v( |$)/,
        `${action}: ${line}`,
      );
    }
  }
});

test('phoenix lifecycle does not change redis service commands', async () => {
  await configured();
  await configuredPhoenix();
  const redis = await run(['service', 'redis', 'ps'], ownedRedis());
  assert.equal(redis.status, 0, redis.stderr);
  assert.match(redis.log, REDIS_COMPOSE('ps redis'));
  assert.doesNotMatch(redis.log, /-phoenix/);
});
