import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AMBIENT,
  REDIS_COMPOSE,
  configured,
  ownedRedis,
  run,
} from './launcher.fixture.mjs';

test('a service takes only its literal actions, so nothing can remove its container or volume', async () => {
  await configured();
  for (const args of [
    ['service', 'redis', 'down'],
    ['service', 'redis', 'stop', '-v'],
    ['service', 'temporal', 'down', '-v'],
    ['service', 'observability', 'down'],
    ['service', 'phoenix', 'down'],
    ['service', 'postgres', 'down'],
  ]) {
    const result = await run(args, ownedRedis());
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('redis up, ps, logs and stop verify the owned resource first and run one literal Compose call', async () => {
  await configured();
  for (const [action, tail] of [
    ['up', 'up -d --wait redis'],
    ['ps', 'ps redis'],
    ['logs', 'logs redis'],
    ['stop', 'stop redis'],
  ]) {
    const result = await run(['service', 'redis', action], ownedRedis());
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.log,
      /^docker context inspect ctx --format \{\{\.Endpoints\.docker\.Host\}\}\|\{\{\.Endpoints\.docker\.SkipTLSVerify\}\}\n/,
    );
    assert.match(
      result.log,
      /docker --context ctx container inspect --format /,
    );
    assert.match(result.log, REDIS_COMPOSE(tail));
    assert.doesNotMatch(
      result.log,
      / down |-v\b|prune|--remove-orphans|--force-recreate|--build| rm /,
    );
    assert.doesNotMatch(result.log, /postgres|volume /);
    const keys = new Set(result.envLog.trim().split(','));
    for (const name of ['COMPOSE_PROJECT_NAME', 'REDIS_PORT', 'DOCKER_CONTEXT'])
      assert.ok(keys.has(name), name);
    for (const name of [
      ...AMBIENT,
      'REDISCLI_AUTH',
      'CACHE_REDIS_URL',
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
    ])
      assert.ok(!keys.has(name), `${action}: ${name}`);
  }
});

// One state for each guard of resource_state that the PostgreSQL launcher test does not reach.
test('foreign, ambiguous or unreadable Redis state is refused without any mutation', async () => {
  await configured();
  const foreign = (change) => {
    const scenario = ownedRedis();
    change(scenario);
    return scenario;
  };
  for (const [action, patch, why] of [
    ['up', { ls: null }, /Docker is not reachable/],
    ['stop', { ls: 'b'.repeat(12) }, /conflicting Redis containers/],
    ['restart', { networks: null }, /Docker networks are unreadable/],
    [
      'stop',
      foreign((s) => {
        s.container.networks = { other: {} };
      }),
      /not owned by this checkout \(networks\)/,
    ],
    [
      'up',
      foreign((s) => {
        s.container.mounts.push({
          Type: 'bind',
          Source: '/',
          Destination: '/x',
        });
      }),
      /not owned by this checkout \(mounts\)/,
    ],
  ]) {
    const result = await run(['service', 'redis', action], {
      ...ownedRedis(),
      ...patch,
    });
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, why);
    assert.doesNotMatch(result.log, / compose --project-name /, action);
    assert.doesNotMatch(result.stderr, /ambient|redis:\/\/|REDISCLI/);
  }
});
