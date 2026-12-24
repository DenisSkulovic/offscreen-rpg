import assert from 'node:assert/strict';
import {
  chmodSync,
  readFileSync,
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

// One state for each guard of resource_state; the Redis and Temporal launcher tests hold the others.
test('a foreign engine, container, volume or script, or an unreadable Docker, is refused without any mutation', async () => {
  for (const [action, patch, why] of [
    ['db', { ctxhost: 'tcp://127.0.0.1:2375' }, /local unix socket/],
    ['db', { ps: null }, /Docker is not reachable/],
    [
      'stop',
      mutate((s) => {
        s.container.labels['com.docker.compose.project.working_dir'] =
          '/elsewhere';
      }),
      /not owned by this checkout \(label /,
    ],
    [
      'migrate',
      mutate((s) => {
        s.container.mounts[0].Name = 'other_pgdata';
      }),
      /not owned by this checkout \(mount \/var/,
    ],
    [
      'api-start',
      mutate((s) => {
        s.container.mounts[1].Source = '/elsewhere/postgres-init.sh';
      }),
      /not owned by this checkout \(mount source/,
    ],
  ]) {
    const result = await run([action], { ...owned(), ...patch });
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, why);
    assert.doesNotMatch(
      result.log,
      / compose --project-name .* (up -d|stop) |^pnpm|MIGRATE|API-MAIN/m,
      action,
    );
    assert.doesNotMatch(result.stderr, /ambient|postgresql:\/\//);
  }
});

test('migrate and every API start need the one running healthy owned database on the configured port', async () => {
  for (const [action, patch] of [
    [
      'migrate',
      mutate((s) => {
        s.container.health = { Status: 'starting' };
      }),
    ],
    [
      'api-start',
      mutate((s) => {
        s.container.status = 'exited';
      }),
    ],
    ['api-dev', { port: '127.0.0.1:9999' }],
    ['dev', { ps: '', ls: '', container: 'null' }],
  ]) {
    const result = await run([action], { ...owned(), ...patch });
    assert.notEqual(result.status, 0, action);
    assert.doesNotMatch(result.log, /^pnpm|^turbo|MIGRATE|API-MAIN/m);
    assert.match(result.stderr, /PostgreSQL/);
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
  const development = JSON.parse(
    readFileSync(join(repo, 'infra/development/package.json'), 'utf8'),
  );
  assert.equal(
    development.scripts?.serve,
    'bash ../../scripts/dev.sh stripe-forward',
  );
  assert.equal(web.scripts.build, 'next build');
});
