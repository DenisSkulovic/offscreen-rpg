// Static contract of the development Compose source. Never contacts a Docker daemon: it only
// renders configuration (`compose config`) from throwaway fixture files and checks Bash syntax.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const INIT = 'infra/development/postgres-init.sh';
let dir;

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('COMPOSE_') || key === 'POSTGRES_PORT' || key === 'DOCKER_HOST' || key === 'DOCKER_CONTEXT') {
      delete env[key];
    }
  }
  return env;
}

function fixture(name, port) {
  const target = join(dir, name);
  mkdirSync(join(target, 'infra/development'), { recursive: true });
  copyFileSync(join(root, 'compose.yaml'), join(target, 'compose.yaml'));
  copyFileSync(join(root, INIT), join(target, INIT));
  writeFileSync(
    join(target, '.env.postgres'),
    'POSTGRES_PASSWORD=fixture-bootstrap-a\nGAME_MIGRATE_PASSWORD=fixture-migrate-b\nGAME_RUNTIME_PASSWORD=fixture-runtime-c\n',
  );
  writeFileSync(join(target, '.env.compose'), port ? `POSTGRES_PORT=${port}\n` : '# no port\n');
  return target;
}

function compose(target, project, args) {
  return spawnSync(
    'docker',
    ['compose', '--project-name', project, '--project-directory', target, '--env-file', join(target, '.env.compose'), '-f', join(target, 'compose.yaml'), ...args],
    { env: cleanEnv(), encoding: 'utf8' },
  );
}

function render(target, project) {
  const result = compose(target, project, ['config', '--format', 'json']);
  assert.equal(result.status, 0, 'compose config must succeed (Docker Compose is required)');
  return JSON.parse(result.stdout);
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'offscreen-compose-'));
});
after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('init script is valid Bash and executable source', () => {
  const result = spawnSync('bash', ['-n', join(root, INIT)], { encoding: 'utf8' });
  assert.equal(result.status, 0);
});

test('renders exactly one project-scoped postgres service with the selected shape', () => {
  const config = render(fixture('a', 54320), 'offscreen-fixture-a');
  assert.deepEqual(Object.keys(config.services), ['postgres']);
  const service = config.services.postgres;
  assert.equal(service.image, 'postgres:18.7-trixie');
  assert.equal(service.container_name, undefined);
  assert.equal(service.restart, undefined);
  assert.deepEqual(service.ports.map((p) => [p.host_ip, p.published, p.target]), [['127.0.0.1', '54320', 5432]]);
  const data = service.volumes.find((v) => v.target === '/var/lib/postgresql');
  assert.equal(data.type, 'volume');
  assert.equal(data.source, 'pgdata');
  const init = service.volumes.find((v) => v.target === '/docker-entrypoint-initdb.d/10-offscreen-roles.sh');
  assert.equal(init.read_only, true);
  assert.deepEqual(Object.keys(config.volumes), ['pgdata']);
  assert.equal(config.volumes.pgdata.external, undefined);
  assert.equal(config.volumes.pgdata.name, 'offscreen-fixture-a_pgdata');
  assert.deepEqual(Object.keys(config.networks), ['default']);
  assert.equal(config.networks.default.external, undefined);
  assert.equal(service.environment.POSTGRES_USER, 'postgres');
  assert.equal(service.environment.POSTGRES_DB, 'game');
  assert.equal(service.healthcheck.test.includes('game_runtime'), true);
});

test('a missing port is refused and two projects stay independent', () => {
  const missing = compose(fixture('none', undefined), 'offscreen-fixture-none', ['config', '--quiet']);
  assert.notEqual(missing.status, 0);
  const a = render(fixture('p1', 54321), 'offscreen-fixture-p1');
  const b = render(fixture('p2', 54322), 'offscreen-fixture-p2');
  assert.notEqual(a.volumes.pgdata.name, b.volumes.pgdata.name);
  assert.notEqual(a.networks.default.name, b.networks.default.name);
  assert.notEqual(a.services.postgres.ports[0].published, b.services.postgres.ports[0].published);
});
