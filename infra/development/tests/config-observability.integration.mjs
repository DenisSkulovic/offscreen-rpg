// Specification tests of the development configuration: the optional observability group.
import { test } from 'node:test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setupService } from '../config/services.mjs';
import { setupHost } from '../config/host.mjs';
import { projectName } from '../config/checkout.mjs';
import { SENTINEL, emit } from '../config/emit.mjs';
import {
  ROLES,
  checkout,
  dbOnly,
  lines,
  options,
  write,
} from './config.fixture.mjs';

const OBS_PORTS = '.env.observability.ports';

const OBS_ADMIN = '.env.observability.grafana';

const observability = { port: '14317', uiPort: '13300' };

function observed() {
  const dir = dbOnly();
  setupService(dir, 'observability', observability);
  return dir;
}

test('OBG-11 OBG-18 setup writes the ports and a generated Grafana credential to private files, and nothing else', () => {
  const dir = dbOnly();
  const before = readdirSync(dir).sort();
  const project = setupService(dir, 'observability', observability);
  assert.equal(
    readFileSync(join(dir, OBS_PORTS), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nOTLP_PORT=14317\nGRAFANA_PORT=13300\n`,
  );
  assert.match(
    readFileSync(join(dir, OBS_ADMIN), 'utf8'),
    /^GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=[A-Za-z0-9_-]{43}\n$/,
  );
  for (const name of [OBS_PORTS, OBS_ADMIN])
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  assert.deepEqual(
    readdirSync(dir).sort(),
    [...before, OBS_ADMIN, OBS_PORTS].sort(),
  );
});

test('OBG-25 the ports role carries exactly the project and ports, and no role carries a Grafana credential', () => {
  const dir = checkout();
  setupHost(dir, options());
  setupService(dir, 'observability', observability);
  assert.deepEqual(lines(dir, 'observabilityPorts'), [
    `COMPOSE_PROJECT_NAME=${projectName(dir)}`,
    'OTLP_PORT=14317',
    'GRAFANA_PORT=13300',
  ]);
  for (const role of [...ROLES, 'observabilityPorts'])
    for (const entry of lines(dir, role))
      assert.ok(!/GF_|GRAFANA_ADMIN/.test(entry), `${role} ${entry}`);
  assert.throws(() => emit(dir, 'observabilityGrafana'), /unknown role/);
});

test('OBG-18 setup refuses equal ports and ports this checkout already uses, without writing', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  for (const [port, uiPort] of [
    ['1023', '13300'],
    ['14317', '65536'],
    ['014317', '13300'],
    ['14317', undefined],
    [undefined, '13300'],
    ['14317', '14317'],
    ['3100', '13300'],
    ['14317', '15432'],
    ['17233', '13300'],
    ['14317', '18233'],
  ])
    assert.throws(
      () => setupService(dir, 'observability', { port, uiPort }),
      undefined,
      `${port} ${uiPort}`,
    );
  assert.ok(!existsSync(join(dir, OBS_PORTS)));
  assert.ok(!existsSync(join(dir, OBS_ADMIN)));
  setupService(dir, 'observability', observability);
  for (const taken of ['14317', '13300'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
    );
});

test('OBG-18 setup refuses when either file exists, without writing', () => {
  for (const name of [OBS_PORTS, OBS_ADMIN]) {
    const dir = dbOnly();
    write(dir, name, 'X=1\n');
    assert.throws(
      () => setupService(dir, 'observability', observability),
      /already exists/,
    );
    assert.deepEqual(
      [OBS_PORTS, OBS_ADMIN].map((file) => existsSync(join(dir, file))),
      [OBS_PORTS, OBS_ADMIN].map((file) => file === name),
    );
  }
});

test('a malformed ports file refuses the observability role and never disturbs DB-only reads', () => {
  const dir = observed();
  const project = projectName(dir);
  const body = (p, a, b) =>
    `COMPOSE_PROJECT_NAME=${p}\nOTLP_PORT=${a}\nGRAFANA_PORT=${b}\n`;
  for (const bad of [
    body('offscreen-0000000000000000', 14317, 13300),
    body(project, 14317, 14317),
    body(project, 14317, 3100),
    body(project, 80, 13300),
    `${body(project, 14317, 13300)}EXTRA=1\n`,
  ]) {
    write(dir, OBS_PORTS, bad);
    assert.throws(() => emit(dir, 'observabilityPorts'), undefined, bad);
    for (const role of ['compose', 'postgres', 'migrate'])
      assert.ok(emit(dir, role).endsWith(`${SENTINEL}\0`), role);
  }
});
