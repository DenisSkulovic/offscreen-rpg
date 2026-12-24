// Specification tests of the development environment: infra/development/REQUIREMENTS.md (DEV).
// They render the Compose definition offline from throwaway fixture files; no daemon is contacted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { setup } from '../config/host.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NOT_BUILT = (id) => ({ todo: `${id} (not built)` });
const OPTIONAL = ['redis', 'temporal', 'objects', 'observability', 'phoenix'];
const work = mkdtempSync(join(tmpdir(), 'dev-env-spec-'));
after(() => rmSync(work, { recursive: true, force: true }));

// Every variable the definition may require, with fixture values, as an env file: the Docker CLI
// may be a Windows executable that does not see Linux environment variables.
function fixtureEnv(offset) {
  const env = {};
  for (const [i, name] of [
    'POSTGRES_PORT',
    'REDIS_PORT',
    'TEMPORAL_PORT',
    'TEMPORAL_UI_PORT',
    'OBJECTS_PORT',
    'OTLP_PORT',
    'GRAFANA_PORT',
    'PHOENIX_PORT',
  ].entries()) {
    env[name] = String(40000 + offset + i);
  }
  const file = join(work, `ports-${offset}.env`);
  writeFileSync(
    file,
    Object.entries(env)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );
  return file;
}

function render(project, profiles, offset = 0) {
  for (const file of [
    '.env.postgres',
    '.env.redis.probe',
    '.env.objects',
    '.env.phoenix',
    '.env.observability.grafana',
  ]) {
    writeFileSync(join(work, file), 'FIXTURE=1\n');
  }
  const result = spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      work,
      '--env-file',
      fixtureEnv(offset),
      '-f',
      join(root, 'compose.yaml'),
      ...profiles.flatMap((p) => ['--profile', p]),
      'config',
      '--format',
      'json',
    ],
    {
      env: { ...fixtureEnv(offset), COMPOSE_ENV_FILES: '' },
      cwd: work,
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const services = (config) => Object.entries(config.services);

test(
  'DEV-1 PostgreSQL by default; every other service only under its profile',
  NOT_BUILT('DEV-1'),
  () => {
    assert.deepEqual(Object.keys(render('dev-spec', []).services), [
      'postgres',
    ]);
    for (const profile of OPTIONAL) {
      const names = Object.keys(render('dev-spec', [profile]).services);
      assert.ok(names.includes('postgres') && names.length > 1, profile);
    }
  },
);

test(
  'DEV-2 images are pinned by digest with release-matching majors',
  NOT_BUILT('DEV-2'),
  () => {
    const config = render('dev-spec', OPTIONAL);
    for (const [name, s] of services(config)) {
      assert.match(s.image, /@sha256:[0-9a-f]{64}$/, name);
    }
    const values = parse(
      readFileSync(
        join(root, 'infra/kubernetes/environments/kind.yaml'),
        'utf8',
      ),
    );
    const major = (image) => /:v?(\d+)\./.exec(image)?.[1];
    assert.equal(
      major(config.services.postgres.image),
      String(values.postgres.majorVersion),
    );
    assert.equal(
      major(config.services.redis.image),
      String(values.redis.majorVersion),
    );
  },
);

test('DEV-3 DEV-4 every service has a health check and a memory limit', () => {
  for (const [name, s] of services(render('dev-spec', []))) {
    assert.ok(s.healthcheck?.test, `${name} health check`);
    assert.ok(s.deploy?.resources?.limits?.memory, `${name} memory limit`);
  }
});

test(
  'DEV-3 DEV-4 every optional service has a health check and a memory limit',
  NOT_BUILT('DEV-3'),
  () => {
    for (const [name, s] of services(render('dev-spec', OPTIONAL))) {
      assert.ok(s.healthcheck?.test, `${name} health check`);
      assert.ok(s.deploy?.resources?.limits?.memory, `${name} memory limit`);
    }
  },
);

test('DEV-5 the project name and ports come from the checkout; two projects are separate', () => {
  assert.ok(
    !('name' in parse(readFileSync(join(root, 'compose.yaml'), 'utf8'))),
    'no fixed project name',
  );
  const a = render('dev-spec-a', [], 0);
  const b = render('dev-spec-b', [], 100);
  assert.notEqual(a.volumes.pgdata.name, b.volumes.pgdata.name);
  assert.notEqual(a.networks.default.name, b.networks.default.name);
  assert.notEqual(
    a.services.postgres.ports[0].published,
    b.services.postgres.ports[0].published,
  );
});

test('DEV-6 every published port binds to loopback', () => {
  for (const [name, s] of services(render('dev-spec', []))) {
    for (const port of s.ports ?? [])
      assert.equal(port.host_ip, '127.0.0.1', name);
  }
});

test(
  'DEV-6 every optional service port binds to loopback',
  NOT_BUILT('DEV-6'),
  () => {
    for (const [name, s] of services(render('dev-spec', OPTIONAL))) {
      for (const port of s.ports ?? [])
        assert.equal(port.host_ip, '127.0.0.1', name);
    }
  },
);

test('DEV-9 first start creates separate migration and runtime roles; the bootstrap password reaches no app', () => {
  const init = readFileSync(
    join(root, 'infra/development/postgres-init.sh'),
    'utf8',
  );
  assert.match(init, /CREATE ROLE game_migrate\b.*NOSUPERUSER/);
  assert.match(init, /CREATE ROLE game_runtime\b.*NOSUPERUSER/);
  assert.match(init, /the three passwords must be distinct/);
  const dir = mkdtempSync(join(work, 'checkout-'));
  setup(dir, {
    context: 'default',
    webPort: '3100',
    apiPort: '3101',
    postgresPort: '15432',
  });
  const read = (file) => readFileSync(join(dir, file), 'utf8');
  const [, bootstrap] = /^POSTGRES_PASSWORD=(.+)$/m.exec(read('.env.postgres'));
  for (const file of ['.env.api', '.env.web', '.env.migrate']) {
    assert.ok(!read(file).includes(bootstrap), file);
  }
});
