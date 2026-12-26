// Specification tests of the development configuration: the optional observability group.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { emit } from '../config/emit.ts';
import { setupService } from '../config/services.ts';
import type * as HostIdentity from '../host-identity.ts';
import { ROLES, dbOnly, lines, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const OBS_PORTS = '.env.observability.ports';

const OBS_ADMIN = '.env.observability.grafana';

const setupGroup = (dir: string) =>
  setupService(dir, 'observability', '14317', '13300');

test('DEV-7 DEV-34 setup writes the ports and a generated Grafana credential to private files, and nothing else', () => {
  const dir = dbOnly();
  const before = readdirSync(dir);
  const project = setupGroup(dir);
  assert.equal(
    read(dir, OBS_PORTS),
    `COMPOSE_PROJECT_NAME=${project}\nOTLP_PORT=14317\nGRAFANA_PORT=13300\n`,
  );
  assert.match(
    read(dir, OBS_ADMIN),
    /^GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=[A-Za-z0-9_-]{43}\n$/,
  );
  for (const name of [OBS_PORTS, OBS_ADMIN]) {
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  }
  assert.deepEqual(
    readdirSync(dir).sort(),
    [...before, OBS_ADMIN, OBS_PORTS].sort(),
  );
});

test('DEV-42 the ports role carries exactly the project and ports, and no role carries a Grafana credential', () => {
  const dir = dbOnly();
  setupGroup(dir);
  assert.deepEqual(lines(dir, 'observabilityPorts'), [
    `COMPOSE_PROJECT_NAME=${projectName(dir)}`,
    'OTLP_PORT=14317',
    'GRAFANA_PORT=13300',
  ]);
  for (const role of [...ROLES, 'observabilityPorts']) {
    assert.doesNotMatch(emit(dir, role), /GF_|GRAFANA_ADMIN/, role);
  }
  assert.throws(() => emit(dir, 'observabilityGrafana'), /unknown role/);
});

test.each([
  ['1023', '13300', /otlp port must be an exact decimal port/],
  ['14317', '65536', /grafana port must be an exact decimal port/],
  ['014317', '13300', /otlp port must be an exact decimal port/],
  ['14317', undefined, /grafana port must be an exact decimal port/],
  [undefined, '13300', /otlp port must be an exact decimal port/],
  ['14317', '14317', /must differ/],
  ['3100', '13300', /base ports/],
  ['14317', '15432', /base ports/],
  ['17233', '13300', /other optional/],
  ['14317', '18233', /other optional/],
])(
  'DEV-7 setup refuses equal ports and ports this checkout already uses, without writing: %s and %s',
  (otlpPort, grafanaPort, why) => {
    const dir = dbOnly();
    setupService(dir, 'temporal', '17233', '18233');
    assert.throws(
      () => setupService(dir, 'observability', otlpPort, grafanaPort),
      why,
    );
    assert.ok(!existsSync(join(dir, OBS_PORTS)));
    assert.ok(!existsSync(join(dir, OBS_ADMIN)));
  },
);

test.each(['14317', '13300'])(
  'DEV-7 another service cannot take the port %s of the group',
  (taken) => {
    const dir = dbOnly();
    setupGroup(dir);
    assert.throws(() => setupService(dir, 'redis', taken), /other optional/);
  },
);

test.todo(
  'DEV-58 setup of every service refuses the health port of the Worker',
);

test.each([OBS_PORTS, OBS_ADMIN])(
  'DEV-7 setup refuses when either file exists, without writing: %s',
  (name) => {
    const dir = dbOnly();
    write(dir, name, 'X=1\n');
    const before = readdirSync(dir);
    assert.throws(() => setupGroup(dir), /already exists/);
    assert.deepEqual(readdirSync(dir), before);
    assert.equal(read(dir, name), 'X=1\n');
  },
);
