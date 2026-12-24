import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ID,
  TEMPORAL_COMPOSE,
  ownedTemporal,
  project,
  run,
  temporalConfigured,
} from './launcher.fixture.mjs';

test('temporal up and stop are one literal Compose call and keep the volume', async () => {
  await temporalConfigured();
  for (const [action, tail] of [
    ['up', 'up -d --wait temporal'],
    ['stop', 'stop temporal'],
  ]) {
    const result = await run(['service', 'temporal', action], ownedTemporal());
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.log, TEMPORAL_COMPOSE(tail));
    assert.doesNotMatch(
      result.log,
      / down |-v\b|prune|--remove-orphans|--force-recreate|--build| rm |volume rm/,
    );
  }
});

test('DEV-5 this checkout’s volume and network are found however many others the machine has', async () => {
  await temporalConfigured();
  const others = Array.from({ length: 20_000 }, (_, i) => `other-${i}`);
  const status = await run(['service', 'temporal', 'ps'], {
    ...ownedTemporal(),
    volumes: [`${project}_temporal-data`, ...others].join('\n'),
    networks: [`${project}_temporal`, ...others].join('\n'),
  });
  assert.equal(status.status, 0, status.stderr);
});

// One state for each guard of resource_state that the PostgreSQL and Redis launcher tests do not reach.
test('foreign, ambiguous or unreadable Temporal state is refused without any mutation', async () => {
  await temporalConfigured();
  const foreign = (change) => {
    const scenario = ownedTemporal();
    change(scenario);
    return scenario;
  };
  for (const [action, patch, why] of [
    ['up', { ctxhost: null }, /Docker context '.*' is unreadable/],
    [
      'stop',
      { ps: `${ID}\n${'b'.repeat(12)}` },
      /ambiguous Temporal containers/,
    ],
    ['restart', { volumes: null }, /Docker volumes are unreadable/],
    [
      'up',
      { volumes: 'other', volume: 'null' },
      /not owned by this checkout \(volume missing\)/,
    ],
    [
      'stop',
      foreign((s) => {
        s.volume.labels['com.docker.compose.project'] = 'other';
      }),
      /not owned by this checkout \(volume labels\)/,
    ],
    [
      'restart',
      { networks: 'other', network: 'null' },
      /not owned by this checkout \(network missing\)/,
    ],
    [
      'up',
      foreign((s) => {
        s.container.ports['7233/tcp'][0].HostIp = '0.0.0.0';
      }),
      /not owned by this checkout \(port mapping\)/,
    ],
  ]) {
    const result = await run(['service', 'temporal', action], {
      ...ownedTemporal(),
      ...patch,
    });
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, why);
    assert.doesNotMatch(result.log, / compose --project-name /, action);
  }
});
