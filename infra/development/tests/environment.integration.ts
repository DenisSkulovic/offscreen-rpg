// Specification tests of the development environment: infra/development/REQUIREMENTS.md (DEV), on
// every Compose file as Docker Compose renders it.
import assert from 'node:assert/strict';
import { beforeAll, describe, test } from 'vitest';
import { COMPOSE_FILES, render } from './compose.fixture.ts';

test.todo(
  'DEV-1 PostgreSQL by default; every other service only under its profile',
);

test.todo('DEV-2 every image is pinned by its version and its digest');

test.todo(
  'DEV-33 PostgreSQL, Redis and Temporal have the major versions of the release',
);

test.each([
  'compose.yaml',
  'compose.redis.yaml',
  'compose.temporal.yaml',
  'compose.objects.yaml',
] as const)('DEV-3 every service has a health check: %s', (file) => {
  for (const [name, service] of Object.entries(render(file).services)) {
    assert.ok(service.healthcheck, name);
  }
});

describe.each(COMPOSE_FILES)('%s', (file) => {
  let own: ReturnType<typeof render>;

  beforeAll(() => {
    own = render(file);
  });

  test('DEV-4 every service has a memory limit', () => {
    for (const [name, service] of Object.entries(own.services)) {
      assert.ok(service.deploy?.resources.limits.memory, name);
    }
  });

  test('DEV-5 the project name and ports come from the checkout; two projects are separate', () => {
    const other = render(file, 'dev-spec-other', 41_000);
    const namesOf = (config: typeof own) =>
      [config.networks, config.volumes].flatMap((kind) =>
        Object.values(kind).map(({ name, external }) => {
          assert.ok(external !== true, name);
          return name;
        }),
      );
    const portsOf = (config: typeof own) =>
      Object.values(config.services).flatMap(({ ports }) =>
        ports.map(({ published }) => published),
      );
    assert.ok(namesOf(own).every((name) => name.startsWith('dev-spec_')));
    assert.ok(
      namesOf(other).every((name) => name.startsWith('dev-spec-other_')),
    );
    assert.ok(portsOf(own).length > 0);
    assert.ok(portsOf(own).every((port) => !portsOf(other).includes(port)));
    for (const { container_name: name } of Object.values(own.services)) {
      assert.equal(name, undefined);
    }
  });

  test('DEV-6 every published port binds to loopback', () => {
    for (const [name, { ports }] of Object.entries(own.services)) {
      for (const port of ports) {
        assert.equal(port.host_ip, '127.0.0.1', name);
      }
    }
  });
});

test('DEV-3 PostgreSQL has a health check with the runtime login', () => {
  const { services } = render('compose.yaml');
  assert.ok(services.postgres?.healthcheck?.test.includes('game_runtime'));
});
