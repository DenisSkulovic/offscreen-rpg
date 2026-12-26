// The launcher's commands for PostgreSQL and the host applications.
import assert from 'node:assert/strict';
import { statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'vitest';
import {
  adminDatabaseUrl,
  createAdminProfile,
} from '../config/admin-profile.ts';
import { DATABASE_PORT, ID } from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import {
  AMBIENT,
  assertNames,
  createLauncher,
  environmentOf,
} from './launcher.fixture.ts';
import type { Launcher } from './launcher.fixture.ts';

type Change = (state: DockerState) => void;

test.each([
  ['db', 'up -d --wait postgres'],
  ['stop', 'stop postgres'],
])(
  'DEV-8 DEV-14 db and stop use explicit selection, preserve data and verify the selected resource first: %s',
  async (action, verb) => {
    const launcher = await createLauncher();
    const { log } = await launcher.succeeds([action]);
    const { tree, project } = launcher;
    const calls = log.trim().split('\n');
    assert.match(calls[0] ?? '', /^docker context inspect ctx /);
    assert.ok(
      calls.some(
        (call) =>
          call.startsWith('docker --context ctx container inspect ') &&
          call.endsWith(` ${ID.postgres}`),
      ),
    );
    // The last call, and the only one that changes anything.
    assert.deepEqual(
      calls.filter((call) => call.includes(' compose ')),
      [
        `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/.env.compose -f ${tree}/compose.yaml ${verb}`,
      ],
    );
    assert.match(calls.at(-1) ?? '', / compose /);
    // Docker is never asked for a container's environment, which holds the passwords.
    assert.doesNotMatch(log, /container inspect\n|inspect [^\n]*Env/);
  },
);

// One state for each guard of resource_state; the Redis and Temporal launcher tests hold the others.
test.each<[string, string, Change, RegExp]>([
  [
    'a foreign engine',
    'db',
    (state) => {
      state.engine = 'tcp://127.0.0.1:2375';
    },
    /local unix socket/,
  ],
  [
    'an unreadable Docker',
    'db',
    ({ postgres }) => {
      postgres.byLabel = null;
    },
    /Docker is not reachable/,
  ],
  [
    'a container of another checkout',
    'stop',
    ({ postgres }) => {
      postgres.container.labels['com.docker.compose.project.working_dir'] =
        '/elsewhere';
    },
    /not owned by this checkout \(label /,
  ],
  [
    'another volume',
    'migrate',
    ({ postgres }) => {
      Object.assign(postgres.container.mounts[0] ?? {}, {
        Name: 'other_pgdata',
      });
    },
    /not owned by this checkout \(mount \/var/,
  ],
  [
    'another first-start script',
    'api-start',
    ({ postgres }) => {
      Object.assign(postgres.container.mounts[1] ?? {}, {
        Source: '/elsewhere/postgres-init.sh',
      });
    },
    /not owned by this checkout \(mount source/,
  ],
])(
  'DEV-8 a foreign engine, container, volume or script, or an unreadable Docker, is refused without any mutation: %s, %s',
  async (_, action, docker, why) => {
    const launcher = await createLauncher();
    await launcher.refuses([action], why, { docker });
  },
);

test.each<[string, string, Change]>([
  [
    'not healthy yet',
    'migrate',
    ({ postgres }) => {
      postgres.container.health.Status = 'starting';
    },
  ],
  [
    'stopped',
    'api-start',
    ({ postgres }) => {
      postgres.container.status = 'exited';
    },
  ],
  [
    'on another port',
    'api-dev',
    (state) => {
      state.databaseAddress = '127.0.0.1:9999';
    },
  ],
  [
    'not there',
    'dev',
    ({ postgres }) => {
      postgres.byLabel = '';
      postgres.byName = '';
    },
  ],
])(
  'DEV-12 migrate and every API start need the one running healthy owned database on the configured port: %s, %s',
  async (_, action, docker) => {
    const launcher = await createLauncher();
    await launcher.refuses([action], /PostgreSQL/, { docker });
  },
);

test('DEV-10 DEV-42 migrate hands the migrator only the migrator role plus the minimal host variables', async () => {
  const launcher = await createLauncher();
  const { log } = await launcher.succeeds(['migrate']);
  assert.match(log, /pnpm --filter @offscreen\/db build \[/);
  const folder = join(launcher.tree, 'packages/foundation/db/migrations');
  assert.ok(log.includes(`argv=${JSON.stringify([folder])} `), log);
  assertNames(
    environmentOf(log, 'MIGRATE '),
    [
      'DATABASE_URL',
      'DB_MIGRATE_EXPECTED_DATABASE',
      'DB_MIGRATE_EXPECTED_ROLE',
    ],
    [
      ...AMBIENT,
      'BETTER_AUTH_SECRET',
      'DEV_API_TLS_KEY_FILE',
      'SSL_CERT_FILE',
      'GITHUB_CLIENT_SECRET',
      'POSTGRES_PASSWORD',
      'COMPOSE_PROJECT_NAME',
    ],
  );
});

test('DEV-42 api-start admits the API role and identity in a clean child and runs node directly', async () => {
  const launcher = await createLauncher();
  const { log } = await launcher.succeeds(['api-start']);
  assert.match(log, /^API-MAIN cwd=api argv=\[\] /m);
  assert.doesNotMatch(log, /pnpm/);
  assertNames(
    environmentOf(log, 'API-MAIN'),
    [
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'API_PORT',
      'DEV_API_TLS_CERT_FILE',
      'DEV_API_TLS_KEY_FILE',
    ],
    [
      ...AMBIENT,
      'NODE_OPTIONS',
      'SSL_CERT_DIR',
      'API_INTERNAL_URL',
      'POSTGRES_PASSWORD',
      'ADMIN_DATABASE_URL',
    ],
  );
});

const ADMIN_PASSWORD = 'p'.repeat(43);

const activateAdmin = ({ tree }: Launcher) => {
  createAdminProfile(tree, {
    userId: 'local-user',
    designationId: '5a0f7c1e-2b3d-4c5e-8f90-1a2b3c4d5e6f',
    expiresAt: '2026-12-15T10:00:00.000Z',
    databaseUrl: adminDatabaseUrl(tree, ADMIN_PASSWORD),
  });
};

describe('DEV-42 with an active admin profile', () => {
  test('api-start runs the admin entry with the extra database URL only', async () => {
    const launcher = await createLauncher();
    activateAdmin(launcher);
    const { log, stdout, stderr } = await launcher.succeeds(['api-start']);
    assert.doesNotMatch(log, /API-MAIN/);
    const argv = JSON.stringify([
      '--environment',
      launcher.project,
      '--profile',
      join(launcher.tree, '.env.admin'),
    ]);
    assert.ok(log.includes(`ADMIN-MAIN cwd=api argv=${argv} `), log);
    assertNames(
      environmentOf(log, 'ADMIN-MAIN'),
      ['DATABASE_URL', 'ADMIN_DATABASE_URL', 'NODE_ENV'],
      [...AMBIENT, 'MODELS_API_KEY', 'POSTGRES_PASSWORD'],
    );
    assert.ok(!`${log}${stdout}${stderr}`.includes(ADMIN_PASSWORD));
  });

  test.each(['api-dev', 'migrate', 'web', 'dev'])(
    '%s gets nothing of it',
    async (action) => {
      const launcher = await createLauncher();
      activateAdmin(launcher);
      await launcher.serveApi();
      const { log } = await launcher.succeeds([action]);
      assert.doesNotMatch(log, /ADMIN_DATABASE_URL|ADMIN-MAIN/);
    },
  );
});

// config-admin.integration.ts proves which profiles are bad.
test('a bad admin profile stops the API', async () => {
  const launcher = await createLauncher();
  symlinkSync('/nonexistent-target', join(launcher.tree, '.env.admin'));
  await launcher.refuses(['api-start'], /\.env\.admin is invalid/);
});

test('a disabled admin profile starts the API without admin', async () => {
  const launcher = await createLauncher();
  activateAdmin(launcher);
  const disabled = await launcher.succeeds(['admin', 'disable']);
  assert.equal(disabled.log, '', 'disable needs no Docker and no build');
  const { log } = await launcher.succeeds(['api-start']);
  assertNames(environmentOf(log, 'API-MAIN'), [], ['ADMIN_DATABASE_URL']);
});

test('DEV-22 DEV-23 query passes the one statement to psql as the read-only login', async () => {
  const launcher = await createLauncher();
  const statement = "select 'a b' from story; \\d story";
  const { log } = await launcher.succeeds(['data', 'query', statement]);
  assert.ok(
    log.endsWith(
      ` exec -T --user nobody postgres psql -X -v ON_ERROR_STOP=1 -P pager=off -U game_viewer -d game -c ${statement}\n`,
    ),
    log,
  );
});

test('DEV-25 connect says where the password is, shows it nowhere and keeps it', async () => {
  const launcher = await createLauncher();
  const { stdout, stderr, log } = await launcher.succeeds(['data', 'connect']);
  const name = '.offscreen-dev-runtime/data/viewer-password';
  const file = join(launcher.tree, name);
  const password = launcher.read(name).trim();
  assert.match(password, /^[0-9a-f]{32}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  for (const part of [
    '127.0.0.1',
    DATABASE_PORT,
    'game',
    'game_viewer',
    file,
  ]) {
    assert.ok(stdout.includes(part), part);
  }
  assert.ok(!`${stdout}${stderr}${log}`.includes(password));
  await launcher.succeeds(['data', 'connect']);
  assert.equal(launcher.read(name).trim(), password);
});

test('DEV-13 DEV-42 web admits only its role after authenticated API readiness and starts Next directly', async () => {
  const launcher = await createLauncher();
  await launcher.serveApi();
  const { log } = await launcher.succeeds(['web']);
  // Its first and only call: standalone Web needs no database.
  assert.match(
    log,
    /^pnpm exec next dev --hostname 127\.0\.0\.1 --port 3100 \[[^\n]*\]\n$/,
  );
  assertNames(
    environmentOf(log, 'pnpm exec next'),
    [
      'PORT',
      'API_INTERNAL_URL',
      'NODE_OPTIONS',
      'SSL_CERT_FILE',
      'SSL_CERT_DIR',
    ],
    [
      ...AMBIENT,
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'DEV_API_TLS_KEY_FILE',
      'DEV_API_TLS_CERT_FILE',
      'GITHUB_CLIENT_SECRET',
    ],
  );
});

test.each([
  ['.env', 'file'],
  ['.env.local', 'link'],
  ['.env.development', 'file'],
  ['.env.development.local', 'link'],
])(
  'web refuses app-local dotenv files by path existence, including symlinks: %s, a %s',
  async (name, kind) => {
    const launcher = await createLauncher();
    await launcher.serveApi();
    if (kind === 'link') {
      symlinkSync('/nonexistent-target', join(launcher.tree, 'apps/web', name));
    } else {
      launcher.write(join('apps/web', name), '');
    }
    await launcher.refuses(
      ['web'],
      new RegExp(`${name.replaceAll('.', '\\.')}\\b`),
    );
  },
);

test('DEV-12 DEV-42 dev checks the database, then hands the watch loop to turbo without credentials', async () => {
  const launcher = await createLauncher();
  const { log } = await launcher.succeeds(['dev']);
  assert.match(
    log,
    /^turbo watch serve --continue=always --filter=@offscreen\/api --filter=@offscreen\/web \[/m,
  );
  assertNames(
    environmentOf(log, 'turbo watch'),
    [],
    [
      ...AMBIENT,
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'DEV_API_TLS_KEY_FILE',
      'SSL_CERT_FILE',
    ],
  );
});

// The one test of each command run from its inner script, which the public launcher normally cleans for.
test.each(['dev.sh', 'dev-actions.sh'] as const)(
  'DEV-45 inherited inspection settings reach neither the API nor Web: %s',
  async (script) => {
    const launcher = await createLauncher();
    await launcher.serveApi();
    const names = [
      'DEV_INSPECTORS',
      'PREVIEW_REDIS_URL',
      'PREVIEW_SUBSCRIBER_REDIS_URL',
      'OFFSCREEN_DEV_WORKBENCH',
    ];
    const env = Object.fromEntries(names.map((name) => [name, '1']));
    const api = await launcher.succeeds(['api-start'], { env, script });
    const web = await launcher.succeeds(['web'], { env, script });
    assertNames(
      environmentOf(api.log, 'API-MAIN'),
      [],
      ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL'],
    );
    assertNames(
      environmentOf(web.log, 'pnpm exec next'),
      [],
      ['OFFSCREEN_DEV_WORKBENCH'],
    );
  },
);

test('DEV-42 the tool that publishes storytellers receives the database address and no other secret of the API', async () => {
  const launcher = await createLauncher();
  launcher.setupPlay();
  const stripe = ['SECRET_KEY', 'WEBHOOK_SECRET', 'MEMBERSHIP_PRICE_ID'];
  launcher.write(
    '.env.api',
    `${launcher.read('.env.api')}${stripe.map((name) => `STRIPE_${name}=\n`).join('')}`,
  );
  const { log } = await launcher.succeeds(['play', 'prepare', '19533']);
  assert.deepEqual(
    [...environmentOf(log, 'PUBLISH-MAIN')],
    ['DATABASE_URL', 'HOME', 'PATH'],
  );
});
