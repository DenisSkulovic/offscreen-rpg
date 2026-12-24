import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setupService } from '../config/services.mjs';
import {
  all,
  bin,
  obsAnswer,
  project,
  run,
  tree,
} from './launcher.fixture.mjs';

const OBS_PORTS = ['24317', '23000'];

/** `members` are the stand-in's successive ownership answers; null is a foreign group. */
function obsRun(action, members = [], { ready = true } = {}) {
  writeFileSync(join(bin, 'members.json'), JSON.stringify(members));
  writeFileSync(join(bin, 'ready.json'), JSON.stringify(ready));
  return run(['service', 'observability', ...action.split(' ')]);
}

const composeCalls = (log) =>
  log
    .split('\n')
    .filter((line) => line.startsWith('docker') && line.includes(' compose '));

test('OBG-18 observability actions need setup and exact arity before any Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /observability setup <otlp-port>/, action);
    assert.equal(result.log, '', action);
  }
  for (const action of ['setup 24317', 'setup 1 2 3', 'up x', 'down']) {
    const result = await obsRun(action);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /usage/, action);
    assert.equal(result.log, '', action);
  }
  setupService(tree, 'observability', {
    port: OBS_PORTS[0],
    uiPort: OBS_PORTS[1],
  });
});

test('OBG-19 a group created from another directory refuses every action before Compose', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action, [null]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /not confirmed as this checkout's/, action);
    assert.deepEqual(composeCalls(result.log), [], action);
    assert.match(
      result.log,
      new RegExp(
        `^members ${tree} ctx ${project} collector prometheus loki tempo grafana$`,
        'm',
      ),
      action,
    );
  }
});

test('OBG-22 ps and logs only read, and stop keeps the data', async () => {
  const ps = await obsRun('ps', [obsAnswer(all('running'))]);
  assert.equal(ps.status, 0, ps.stderr);
  assert.equal(
    ps.stdout,
    `${obsAnswer(all('running'))}OTLP 127.0.0.1:${OBS_PORTS[0]}  Grafana http://127.0.0.1:${OBS_PORTS[1]}\n`,
  );
  assert.deepEqual(composeCalls(ps.log), []);
  const logs = await obsRun('logs', [obsAnswer(all('running'))]);
  assert.equal(logs.status, 0, logs.stderr);
  assert.deepEqual(
    composeCalls(logs.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    ),
    ['logs --no-color --tail 200'],
  );
  const stop = await obsRun('stop', [obsAnswer(all('running'))]);
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(stop.stdout, 'dev: observability group stopped; data is kept\n');
  assert.deepEqual(
    composeCalls(stop.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    ),
    ['stop --timeout 30'],
  );
});

test('OBG-20 OBG-22 up and restart succeed only when the group is ready, and name what is not', async () => {
  for (const [action, verb] of [
    ['up', 'up --detach --pull never'],
    ['restart', 'restart'],
  ]) {
    const ready = await obsRun(action, [obsAnswer(all('running'))]);
    assert.equal(ready.status, 0, `${action}: ${ready.stderr}`);
    assert.match(
      ready.stdout,
      new RegExp(`Grafana http://127\\.0\\.0\\.1:${OBS_PORTS[1]}\\n$`),
    );
    assert.deepEqual(
      composeCalls(ready.log).map(
        (line) => line.split('/compose.observability.yaml ')[1],
      ),
      [verb],
    );
    assert.match(
      ready.log,
      new RegExp(
        `^group ready ${OBS_PORTS[1]} ${tree}/\\.env\\.observability\\.grafana$`,
        'm',
      ),
    );
    const late = await obsRun(action, [obsAnswer(all('running'))], {
      ready: 'loki, tempo',
    });
    assert.notEqual(late.status, 0, action);
    assert.match(
      late.stderr,
      /the observability group is not ready: loki, tempo/,
      action,
    );
  }
});

test('OBG-23 no observability action removes, prunes or pulls', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action, [obsAnswer(all('running'))]);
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

test('OBG-38 query reads through the group itself, only after its ownership is confirmed', async () => {
  const running = [obsAnswer(all('running'))];
  for (const [kind, expression, path] of [
    [
      'logs',
      '{service_name="game-worker"}',
      'http://loki:3100/loki/api/v1/query_range?',
    ],
    ['traces', '{ name = "x" }', 'http://tempo:3200/api/search?'],
    ['trace', 'a'.repeat(32), `http://tempo:3200/api/traces/${'a'.repeat(32)}`],
    ['metrics', 'up', 'http://localhost:9090/api/v1/query?query=up'],
  ]) {
    writeFileSync(join(bin, 'members.json'), JSON.stringify(running));
    const result = await run([
      'service',
      'observability',
      'query',
      kind,
      expression,
    ]);
    assert.equal(result.status, 0, `${kind}: ${result.stderr}`);
    const calls = composeCalls(result.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    );
    assert.equal(calls.length, 1, kind);
    assert.ok(
      calls[0].startsWith(`exec -T prometheus wget -qO- ${path}`),
      `${kind}: ${calls[0]}`,
    );
  }
  for (const rest of [
    [],
    ['logs'],
    ['logs', ''],
    ['users', 'x'],
    ['trace', 'not-an-id'],
    ['logs', 'x', 'y'],
  ]) {
    const result = await run(['service', 'observability', 'query', ...rest]);
    assert.notEqual(result.status, 0, rest.join(' '));
    assert.match(result.stderr, /query <logs\|traces\|trace\|metrics>/);
    assert.equal(result.log, '', rest.join(' '));
  }
  writeFileSync(join(bin, 'members.json'), JSON.stringify([null]));
  const foreign = await run([
    'service',
    'observability',
    'query',
    'metrics',
    'up',
  ]);
  assert.notEqual(foreign.status, 0);
  assert.deepEqual(composeCalls(foreign.log), []);
});
