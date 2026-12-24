import assert from 'node:assert/strict';
import {
  chmodSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  adminDatabaseUrl,
  createAdminProfile,
} from '../config/admin-profile.mjs';
import { identityPaths } from '../host-identity.mjs';
import {
  AMBIENT,
  ID,
  keysOf,
  mainKeys,
  mutate,
  owned,
  ports,
  project,
  repo,
  run,
  setApiStatus,
  tree,
} from './launcher.fixture.mjs';

test('DEV-8 DEV-14 db and stop use explicit selection, preserve data and verify the selected resource first', async () => {
  const stopped = await run(['stop']);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.match(
    stopped.log,
    new RegExp(
      `^docker context inspect ctx --format \\{\\{\\.Endpoints\\.docker\\.Host\\}\\}\\|\\{\\{\\.Endpoints\\.docker\\.SkipTLSVerify\\}\\}\\n`,
    ),
  );
  assert.match(
    stopped.log,
    new RegExp(`docker --context ctx container inspect --format .* ${ID}\\n`),
  );
  assert.match(
    stopped.log,
    new RegExp(
      `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.compose -f ${tree}/compose\\.yaml stop postgres\\n$`,
    ),
  );
  const started = await run(['db']);
  assert.equal(started.status, 0, started.stderr);
  assert.match(
    started.log,
    new RegExp(
      `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.compose -f ${tree}/compose\\.yaml up -d --wait postgres\\n$`,
    ),
  );
  for (const { log } of [stopped, started]) {
    assert.doesNotMatch(log, / down | rm |-v\b|prune/);
    assert.doesNotMatch(log, /container inspect\n|inspect [^\n]*Env/);
  }
});

test('absent container: db may start the service (volume retained or absent); stop is a no-op', async () => {
  for (const volumes of ['other', `${project}_pgdata`]) {
    const scenario = owned({ ps: '', ls: '', container: 'null', volumes });
    const started = await run(['db'], scenario);
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.log, / up -d --wait postgres\n$/);
  }
  const stopped = await run(
    ['stop'],
    owned({ ps: '', ls: '', container: 'null' }),
  );
  assert.equal(stopped.status, 0);
  assert.doesNotMatch(stopped.log, / compose --project-name /);
});

test('stop does not demand a healthy or running container', async () => {
  const scenario = owned();
  scenario.container.status = 'exited';
  scenario.container.health = null;
  const stopped = await run(['stop'], scenario);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.match(stopped.log, / stop postgres\n$/);
});

const bad = () => ({
  'TCP endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
  'SSH endpoint': { ctxhost: 'ssh://host' },
  'empty endpoint': { ctxhost: '' },
  'relative socket': { ctxhost: 'unix://sock' },
  'unreadable context': { ctxhost: null },
  'daemon error is not absence': { ps: null },
  'name listing error': { ls: null },
  'label-only container': { ls: '' },
  'name-only container': { ps: '' },
  'two containers': { ps: `${ID}\n${'b'.repeat(12)}` },
  'conflicting containers': { ls: 'b'.repeat(12) },
  'volume listing error': { volumes: null },
  'container without volume': { volumes: 'other', volume: 'null' },
  'volume foreign project': mutate((s) => {
    s.volume.labels['com.docker.compose.project'] = 'other';
  }),
  'volume foreign name': mutate((s) => {
    s.volume.name = 'other_pgdata';
  }),
  'foreign working directory': mutate((s) => {
    s.container.labels['com.docker.compose.project.working_dir'] = '/elsewhere';
  }),
  'foreign config file': mutate((s) => {
    s.container.labels['com.docker.compose.project.config_files'] =
      '/elsewhere/compose.yaml';
  }),
  'foreign service': mutate((s) => {
    s.container.labels['com.docker.compose.service'] = 'redis';
  }),
  'one-off container': mutate((s) => {
    s.container.labels['com.docker.compose.oneoff'] = 'True';
  }),
  'second container number': mutate((s) => {
    s.container.labels['com.docker.compose.container-number'] = '2';
  }),
  'wildcard mapping': mutate((s) => {
    s.container.ports['5432/tcp'][0].HostIp = '0.0.0.0';
  }),
  'other host port': mutate((s) => {
    s.container.ports['5432/tcp'][0].HostPort = '9999';
  }),
  'extra mapping': mutate((s) => {
    s.container.ports['6379/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '1' }];
  }),
  'foreign data volume': mutate((s) => {
    s.container.mounts[0].Name = 'other_pgdata';
  }),
  'extra mount': mutate((s) => {
    s.container.mounts.push({ Type: 'bind', Source: '/', Destination: '/x' });
  }),
  'writable init script': mutate((s) => {
    s.container.mounts[1].RW = true;
  }),
  'foreign init script': mutate((s) => {
    s.container.mounts[1].Source = '/elsewhere/postgres-init.sh';
  }),
});

test('foreign, stale, ambiguous or unreadable Docker state is refused without any mutation', async () => {
  for (const [name, patch] of Object.entries(bad())) {
    const scenario = { ...owned(), ...patch };
    for (const action of ['db', 'stop', 'migrate', 'api-start']) {
      const result = await run([action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name .* (up -d|stop) |^pnpm|MIGRATE|API-MAIN/m,
        `${action}: ${name}`,
      );
      assert.doesNotMatch(result.stderr, /ambient|postgresql:\/\//);
    }
  }
});

test('migrate and every API start need the one running healthy owned database on the configured port', async () => {
  for (const patch of [
    mutate((s) => {
      s.container.health = { Status: 'starting' };
    }),
    mutate((s) => {
      s.container.health = null;
    }),
    mutate((s) => {
      s.container.status = 'exited';
    }),
    { port: '127.0.0.1:9999' },
    { ps: '', ls: '', container: 'null' },
  ]) {
    const scenario = { ...owned(), ...patch };
    for (const action of ['migrate', 'api-dev', 'api-start', 'dev']) {
      const result = await run([action], scenario);
      assert.notEqual(result.status, 0, action);
      assert.doesNotMatch(result.log, /^pnpm|MIGRATE|API-MAIN/m);
      assert.match(result.stderr, /PostgreSQL/);
    }
  }
});

test('DEV-10 DEV-12 migrate hands the migrator only the migrator role plus the minimal host variables', async () => {
  const { status, log, stderr } = await run(['migrate']);
  assert.equal(status, 0, log + stderr);
  assert.match(log, /pnpm --filter @offscreen\/db build \[/);
  const keys = mainKeys(log, 'MIGRATE ');
  for (const name of [
    'DATABASE_URL',
    'DB_MIGRATE_EXPECTED_DATABASE',
    'DB_MIGRATE_EXPECTED_ROLE',
  ])
    assert.ok(keys.has(name), name);
  for (const name of [
    ...AMBIENT,
    'BETTER_AUTH_SECRET',
    'DEV_API_TLS_KEY_FILE',
    'SSL_CERT_FILE',
    'GITHUB_CLIENT_SECRET',
    'POSTGRES_PASSWORD',
    'COMPOSE_PROJECT_NAME',
  ])
    assert.ok(!keys.has(name), name);
});

test('DEV-12 api-start admits the API role and identity in a clean child and runs node directly', async () => {
  const { status, log, stderr } = await run(['api-start']);
  assert.equal(status, 0, log + stderr);
  assert.match(log, /API-MAIN cwd=api args=2 /);
  const keys = mainKeys(log, 'API-MAIN');
  for (const name of [
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'API_PORT',
    'DEV_API_TLS_CERT_FILE',
    'DEV_API_TLS_KEY_FILE',
  ])
    assert.ok(keys.has(name), name);
  // The ambient marker, provider/cloud/Docker/Compose values and the Web trust settings never arrive.
  for (const name of [
    ...AMBIENT,
    'NODE_OPTIONS',
    'SSL_CERT_DIR',
    'API_INTERNAL_URL',
    'POSTGRES_PASSWORD',
  ])
    assert.ok(!keys.has(name), name);
  assert.doesNotMatch(log, /pnpm/);
});

const ADMIN_PROFILE = () => join(tree, '.env.admin');

const ADMIN_PASSWORD = 'p'.repeat(43);

function activateAdmin() {
  createAdminProfile(tree, {
    userId: 'local-user',
    designationId: '5a0f7c1e-2b3d-4c5e-8f90-1a2b3c4d5e6f',
    expiresAt: '2026-12-15T10:00:00.000Z',
    databaseUrl: adminDatabaseUrl(tree, ADMIN_PASSWORD),
  });
}

function removeAdmin() {
  for (const name of ['.env.admin', '.env.admin.disabled'])
    rmSync(join(tree, name), { force: true });
}

test('with an active admin profile api-start runs the admin entry with the extra database URL only', async () => {
  const plain = await run(['api-start']);
  assert.match(plain.log, /^API-MAIN /m);
  assert.ok(!mainKeys(plain.log, 'API-MAIN').has('ADMIN_DATABASE_URL'));

  activateAdmin();
  try {
    const admin = await run(['api-start']);
    assert.equal(admin.status, 0, admin.stderr);
    assert.doesNotMatch(admin.log, /API-MAIN/);
    const argv = JSON.stringify([
      '--environment',
      project,
      '--profile',
      ADMIN_PROFILE(),
    ]);
    assert.ok(admin.log.includes(`ADMIN-MAIN argv=${argv} `), admin.log);
    const keys = mainKeys(admin.log, 'ADMIN-MAIN');
    for (const name of ['DATABASE_URL', 'ADMIN_DATABASE_URL', 'NODE_ENV'])
      assert.ok(keys.has(name), name);
    for (const name of [...AMBIENT, 'MODELS_API_KEY', 'POSTGRES_PASSWORD'])
      assert.ok(!keys.has(name), name);
    assert.ok(
      !(admin.log + admin.stdout + admin.stderr).includes(ADMIN_PASSWORD),
    );

    for (const action of ['api-dev', 'migrate', 'web', 'dev']) {
      const other = await run([action]);
      assert.equal(other.status, 0, other.stderr);
      assert.doesNotMatch(other.log, /ADMIN_DATABASE_URL|ADMIN-MAIN/, action);
    }
  } finally {
    removeAdmin();
  }
});

test('a bad admin profile stops the API; a disabled one starts it without admin', async () => {
  for (const [name, arrange] of Object.entries({
    'dangling link': () => symlinkSync('/nonexistent-target', ADMIN_PROFILE()),
    'loose mode': () => {
      activateAdmin();
      chmodSync(ADMIN_PROFILE(), 0o644);
    },
    'another checkout': () =>
      writeFileSync(ADMIN_PROFILE(), 'ADMIN_PROJECT=offscreen-0\n', {
        mode: 0o600,
      }),
    'both files': () => {
      activateAdmin();
      writeFileSync(join(tree, '.env.admin.disabled'), 'x\n', { mode: 0o600 });
    },
  })) {
    arrange();
    try {
      const result = await run(['api-start']);
      assert.notEqual(result.status, 0, name);
      assert.doesNotMatch(result.log, /API-MAIN|ADMIN-MAIN/, name);
      assert.match(result.stderr, /\.env\.admin is invalid/, name);
    } finally {
      removeAdmin();
    }
  }

  activateAdmin();
  try {
    const disabled = await run(['admin', 'disable']);
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(disabled.log, '', 'disable needs no Docker and no build');
    const started = await run(['api-start']);
    assert.match(started.log, /^API-MAIN /m);
    assert.ok(!mainKeys(started.log, 'API-MAIN').has('ADMIN_DATABASE_URL'));
  } finally {
    removeAdmin();
  }
});

test('admin accepts only its two exact forms and setup needs the owned healthy database', async () => {
  for (const args of [
    ['admin'],
    ['admin', 'bogus'],
    ['admin', 'setup'],
    ['admin', 'setup', 'a@example.test', 'x'],
    ['admin', 'disable', 'x'],
  ]) {
    const result = await run(args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
  const unhealthy = await run(
    ['admin', 'setup', 'a@example.test'],
    mutate((s) => {
      s.container.health = { Status: 'starting' };
    }),
  );
  assert.notEqual(unhealthy.status, 0);
  assert.doesNotMatch(unhealthy.log, /^pnpm| exec /m);

  // This temp tree has no database driver, so setup stops right after the build.
  const stopped = await run(['admin', 'setup', 'a@example.test']);
  assert.notEqual(stopped.status, 0);
  assert.match(
    stopped.log,
    /pnpm exec turbo run build --filter=@offscreen\/db --filter=@offscreen\/authn --filter=@offscreen\/admin\.\.\. \[/,
  );
  assert.match(stopped.stderr, /^dev admin: /m);
  assert.doesNotMatch(stopped.log, / exec -T postgres /);
});

test('DEV-22 DEV-24 DEV-25 data admits only its three forms and needs the owned healthy database', async () => {
  for (const args of [
    [],
    ['bogus'],
    ['query'],
    ['query', 'select 1', 'x'],
    ['connect', 'x'],
    ['map', 'x'],
    ['map', '8791', 'x'],
  ]) {
    const result = await run(['data', ...args]);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
  for (const args of [['query', 'select 1'], ['connect'], ['map']]) {
    const result = await run(
      ['data', ...args],
      mutate((s) => {
        s.container.health = { Status: 'starting' };
      }),
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /PostgreSQL/);
    assert.doesNotMatch(result.log, / exec | run /);
  }
});

test('DEV-22 DEV-23 query passes the one statement to psql as the read-only login', async () => {
  const statement = "select 'a b' from story; \\d story";
  const { status, log, stderr } = await run(['data', 'query', statement]);
  assert.equal(status, 0, stderr);
  assert.ok(
    log.endsWith(
      ` exec -T --user nobody postgres psql -X -v ON_ERROR_STOP=1 -P pager=off -U game_viewer -d game -c ${statement}\n`,
    ),
    log,
  );
});

test('DEV-25 connect says where the password is and shows it nowhere', async () => {
  const { status, stdout, stderr, log } = await run(['data', 'connect']);
  assert.equal(status, 0, stderr);
  const file = join(tree, '.offscreen-dev-runtime/data/viewer-password');
  const password = readFileSync(file, 'utf8').trim();
  assert.match(password, /^[0-9a-f]{32}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  for (const part of ['127.0.0.1', ports.pg, 'game', 'game_viewer', file])
    assert.ok(stdout.includes(part), part);
  assert.ok(!`${stdout}${stderr}${log}`.includes(password));
  await run(['data', 'connect']);
  assert.equal(readFileSync(file, 'utf8').trim(), password);
});

test('api-dev checks the database and identity first, then watches the API without role secrets', async () => {
  const { status, log, stderr } = await run(['api-dev']);
  assert.equal(status, 0, log + stderr);
  assert.match(
    log,
    /^turbo watch serve --continue=always --filter=@offscreen\/api \[/m,
  );
  const keys = keysOf(log, 'turbo watch');
  for (const name of [
    ...AMBIENT,
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'DEV_API_TLS_KEY_FILE',
    'DEV_API_TLS_CERT_FILE',
    'SSL_CERT_FILE',
  ])
    assert.ok(!keys.has(name), name);
  // A missing identity file is refused before anything is watched.
  const paths = identityPaths(tree);
  const hidden = `${paths.key}.hidden`;
  renameSync(paths.key, hidden);
  try {
    const refused = await run(['api-dev']);
    assert.notEqual(refused.status, 0);
    assert.doesNotMatch(refused.log, /^turbo/m);
  } finally {
    renameSync(hidden, paths.key);
  }
});

test('check-db passes only for the healthy owned database', async () => {
  const healthy = await run(['check-db']);
  assert.equal(healthy.status, 0, healthy.log + healthy.stderr);
  const starting = await run(
    ['check-db'],
    mutate((s) => {
      s.container.health = { Status: 'starting' };
    }),
  );
  assert.notEqual(starting.status, 0);
});

test('play worker refuses before starting anything when the database is not healthy', async () => {
  const { status, stderr, log } = await run(
    ['play', 'worker'],
    mutate((s) => {
      s.container.health = { Status: 'starting' };
    }),
  );
  assert.notEqual(status, 0);
  assert.match(stderr, /not this checkout's running healthy container/);
  assert.doesNotMatch(log, / exec /);
});

test('DEV-12 DEV-13 web admits only its role after authenticated API readiness and starts Next directly', async () => {
  setApiStatus(200);
  const { status, log, stderr } = await run(['web']);
  assert.equal(status, 0, log + stderr);
  assert.match(
    log,
    new RegExp(
      `^pnpm exec next dev --hostname 127\\.0\\.0\\.1 --port ${ports.web} \\[`,
    ),
  );
  assert.doesNotMatch(log, /docker/, 'standalone Web needs no database');
  const keys = keysOf(log, 'pnpm exec next');
  for (const name of [
    'PORT',
    'API_INTERNAL_URL',
    'NODE_OPTIONS',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
  ])
    assert.ok(keys.has(name), name);
  for (const name of [
    ...AMBIENT,
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'DEV_API_TLS_KEY_FILE',
    'DEV_API_TLS_CERT_FILE',
    'GITHUB_CLIENT_SECRET',
  ])
    assert.ok(!keys.has(name), name);
});

test('web refuses an API that is not the ready owned one, without Next or port hopping', async () => {
  setApiStatus(500);
  try {
    const refused = await run(['web']);
    assert.notEqual(refused.status, 0);
    assert.doesNotMatch(refused.log, /^pnpm/m);
    assert.match(refused.stderr, /not ready/);
  } finally {
    setApiStatus(200);
  }
});

test('web refuses app-local dotenv files by path existence, including symlinks', async () => {
  for (const name of [
    '.env',
    '.env.local',
    '.env.development',
    '.env.development.local',
  ]) {
    const path = join(tree, 'apps/web', name);
    for (const link of [false, true]) {
      if (link) symlinkSync('/nonexistent-target', path);
      else writeFileSync(path, '');
      try {
        const refused = await run(['web']);
        assert.notEqual(refused.status, 0, `${name} link=${link}`);
        assert.doesNotMatch(refused.log, /^pnpm/m);
        assert.match(refused.stderr, new RegExp(name.replaceAll('.', '\\.')));
      } finally {
        rmSync(path, { force: true });
      }
    }
  }
});

test('DEV-12 dev checks the database, then hands the watch loop to turbo without credentials', async () => {
  const { status, log, stderr } = await run(['dev']);
  assert.equal(status, 0, log + stderr);
  assert.match(
    log,
    /^turbo watch serve --continue=always --filter=@offscreen\/api --filter=@offscreen\/web \[/m,
  );
  const keys = keysOf(log, 'turbo watch');
  for (const name of [
    ...AMBIENT,
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'DEV_API_TLS_KEY_FILE',
    'SSL_CERT_FILE',
  ])
    assert.ok(!keys.has(name), name);
});

test('setup and host-identity forward only their exact arity; unknown actions and extra arguments are refused', async () => {
  for (const args of [
    ['bogus'],
    [],
    ['exec', 'true'],
    ['db', 'extra'],
    ['stop', '-v'],
    ['migrate', 'x'],
    ['dev', 'x'],
    ['dev-scripted', 'x'],
    ['api-dev', 'x'],
    ['api-start', 'x'],
    ['api-watch', 'x'],
    ['check-db', 'x'],
    ['web', 'x'],
    ['host-identity', 'x'],
    ['setup', 'ctx', '3100', '15432'],
    ['setup', 'ctx', '1', '2', '3', '4'],
  ]) {
    const result = await run(args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
  // setup refuses to overwrite the existing checkout configuration, and forwards four arguments.
  const again = await run(['setup', 'ctx', '4000', '4001', '4002']);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  const upgrade = await run(['host-identity']);
  assert.notEqual(upgrade.status, 0);
  assert.doesNotMatch(upgrade.stderr, /ambient|postgresql:\/\//);
});

test('package manifests route supported host paths through the public launcher once', () => {
  const api = JSON.parse(
    readFileSync(join(repo, 'apps/api/package.json'), 'utf8'),
  );
  const web = JSON.parse(
    readFileSync(join(repo, 'apps/web/package.json'), 'utf8'),
  );
  assert.equal(api.scripts.dev, 'bash ../../scripts/dev.sh api-dev');
  assert.equal(api.scripts.serve, 'bash ../../scripts/dev.sh api-watch');
  assert.equal(api.scripts.start, 'bash ../../scripts/dev.sh api-start');
  assert.equal(web.scripts.dev, 'bash ../../scripts/dev.sh web');
  assert.equal(web.scripts.serve, 'bash ../../scripts/dev.sh web');
  // The Worker's only launch route is the one that admits its database and services.
  const worker = JSON.parse(
    readFileSync(join(repo, 'apps/worker/package.json'), 'utf8'),
  );
  assert.equal(worker.scripts.serve, 'bash ../../scripts/dev.sh play worker');
  assert.equal(web.scripts.build, 'next build');
});

test('missing configuration and a bad sentinel are refused without side effects', async () => {
  const web = join(tree, '.env.web');
  const original = readFileSync(web);
  writeFileSync(web, 'PORT=1\n', { mode: 0o600 });
  const refused = await run(['web']).finally(() =>
    writeFileSync(web, original),
  );
  assert.notEqual(refused.status, 0);
  assert.equal(refused.log, '');
  assert.doesNotMatch(refused.stderr, /ambient|PORT=1/);
});
