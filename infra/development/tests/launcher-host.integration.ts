// The launcher's commands for PostgreSQL and the host applications.
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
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
  expireIdentity,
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
    /DOCKER_CONTEXT in \.env\.compose names an engine that is not this computer's/,
  ],
  [
    'an unreadable Docker',
    'db',
    ({ postgres }) => {
      postgres.byLabel = null;
    },
    /Docker does not answer/,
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
  const folder = join(launcher.tree, 'tools/db-migrations/migrations');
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
  await launcher.refuses(['api-start'], /\.env\.admin must be a readable/);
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

test('DEV-68 statements renews the login and asks the one query as that login', async () => {
  const launcher = await createLauncher();
  const { log } = await launcher.succeeds(['data', 'statements']);
  assert.match(log, / exec -T postgres psql [^\n]* -U postgres -d game\n/);
  assert.match(
    log,
    / exec -T --user nobody postgres psql [^\n]* -U game_viewer -d game -c [\s\S]*statements\.pg_stat_statements/,
  );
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

const SILENT =
  /^dev: Docker does not answer\. Start Docker Desktop \(on Linux: sudo systemctl start docker\), wait until 'docker ps' works, then run the command again\.$/m;

/** The commands that stop at the first refusal where Docker is needed. */
const NEEDS_DOCKER: readonly (readonly string[])[] = [
  ['db'],
  ['stop'],
  ['dev'],
  ['api-dev'],
  ['api-start'],
  ['migrate'],
  ['data', 'query', 'select 1'],
  ['service', 'redis', 'ps'],
  ['service', 'observability', 'ps'],
  ['service', 'phoenix', 'ps'],
];

/** Docker Desktop on its own pipe, the other kind of engine that the launcher takes. */
function desktopContext(launcher: Launcher): Change {
  launcher.write(
    '.env.compose',
    launcher
      .read('.env.compose')
      .replace('DOCKER_CONTEXT=ctx', 'DOCKER_CONTEXT=desktop-linux'),
  );
  return (state) => {
    state.engine = 'npipe:////./pipe/dockerDesktopLinuxEngine';
    state.stopped = true;
  };
}

test.each(['a unix socket', "Docker Desktop's pipe"])(
  'DEV-62 a stopped Docker is named by each command that needs it, never a wrong context: %s',
  async (engine) => {
    const launcher = await createLauncher();
    launcher.setup('redis', 'observability', 'phoenix');
    const docker: Change =
      engine === 'a unix socket'
        ? (state) => {
            state.stopped = true;
          }
        : desktopContext(launcher);
    for (const args of NEEDS_DOCKER) {
      const { stderr } = await launcher.refuses(args, SILENT, { docker });
      assert.doesNotMatch(stderr, /context|not confirmed/i, args.join(' '));
    }
  },
);

test('DEV-62 where there is no docker command, that is what is said', async () => {
  const launcher = await createLauncher();
  // Every program of the machine but docker.
  const tools = join(launcher.tree, 'every-tool');
  mkdirSync(tools);
  for (const name of readdirSync('/usr/bin')) {
    if (!name.startsWith('docker')) {
      symlinkSync(join('/usr/bin', name), join(tools, name));
    }
  }
  rmSync(join(launcher.bin, 'docker'));
  await launcher.refuses(
    ['db'],
    /^dev: the docker command was not found\. Start Docker Desktop, or install Docker, then run the command again\.$/m,
    {
      env: {
        PATH: `${launcher.bin}:${dirname(process.execPath)}:${tools}`,
      },
    },
  );
});

test('DEV-63 a context that cannot be read is named by its setting, not by its value', async () => {
  const launcher = await createLauncher();
  const { stderr } = await launcher.refuses(
    ['db'],
    /^dev: Docker has no readable context under the name in DOCKER_CONTEXT of \.env\.compose; list them with: docker context ls$/m,
    {
      docker: (state) => {
        state.engine = null;
      },
    },
  );
  assert.doesNotMatch(stderr, /'ctx'/);
});

const MARKER = 'planted-marker-7f3a';

/** The same marker in the caller's environment, under the names a role would carry. */
const PLANTED = {
  DATABASE_URL: MARKER,
  WEB_PORT: MARKER,
  DOCKER_CONTEXT: MARKER,
  MARKED: MARKER,
};

/** Puts the marker in the place of one setting's value. */
function plant(launcher: Launcher, file: string, key: string): void {
  launcher.write(
    file,
    launcher
      .read(file)
      .replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${MARKER}`),
  );
}

test('DEV-63 a faulty base setting is named by every command, and its value by none', async () => {
  const launcher = await createLauncher();
  await launcher.serveApi();
  launcher.setup('redis', 'observability', 'phoenix');
  plant(launcher, '.env.compose', 'WEB_PORT');
  const why =
    /^dev: configuration for '\w+' is not in order: \.env\.compose: WEB_PORT must be an exact decimal port from 1024 to 65535$/m;
  for (const args of [...NEEDS_DOCKER, ['web'], ['check-db']]) {
    const { stderr, stdout } = await launcher.refuses(args, why, {
      env: PLANTED,
    });
    assert.ok(!`${stdout}${stderr}`.includes(MARKER), args.join(' '));
    assert.doesNotMatch(stderr, /dev:setup/, args.join(' '));
  }
});

test.each<[string, string, string]>([
  ['.env.api', 'DATABASE_URL', 'dev'],
  ['.env.api', 'DATABASE_URL', 'api-dev'],
  ['.env.api', 'DATABASE_URL', 'api-start'],
  ['.env.web', 'API_INTERNAL_URL', 'dev'],
  ['.env.web', 'API_INTERNAL_URL', 'web'],
  ['.env.migrate', 'DATABASE_URL', 'migrate'],
])(
  'DEV-63 DEV-12 a faulty setting of an application stops its command before it starts anything: %s %s %s',
  async (file, key, action) => {
    const launcher = await createLauncher();
    await launcher.serveApi();
    plant(launcher, file, key);
    const { stderr, stdout } = await launcher.refuses(
      [action],
      new RegExp(
        `^dev: configuration for '\\w+' is not in order: \\${file}: ${key} does not match this checkout$`,
        'm',
      ),
      { env: PLANTED },
    );
    assert.ok(!`${stdout}${stderr}`.includes(MARKER));
  },
);

test('DEV-12 dev starts nothing where a setting of the story Worker is not in order', async () => {
  const launcher = await createLauncher();
  launcher.setupPlay();
  launcher.write('.env.play.provider', `OTHER=${MARKER}\n`);
  const { stderr } = await launcher.refuses(['dev'], /\.env\.play\.provider/);
  assert.ok(!stderr.includes(MARKER));
});

test('DEV-63 a file that others can read is named with the command that sets its rights', async () => {
  const launcher = await createLauncher();
  chmodSync(join(launcher.tree, '.env.api'), 0o644);
  await launcher.refuses(
    ['api-start'],
    /\.env\.api must not be readable by group or others; run: chmod 600 \.env\.api$/m,
  );
});

test('DEV-63 dev:setup is advised only where nothing was set up', async () => {
  const launcher = await createLauncher();
  rmSync(join(launcher.tree, '.env.compose'));
  await launcher.refuses(
    ['db'],
    /^dev: configuration for 'compose' is not in order: \.env\.compose is missing$/m,
  );
  for (const name of [
    '.env.postgres',
    '.env.api',
    '.env.migrate',
    '.env.web',
  ]) {
    rmSync(join(launcher.tree, name));
  }
  rmSync(join(launcher.tree, '.offscreen-dev-runtime'), { recursive: true });
  await launcher.refuses(
    ['db'],
    /^dev: this checkout is not set up \(\.env\.compose is missing\); run: pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>$/m,
  );
});

test.each([['dev'], ['api-dev'], ['api-start'], ['web']])(
  'DEV-64 an expired certificate is said, with the command that renews it, and nothing starts: %s',
  async (action) => {
    const launcher = await createLauncher();
    expireIdentity(launcher.tree);
    await launcher.refuses(
      [action],
      /the API's certificate has expired; run: bash scripts\/dev\.sh host-identity, then start pnpm dev again$/m,
    );
  },
);

test('DEV-65 host-identity renews the expired certificate, after which the applications start', async () => {
  const launcher = await createLauncher();
  const expired = expireIdentity(launcher.tree);
  const env = launcher.read('.env.api');
  const { stdout } = await launcher.succeeds(['host-identity']);
  assert.match(
    stdout,
    /Replaced the certificate and key of project offscreen-/,
  );
  assert.notEqual(
    launcher.read('.offscreen-dev-runtime/host-tls/cert.pem'),
    expired,
  );
  assert.equal(launcher.read('.env.api'), env);
  await launcher.succeeds(['api-start']);
});

test("DEV-62 a docker command that does not work, as WSL's stand-in while Docker Desktop is stopped, is a silent Docker", async () => {
  const launcher = await createLauncher();
  launcher.stub(
    'docker',
    'echo "The command \'docker\' could not be found in this WSL 2 distro." >&2\nexit 1',
  );
  const { stderr } = await launcher.refuses(['db'], SILENT);
  assert.doesNotMatch(stderr, /context/i);
});

test('DEV-12 dev starts nothing where the Admin profile is not in order', async () => {
  const launcher = await createLauncher();
  activateAdmin(launcher);
  chmodSync(join(launcher.tree, '.env.admin'), 0o644);
  await launcher.refuses(['dev'], /\.env\.admin must not be readable/);
});
