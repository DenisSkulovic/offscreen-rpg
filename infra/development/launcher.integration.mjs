// scripts/dev.sh and scripts/dev-actions.sh against stub docker/pnpm executables: records exact argv and
// the environment key NAMES each child sees (never values, except the Worker's non-secret
// OTEL_SDK_DISABLED switch). No daemon, no package manager, no real credentials; the "API" is a synthetic loopback HTTPS server using this fixture's own host identity.
import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createTcp } from 'node:net';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  adminDatabaseUrl,
  createAdminProfile,
  setupHost,
  setupPlay,
  setupService,
} from './config.mjs';
import { identityPaths } from './host-identity.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const ID = 'a'.repeat(12);
let tree;
let bin;
let receipts;
let composeEnv;
let redisPort;
let project;
let ports;
let apiStatus = 200;
let apiServer;

function stub(name, body) {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

// The kernel may hand a closed ephemeral port out again, so one run never reuses a port: a repeat
// would collide with the port files an earlier test left in the shared tree.
const issuedPorts = new Set();

function freePort() {
  return new Promise((resolve) => {
    const probe = createTcp();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => {
        if (issuedPorts.has(port)) return resolve(freePort());
        issuedPorts.add(port);
        resolve(String(port));
      });
    });
  });
}

before(async () => {
  tree = realpathSync(mkdtempSync(join(tmpdir(), 'offscreen-dev-launcher-')));
  bin = join(tree, 'bin');
  receipts = join(bin, 'receipts.log');
  composeEnv = join(bin, 'compose-env.log');
  mkdirSync(bin);
  mkdirSync(join(tree, 'scripts'));
  mkdirSync(join(tree, 'infra/development'), { recursive: true });
  mkdirSync(join(tree, 'apps/api/dist/src'), { recursive: true });
  mkdirSync(join(tree, 'apps/web'), { recursive: true });
  mkdirSync(join(tree, 'packages/foundation/db/dist/src/migrations'), {
    recursive: true,
  });
  for (const file of [
    'scripts/dev.sh',
    'scripts/dev-actions.sh',
    'infra/development/admin-setup.mjs',
    'infra/development/config.mjs',
    'infra/development/scripted-route.json',
    'infra/development/observability-query.mjs',
    'infra/development/data-viewer.sql',
    'infra/development/host-identity.mjs',
    'infra/development/docker-identity.mjs',
    'compose.phoenix.yaml',
  ])
    copyFileSync(join(repo, file), join(tree, file));
  installStandIns();
  writeFileSync(join(tree, 'compose.yaml'), 'services: {}\n');
  // The "applications" report which environment variable names they received.
  const names = `Object.keys(process.env).sort().join(',')`;
  writeFileSync(
    join(tree, 'packages/foundation/db/dist/src/migrations/migrate.entry.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'MIGRATE ' + ${names} + '\\n');`,
  );
  // No release `main.js` here: a launcher that started it would fail every API test.
  writeFileSync(
    join(tree, 'apps/api/dist/src/dev-main.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'API-MAIN cwd=' + require('node:path').basename(process.cwd()) + ' args=' + process.argv.length + ' ' + ${names} + '\\n');`,
  );
  writeFileSync(
    join(tree, 'apps/api/dist/src/admin-dev-main.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'ADMIN-MAIN argv=' + JSON.stringify(process.argv.slice(2)) + ' ' + ${names} + '\\n');`,
  );
  ports = { web: await freePort(), api: await freePort(), pg: '15432' };
  setupHost(tree, {
    context: 'ctx',
    webPort: ports.web,
    apiPort: ports.api,
    postgresPort: ports.pg,
  });
  project = readFileSync(join(tree, '.env.compose'), 'utf8').match(
    /COMPOSE_PROJECT_NAME=(\S+)/,
  )[1];
  const paths = identityPaths(tree);
  apiServer = createServer(
    { cert: readFileSync(paths.cert), key: readFileSync(paths.key) },
    (req, res) => {
      res.statusCode = req.url === '/healthz/ready' ? apiStatus : 404;
      res.end();
    },
  );
  await new Promise((resolve) =>
    apiServer.listen(Number(ports.api), '127.0.0.1', resolve),
  );
  stub(
    'docker',
    `dir="$(dirname "$0")"
echo "docker $*" >> "$dir/receipts.log"
case " $* " in *" compose "*)
  env | cut -d= -f1 | sort | paste -sd, - >> "$dir/compose-env.log"
  echo "\${WSLENV-unset}" >> "$dir/wslenv.log" ;;
esac
emit() { [ -f "$dir/$1" ] || exit 1; cat "$dir/$1"; }
if [ -f "$dir/dockerfail" ]; then case " $* " in *" $(cat "$dir/dockerfail") "*) exit 1 ;; esac; fi
case " $* " in
  " context inspect "*) [ -f "$dir/ctxhost" ] || exit 1
    printf '%s|%s\n' "$(cat "$dir/ctxhost")" "$(cat "$dir/ctxskip" 2>/dev/null || echo false)" ;;
  *" info "*) emit info ;;
  *" container inspect "*) id="\${@: -1}"
    if [ -f "$dir/container-$id" ]; then emit "container-$id"; else emit container; fi ;;
  *" volume inspect "*) emit volume ;;
  *" volume ls "*) emit volumes ;;
  *" network inspect "*) case " $* " in
    *phoenix-backend*|*bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb*)
      [ -f "$dir/network-phoenix-backend" ] && emit network-phoenix-backend || emit network ;;
    *phoenix-ingress*|*eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee*)
      [ -f "$dir/network-phoenix-ingress" ] && emit network-phoenix-ingress || emit network ;;
    *) emit network ;; esac ;;
  *" network ls "*) case " $* " in
    *--no-trunc*) [ -f "$dir/networks-ls" ] && emit networks-ls || emit networks ;;
    *) emit networks ;; esac ;;
  *" container ls "*) case " $* " in
    *-phoenix-phoenix-1*) [ -f "$dir/ls-phoenix" ] && emit ls-phoenix || emit ls ;;
    *-phoenix-haproxy-1*) [ -f "$dir/ls-haproxy" ] && emit ls-haproxy || emit ls ;;
    *) emit ls ;; esac ;;
  *" ps "*) case " $* " in
    *network=*) case " $* " in
      *phoenix-backend*|*bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb*)
        [ -f "$dir/holders-phoenix-backend" ] && emit holders-phoenix-backend
        ;;
      *phoenix-ingress*|*eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee*)
        [ -f "$dir/holders-phoenix-ingress" ] && emit holders-phoenix-ingress
        ;; esac
      ;;
    *label=com.docker.compose.service=phoenix*) [ -f "$dir/ps-phoenix" ] && emit ps-phoenix || emit ps ;;
    *label=com.docker.compose.service=haproxy*) [ -f "$dir/ps-haproxy" ] && emit ps-haproxy || emit ps ;;
    *) emit ps ;; esac ;;
  *" port "*) emit port ;;
esac`,
  );
  // Stands in for WSL's `wslpath -w`; the distro comes only from the `wslroot` fixture file.
  stub(
    'wslpath',
    `dir="$(dirname "$0")"
[ "$1" = -w ] && [ -f "$dir/wslroot" ] || exit 1
root="$(cat "$dir/wslroot")"
if [ "$2" = / ]; then printf '%s\\n' "$root"
else printf '%s%s\\n' "\${root%\\\\}" "$(printf '%s' "$2" | tr / '\\\\')"; fi`,
  );
  stub('sleep', 'exit 0');
  stub(
    'timeout',
    `dir="$(dirname "$0")"
real=""
for candidate in /usr/bin/timeout /bin/timeout; do
  [ -x "$candidate" ] && real="$candidate" && break
done
[ -n "$real" ] || { echo "timeout: real binary missing" >&2; exit 127; }
args=( "$@" )
for i in "\${!args[@]}"; do
  if [ "\${args[$i]}" = docker ]; then
    exec docker "\${args[@]:$((i + 1))}"
  fi
done
exec "$real" "$@"`,
  );
  stub(
    'pnpm',
    `echo "pnpm $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "$(dirname "$0")/receipts.log"`,
  );
  // The launcher runs Turbo's own binary, not `pnpm exec turbo`.
  mkdirSync(join(tree, 'node_modules/.bin'), { recursive: true });
  writeFileSync(
    join(tree, 'node_modules/.bin/turbo'),
    `#!/usr/bin/env bash\necho "turbo $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "${receipts}"\n`,
    { mode: 0o755 },
  );
});
after(async () => {
  await new Promise((resolve) => apiServer.close(resolve));
  rmSync(tree, { recursive: true, force: true });
});

function owned(overrides = {}) {
  const container = {
    labels: {
      'com.docker.compose.project': project,
      'com.docker.compose.service': 'postgres',
      'com.docker.compose.project.working_dir': tree,
      'com.docker.compose.project.config_files': `${tree}/compose.yaml`,
      'com.docker.compose.container-number': '1',
      'com.docker.compose.oneoff': 'False',
    },
    ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: ports.pg }] },
    mounts: [
      {
        Type: 'volume',
        Name: `${project}_pgdata`,
        Destination: '/var/lib/postgresql',
      },
      {
        Type: 'bind',
        Source: `${tree}/infra/development/postgres-init.sh`,
        Destination: '/docker-entrypoint-initdb.d/10-offscreen-roles.sh',
        RW: false,
      },
    ],
    status: 'running',
    health: { Status: 'healthy' },
  };
  const state = {
    ctxhost: 'unix:///var/run/docker.sock',
    ps: ID,
    ls: ID,
    volumes: `other\n${project}_pgdata`,
    volume: {
      name: `${project}_pgdata`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.volume': 'pgdata',
      },
    },
    container,
    port: `127.0.0.1:${ports.pg}`,
  };
  return structuredClone({ ...state, ...overrides });
}

const FILES = [
  'ctxhost',
  'ps',
  'ls',
  'volumes',
  'volume',
  'container',
  'port',
  'network',
  'networks',
  'ctxskip',
  'info',
  'wslroot',
  'ps-phoenix',
  'ps-haproxy',
  'ls-phoenix',
  'ls-haproxy',
  'network-phoenix-backend',
  'network-phoenix-ingress',
  'networks-ls',
  'holders-phoenix-backend',
  'holders-phoenix-ingress',
];
// Optional fixture files: absent unless a scenario sets them.
const OPTIONAL = [
  'ctxskip',
  'info',
  'wslroot',
  'ps-phoenix',
  'ps-haproxy',
  'ls-phoenix',
  'ls-haproxy',
  'network-phoenix-backend',
  'network-phoenix-ingress',
  'networks-ls',
  'holders-phoenix-backend',
  'holders-phoenix-ingress',
];

/** Run the public launcher; a null scenario entry makes that Docker query fail. */
function run(args, scenario = owned(), extraEnv = {}, script = 'dev.sh') {
  writeFileSync(receipts, '');
  writeFileSync(composeEnv, '');
  for (const name of readdirSync(bin)) {
    if (/^container-[0-9a-f]{12,64}$/.test(name))
      rmSync(join(bin, name), { force: true });
  }
  for (const name of FILES) {
    const value = scenario[name];
    const path = join(bin, name);
    rmSync(path, { force: true });
    if (value === null || (value === undefined && OPTIONAL.includes(name)))
      continue;
    writeFileSync(
      path,
      `${typeof value === 'string' ? value : JSON.stringify(value)}\n`,
    );
  }
  for (const [key, value] of Object.entries(scenario)) {
    if (!FILES.includes(key) && /^container-[0-9a-f]{12,64}$/.test(key)) {
      writeFileSync(
        join(bin, key),
        `${typeof value === 'string' ? value : JSON.stringify(value)}\n`,
      );
    }
  }
  return new Promise((resolve) => {
    const child = spawn('bash', [join(tree, 'scripts', script), ...args], {
      env: {
        PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: tree,
        // Ambient variables that must never reach a role or a child.
        DATABASE_URL: 'ambient',
        DOCKER_HOST: 'ambient',
        DOCKER_CONTEXT: 'ambient',
        COMPOSE_PROJECT_NAME: 'ambient',
        COMPOSE_FILE: 'ambient',
        BETTER_AUTH_SECRET: 'ambient',
        OPENAI_API_KEY: 'ambient',
        AWS_SECRET_ACCESS_KEY: 'ambient',
        DEV_API_TLS_KEY_FILE: 'ambient',
        SSL_CERT_FILE: 'ambient',
        NODE_OPTIONS: '--no-warnings',
        OFFSCREEN_DEV_CLEAN: '1',
        WSLENV: 'DATABASE_URL/w:OPENAI_API_KEY/w',
        ...extraEnv,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => (stdout += data));
    child.stderr.on('data', (data) => (stderr += data));
    child.on('close', (status) =>
      resolve({
        status,
        stdout,
        stderr,
        log: readFileSync(receipts, 'utf8'),
        envLog: readFileSync(composeEnv, 'utf8'),
      }),
    );
  });
}

const keysOf = (log, prefix) => {
  const line = log.split('\n').find((entry) => entry.startsWith(prefix));
  assert.ok(line, `no ${prefix} in receipts: ${log}`);
  return new Set(line.slice(line.lastIndexOf('[') + 1).split(/,|\]/));
};
const mainKeys = (log, prefix) =>
  new Set(
    log
      .split('\n')
      .find((entry) => entry.startsWith(prefix))
      .split(' ')
      .pop()
      .split(','),
  );

const AMBIENT = [
  'OPENAI_API_KEY',
  'AWS_SECRET_ACCESS_KEY',
  'DOCKER_HOST',
  'COMPOSE_FILE',
  'OFFSCREEN_DEV_CLEAN',
  'WSLENV',
];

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

function mutate(change) {
  const scenario = owned();
  change(scenario);
  return scenario;
}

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
  apiStatus = 200;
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
  apiStatus = 500;
  try {
    const refused = await run(['web']);
    assert.notEqual(refused.status, 0);
    assert.doesNotMatch(refused.log, /^pnpm/m);
    assert.match(refused.stderr, /not ready/);
  } finally {
    apiStatus = 200;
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

function ownedRedis(overrides = {}) {
  const container = {
    labels: {
      'com.docker.compose.project': project,
      'com.docker.compose.service': 'redis',
      'com.docker.compose.project.working_dir': tree,
      'com.docker.compose.project.config_files': `${tree}/compose.redis.yaml`,
      'com.docker.compose.container-number': '1',
      'com.docker.compose.oneoff': 'False',
    },
    ports: { '6379/tcp': [{ HostIp: '127.0.0.1', HostPort: redisPort }] },
    mounts: [
      {
        Type: 'bind',
        Source: `${tree}/infra/development/redis.conf`,
        Destination: '/usr/local/etc/redis/redis.conf',
        RW: false,
      },
      {
        Type: 'bind',
        Source: `${tree}/.offscreen-dev-runtime/redis/users.acl`,
        Destination: '/etc/offscreen/users.acl',
        RW: false,
      },
      { Type: 'tmpfs', Source: '', Destination: '/data', RW: true },
    ],
    networks: { [`${project}_cache`]: {} },
    status: 'running',
    health: { Status: 'healthy' },
  };
  return structuredClone({
    ctxhost: 'unix:///var/run/docker.sock',
    ps: ID,
    ls: ID,
    networks: `other\n${project}_cache`,
    network: {
      name: `${project}_cache`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.network': 'cache',
      },
    },
    container,
    ...overrides,
  });
}

const ABSENT_REDIS = () => ownedRedis({ ps: '', ls: '', container: 'null' });
const REDIS_COMPOSE = (verb) =>
  new RegExp(
    `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.redis\\.ports -f ${tree}/compose\\.redis\\.yaml ${verb}\\n$`,
  );

async function configured() {
  if (!redisPort) {
    redisPort = await freePort();
    setupService(tree, 'redis', { port: redisPort });
  }
}

const POSTGRES_COMPOSE = (verb) =>
  new RegExp(
    `^docker --context ctx compose .*-f ${tree}/compose\\.yaml ${verb}$`,
    'm',
  );

test('DEV-26 up starts PostgreSQL and passes over what is not set up', async () => {
  const { status, stdout, stderr, log } = await run(['up']);
  assert.equal(status, 0, stderr);
  assert.match(log, POSTGRES_COMPOSE('up -d --wait postgres'));
  assert.doesNotMatch(log, /redis|temporal|objects|observability/);
  assert.match(stdout, /^postgres +up$/m);
});

test('DEV-27 status prints one line for each service and only reads', async () => {
  const { status, stdout, stderr, log } = await run(['status']);
  assert.equal(status, 0, stderr);
  assert.deepEqual(stdout.trim().split(/ *\n/), [
    'postgres       up',
    'redis          not set up',
    'temporal       not set up',
    'objects        not set up',
    'observability  not set up',
    'phoenix        not set up',
  ]);
  assert.doesNotMatch(log, / (up|start|stop|restart|rm) /);
  const stopped = await run(
    ['status'],
    mutate((s) => {
      s.container.status = 'exited';
    }),
  );
  assert.match(stopped.stdout, /^postgres +stopped$/m);
  const unhealthy = await run(
    ['status'],
    mutate((s) => {
      s.container.health = { Status: 'unhealthy' };
    }),
  );
  assert.match(unhealthy.stdout, /^postgres +not healthy$/m);
});

test('DEV-26 DEV-27 up and stop name the service that fails and still handle the others', async () => {
  await configured();
  // The stand-in Docker answers with the PostgreSQL container, which is not this checkout's Redis.
  const up = await run(['up']);
  assert.notEqual(up.status, 0);
  assert.match(up.log, POSTGRES_COMPOSE('up -d --wait postgres'));
  assert.match(up.stdout, /^redis +failed$/m);
  assert.match(up.stderr, /Redis resource is not owned/);
  const stop = await run(['stop-all']);
  assert.notEqual(stop.status, 0);
  assert.match(stop.log, POSTGRES_COMPOSE('stop postgres'));
  assert.match(stop.stdout, /^redis +failed$/m);
  // The tests after this one start without Redis.
  for (const name of readdirSync(tree))
    if (name.startsWith('.env.redis')) rmSync(join(tree, name));
  rmSync(join(tree, '.offscreen-dev-runtime/redis'), {
    recursive: true,
    force: true,
  });
  redisPort = undefined;
});

test('an unconfigured redis refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'redis', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service redis setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('DEV-7 service redis setup forwards one port, creates only local files and never overwrites', async () => {
  redisPort = await freePort();
  const created = await run(['service', 'redis', 'setup', redisPort]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const again = await run(['service', 'redis', 'setup', await freePort()]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  assert.equal(again.log, '');
});

test('the service grammar admits only redis and its six literal actions without passthrough', async () => {
  await configured();
  for (const args of [
    ['service'],
    ['service', 'redis'],
    ['service', 'redis', 'bogus'],
    ['service', 'redis', 'down'],
    ['service', 'redis', 'exec', 'sh'],
    ['service', 'postgres', 'up'],
    ['service', 'object-store', 'up'],
    ['service', 'redis', 'up', '-v'],
    ['service', 'redis', 'up', '--remove-orphans'],
    ['service', 'redis', 'ps', 'x'],
    ['service', 'redis', 'logs', '-f'],
    ['service', 'redis', 'stop', '-v'],
    ['service', 'redis', 'restart', 'x'],
    ['service', 'redis', 'setup'],
    ['service', 'redis', 'setup', '1', '2'],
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

test('an absent redis container may be started (network retained or absent); stop is a no-op and restart refuses', async () => {
  await configured();
  for (const networks of ['other', `${project}_cache`]) {
    const started = await run(['service', 'redis', 'up'], {
      ...ABSENT_REDIS(),
      networks,
    });
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.log, REDIS_COMPOSE('up -d --wait redis'));
  }
  const stopped = await run(['service', 'redis', 'stop'], ABSENT_REDIS());
  assert.equal(stopped.status, 0);
  assert.doesNotMatch(stopped.log, / compose --project-name /);
  const restarted = await run(['service', 'redis', 'restart'], ABSENT_REDIS());
  assert.notEqual(restarted.status, 0);
  assert.doesNotMatch(restarted.log, / compose --project-name /);
});

test('restart runs the native restart, then waits for the owned container to be healthy', async () => {
  await configured();
  const restarted = await run(['service', 'redis', 'restart'], ownedRedis());
  assert.equal(restarted.status, 0, restarted.stderr);
  const lines = restarted.log.trimEnd().split('\n');
  const at = lines.findIndex((line) =>
    / compose --project-name .* restart redis$/.test(line),
  );
  assert.ok(at > 0);
  assert.match(lines.slice(at + 1).join('\n'), /container inspect/);
  assert.doesNotMatch(restarted.log, / down | stop |-v\b|--force-recreate/);
  const scenario = ownedRedis();
  scenario.container.health = { Status: 'starting' };
  const stuck = await run(['service', 'redis', 'restart'], scenario);
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.stderr, /did not become healthy/);
  assert.match(stuck.log, / restart redis\n/);
});

const redisBad = () => {
  const mutateRedis = (change) => {
    const scenario = ownedRedis();
    change(scenario);
    return scenario;
  };
  return {
    'TCP endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'unreadable context': { ctxhost: null },
    'daemon error is not absence': { ps: null },
    'name listing error': { ls: null },
    'label-only container': { ls: '' },
    'name-only container': { ps: '' },
    'two containers': { ps: `${ID}\n${'b'.repeat(12)}` },
    'conflicting containers': { ls: 'b'.repeat(12) },
    'network listing error': { networks: null },
    'container without network': { networks: 'other', network: 'null' },
    'network foreign project': mutateRedis((s) => {
      s.network.labels['com.docker.compose.project'] = 'other';
    }),
    'network foreign name': mutateRedis((s) => {
      s.network.name = 'other_cache';
    }),
    'container on another network': mutateRedis((s) => {
      s.container.networks = { other: {} };
    }),
    'container on an extra network': mutateRedis((s) => {
      s.container.networks[`${project}_default`] = {};
    }),
    'foreign working directory': mutateRedis((s) => {
      s.container.labels['com.docker.compose.project.working_dir'] =
        '/elsewhere';
    }),
    'base compose file': mutateRedis((s) => {
      s.container.labels['com.docker.compose.project.config_files'] =
        `${tree}/compose.yaml`;
    }),
    'foreign service': mutateRedis((s) => {
      s.container.labels['com.docker.compose.service'] = 'postgres';
    }),
    'one-off container': mutateRedis((s) => {
      s.container.labels['com.docker.compose.oneoff'] = 'True';
    }),
    'second container number': mutateRedis((s) => {
      s.container.labels['com.docker.compose.container-number'] = '2';
    }),
    'wildcard mapping': mutateRedis((s) => {
      s.container.ports['6379/tcp'][0].HostIp = '0.0.0.0';
    }),
    'other host port': mutateRedis((s) => {
      s.container.ports['6379/tcp'][0].HostPort = '9999';
    }),
    'extra mapping': mutateRedis((s) => {
      s.container.ports['5432/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '1' }];
    }),
    'extra mount': mutateRedis((s) => {
      s.container.mounts.push({ Type: 'bind', Source: '/', Destination: '/x' });
    }),
    'writable config': mutateRedis((s) => {
      s.container.mounts[0].RW = true;
    }),
    'foreign ACL source': mutateRedis((s) => {
      s.container.mounts[1].Source = '/elsewhere/users.acl';
    }),
    'persistent data volume instead of tmpfs': mutateRedis((s) => {
      s.container.mounts[2] = {
        Type: 'volume',
        Name: 'x',
        Destination: '/data',
      };
    }),
  };
};

test('foreign, stale, ambiguous or unreadable redis state is refused without any mutation', async () => {
  await configured();
  for (const [name, patch] of Object.entries(redisBad())) {
    const scenario = { ...ownedRedis(), ...patch };
    for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
      const result = await run(['service', 'redis', action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name /,
        `${action}: ${name}`,
      );
      assert.doesNotMatch(result.stderr, /ambient|redis:\/\/|REDISCLI/);
    }
  }
});

test('redis state never gates or alters the PostgreSQL commands', async () => {
  await configured();
  const started = await run(['db']);
  assert.equal(started.status, 0, started.stderr);
  assert.doesNotMatch(started.log, /redis/);
  const stopped = await run(['stop']);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.doesNotMatch(stopped.log, /redis/);
});

// The Phoenix service actions (infra/platform/observability/phoenix/REQUIREMENTS.md). Ownership and
// readiness are compose-members.mjs's and phoenix.mjs's; here they are the scripted stand-ins below.
let phoenixPort;
const PHX = (phoenix, haproxy = phoenix) =>
  `phoenix ${phoenix} none\nhaproxy ${haproxy} none\n`;

async function configuredPhoenix() {
  if (phoenixPort) return;
  const portsFile = join(tree, '.env.phoenix.ports');
  if (existsSync(portsFile)) {
    phoenixPort = readFileSync(portsFile, 'utf8').match(
      /PHOENIX_PORT=(\S+)/,
    )[1];
  } else {
    phoenixPort = String(await freePort());
    setupService(tree, 'phoenix', { port: phoenixPort });
  }
}

/** `members` are the stand-in's successive ownership answers for the Phoenix project; null is foreign. */
function phoenixRun(action, members = [], { ready = true } = {}) {
  writeFileSync(join(bin, 'phoenix-members.json'), JSON.stringify(members));
  writeFileSync(join(bin, 'phoenix-ready.json'), JSON.stringify(ready));
  return run(['service', 'phoenix', ...action.split(' ')]);
}
const phoenixComposeCalls = (log) =>
  log
    .split('\n')
    .filter(
      (line) =>
        line.startsWith('docker') && line.includes('/compose.phoenix.yaml '),
    )
    .map((line) => line.split('/compose.phoenix.yaml ')[1]);

test('OBP-6 an unconfigured phoenix refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'phoenix', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service phoenix setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('OBP-6 service phoenix setup forwards one port and never overwrites', async () => {
  const port = await freePort();
  const created = await run(['service', 'phoenix', 'setup', port]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const again = await run(['service', 'phoenix', 'setup', await freePort()]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
});

test('OBP-7 a service created from another directory refuses every action before Compose', async () => {
  await configuredPhoenix();
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await phoenixRun(action, [null]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /not confirmed as this checkout's/, action);
    assert.deepEqual(phoenixComposeCalls(result.log), [], action);
    assert.match(
      result.log,
      new RegExp(
        `^members ${tree} ctx ${project}-phoenix phoenix haproxy$`,
        'm',
      ),
      action,
    );
  }
});

test('OBP-9 ps and logs only read, and stop keeps the data', async () => {
  await configuredPhoenix();
  const ps = await phoenixRun('ps', [PHX('running')]);
  assert.equal(ps.status, 0, ps.stderr);
  assert.equal(
    ps.stdout,
    `${PHX('running')}Phoenix http://127.0.0.1:${phoenixPort}\n`,
  );
  assert.deepEqual(phoenixComposeCalls(ps.log), []);
  const logs = await phoenixRun('logs', [PHX('running')]);
  assert.deepEqual(phoenixComposeCalls(logs.log), [
    'logs --no-color --tail 200',
  ]);
  const stop = await phoenixRun('stop', [PHX('running')]);
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(
    stop.stdout,
    'dev: Phoenix stopped; traces and API keys are kept\n',
  );
  assert.deepEqual(phoenixComposeCalls(stop.log), ['stop']);
  assert.match(
    stop.log,
    new RegExp(` compose --project-name ${project}-phoenix `),
  );
});

test('OBP-8 OBP-9 up and restart succeed only when Phoenix answers on its port', async () => {
  await configuredPhoenix();
  for (const [action, verb] of [
    ['up', 'up --detach --pull never'],
    ['restart', 'restart'],
  ]) {
    const ready = await phoenixRun(action, [PHX('running')]);
    assert.equal(ready.status, 0, `${action}: ${ready.stderr}`);
    assert.match(
      ready.stdout,
      new RegExp(`http://127\\.0\\.0\\.1:${phoenixPort}\\n$`),
    );
    assert.deepEqual(phoenixComposeCalls(ready.log), [verb]);
    assert.match(
      ready.log,
      new RegExp(`^phoenix ready ${phoenixPort} key=unset$`, 'm'),
    );
    const late = await phoenixRun(action, [PHX('running')], { ready: false });
    assert.notEqual(late.status, 0, action);
    assert.match(
      late.stderr,
      new RegExp(`Phoenix did not answer on 127\\.0\\.0\\.1:${phoenixPort}`),
      action,
    );
  }
});

test('OBP-10 no phoenix action removes, prunes or pulls', async () => {
  await configuredPhoenix();
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await phoenixRun(action, [PHX('running')]);
    for (const line of result.log
      .split('\n')
      .filter((entry) => entry.startsWith('docker'))) {
      assert.doesNotMatch(
        line,
        / (down|rm|prune|pull)( |$)|--volumes|(^| )-v( |$)/,
        `${action}: ${line}`,
      );
    }
  }
});

test('phoenix lifecycle does not change redis service commands', async () => {
  await configured();
  await configuredPhoenix();
  const redis = await run(['service', 'redis', 'ps'], ownedRedis());
  assert.equal(redis.status, 0, redis.stderr);
  assert.match(redis.log, REDIS_COMPOSE('ps redis'));
  assert.doesNotMatch(redis.log, /-phoenix/);
});

let temporalPorts;

function ownedTemporal(overrides = {}) {
  const [grpc, ui] = temporalPorts;
  const container = {
    labels: {
      'com.docker.compose.project': project,
      'com.docker.compose.service': 'temporal',
      'com.docker.compose.project.working_dir': tree,
      'com.docker.compose.project.config_files': `${tree}/compose.temporal.yaml`,
      'com.docker.compose.container-number': '1',
      'com.docker.compose.oneoff': 'False',
    },
    ports: {
      '7233/tcp': [{ HostIp: '127.0.0.1', HostPort: grpc }],
      '8233/tcp': [{ HostIp: '127.0.0.1', HostPort: ui }],
    },
    mounts: [
      {
        Type: 'volume',
        Name: `${project}_temporal-data`,
        Destination: '/home/temporal',
      },
    ],
    networks: { [`${project}_temporal`]: {} },
    status: 'running',
    health: { Status: 'healthy' },
  };
  return structuredClone({
    ctxhost: 'unix:///var/run/docker.sock',
    ps: ID,
    ls: ID,
    volumes: `other\n${project}_temporal-data`,
    volume: {
      name: `${project}_temporal-data`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.volume': 'temporal-data',
      },
    },
    networks: `other\n${project}_temporal`,
    network: {
      name: `${project}_temporal`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.network': 'temporal',
      },
    },
    container,
    ...overrides,
  });
}

const ABSENT_TEMPORAL = () =>
  ownedTemporal({ ps: '', ls: '', container: 'null' });
const TEMPORAL_COMPOSE = (verb) =>
  new RegExp(
    `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.temporal\\.ports -f ${tree}/compose\\.temporal\\.yaml ${verb}\\n$`,
  );

async function temporalConfigured() {
  if (!temporalPorts) {
    temporalPorts = [await freePort(), await freePort()];
    setupService(tree, 'temporal', {
      port: temporalPorts[0],
      uiPort: temporalPorts[1],
    });
  }
}

test('an unconfigured temporal refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'temporal', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(
      result.stderr,
      /pnpm dev:service temporal setup <port> <ui-port>/,
    );
    assert.equal(result.log, '', action);
  }
});

test('service temporal setup forwards two ports, creates only local files and never overwrites', async () => {
  const [a, b] = [await freePort(), await freePort()];
  const created = await run(['service', 'temporal', 'setup', a, b]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  temporalPorts = [a, b];
  const again = await run([
    'service',
    'temporal',
    'setup',
    await freePort(),
    await freePort(),
  ]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  assert.equal(again.log, '');
  for (const args of [
    ['service', 'temporal', 'setup'],
    ['service', 'temporal', 'setup', '1'],
    ['service', 'temporal', 'setup', '1', '2', '3'],
  ]) {
    const result = await run(args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('the temporal grammar admits only its six literal actions without passthrough', async () => {
  await temporalConfigured();
  for (const args of [
    ['service', 'temporal'],
    ['service', 'temporal', 'bogus'],
    ['service', 'temporal', 'down'],
    ['service', 'temporal', 'exec', 'sh'],
    ['service', 'temporal', 'up', '-v'],
    ['service', 'temporal', 'up', '--remove-orphans'],
    ['service', 'temporal', 'ps', 'x'],
    ['service', 'temporal', 'logs', '-f'],
    ['service', 'temporal', 'stop', '-v'],
    ['service', 'temporal', 'restart', 'x'],
  ]) {
    const result = await run(args, ownedTemporal());
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('temporal up, ps, logs and stop verify the owned resource first and run one literal Compose call', async () => {
  await temporalConfigured();
  for (const [action, tail] of [
    ['up', 'up -d --wait temporal'],
    ['ps', 'ps temporal'],
    ['logs', 'logs temporal'],
    ['stop', 'stop temporal'],
  ]) {
    const result = await run(['service', 'temporal', action], ownedTemporal());
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.log,
      /^docker context inspect ctx --format \{\{\.Endpoints\.docker\.Host\}\}\|\{\{\.Endpoints\.docker\.SkipTLSVerify\}\}\n/,
    );
    assert.match(
      result.log,
      /docker --context ctx container inspect --format /,
    );
    assert.match(result.log, TEMPORAL_COMPOSE(tail));
    assert.doesNotMatch(
      result.log,
      / down |-v\b|prune|--remove-orphans|--force-recreate|--build| rm |volume rm/,
    );
    assert.doesNotMatch(result.log, /postgres|redis/);
    const keys = new Set(result.envLog.trim().split(','));
    for (const name of [
      'COMPOSE_PROJECT_NAME',
      'TEMPORAL_PORT',
      'TEMPORAL_UI_PORT',
      'DOCKER_CONTEXT',
    ])
      assert.ok(keys.has(name), name);
    for (const name of [
      ...AMBIENT,
      'REDIS_PORT',
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
    ])
      assert.ok(!keys.has(name), `${action}: ${name}`);
  }
});

test('an absent temporal container may be started (volume and network retained or absent); stop is a no-op and restart refuses', async () => {
  await temporalConfigured();
  for (const retained of [false, true]) {
    const started = await run(['service', 'temporal', 'up'], {
      ...ABSENT_TEMPORAL(),
      volumes: retained ? `${project}_temporal-data` : 'other',
      networks: retained ? `${project}_temporal` : 'other',
    });
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.log, TEMPORAL_COMPOSE('up -d --wait temporal'));
  }
  const stopped = await run(['service', 'temporal', 'stop'], ABSENT_TEMPORAL());
  assert.equal(stopped.status, 0);
  assert.doesNotMatch(stopped.log, / compose --project-name /);
  const restarted = await run(
    ['service', 'temporal', 'restart'],
    ABSENT_TEMPORAL(),
  );
  assert.notEqual(restarted.status, 0);
  assert.doesNotMatch(restarted.log, / compose --project-name /);
});

test('temporal restart waits for health and stop never removes the named volume', async () => {
  await temporalConfigured();
  const restarted = await run(
    ['service', 'temporal', 'restart'],
    ownedTemporal(),
  );
  assert.equal(restarted.status, 0, restarted.stderr);
  const lines = restarted.log.trimEnd().split('\n');
  const at = lines.findIndex((line) =>
    / compose --project-name .* restart temporal$/.test(line),
  );
  assert.ok(at > 0);
  assert.match(lines.slice(at + 1).join('\n'), /container inspect/);
  assert.doesNotMatch(restarted.log, / down | stop |-v\b|--force-recreate/);
  const scenario = ownedTemporal();
  scenario.container.health = { Status: 'starting' };
  const stuck = await run(['service', 'temporal', 'restart'], scenario);
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.stderr, /did not become healthy/);
  const stopped = await run(['service', 'temporal', 'stop'], ownedTemporal());
  assert.doesNotMatch(stopped.log, /volume rm|volume prune| down |-v\b/);
});

const temporalBad = () => {
  const mutateTemporal = (change) => {
    const scenario = ownedTemporal();
    change(scenario);
    return scenario;
  };
  return {
    'TCP endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'daemon error is not absence': { ps: null },
    'label-only container': { ls: '' },
    'two containers': { ps: `${ID}\n${'b'.repeat(12)}` },
    'volume listing error': { volumes: null },
    'network listing error': { networks: null },
    'container without volume': { volumes: 'other', volume: 'null' },
    'container without network': { networks: 'other', network: 'null' },
    'volume foreign project': mutateTemporal((s) => {
      s.volume.labels['com.docker.compose.project'] = 'other';
    }),
    'volume foreign label': mutateTemporal((s) => {
      s.volume.labels['com.docker.compose.volume'] = 'pgdata';
    }),
    'network foreign project': mutateTemporal((s) => {
      s.network.labels['com.docker.compose.project'] = 'other';
    }),
    'container on another network': mutateTemporal((s) => {
      s.container.networks = { other: {} };
    }),
    'foreign working directory': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.project.working_dir'] =
        '/elsewhere';
    }),
    'redis compose file': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.project.config_files'] =
        `${tree}/compose.redis.yaml`;
    }),
    'foreign service': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.service'] = 'redis';
    }),
    'wildcard mapping': mutateTemporal((s) => {
      s.container.ports['7233/tcp'][0].HostIp = '0.0.0.0';
    }),
    'other ui host port': mutateTemporal((s) => {
      s.container.ports['8233/tcp'][0].HostPort = '9999';
    }),
    'swapped ports': mutateTemporal((s) => {
      const [g, u] = [
        s.container.ports['7233/tcp'],
        s.container.ports['8233/tcp'],
      ];
      s.container.ports['7233/tcp'] = u;
      s.container.ports['8233/tcp'] = g;
    }),
    'missing ui mapping': mutateTemporal((s) => {
      delete s.container.ports['8233/tcp'];
    }),
    'extra mapping': mutateTemporal((s) => {
      s.container.ports['5432/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '1' }];
    }),
    'extra mount': mutateTemporal((s) => {
      s.container.mounts.push({ Type: 'bind', Source: '/', Destination: '/x' });
    }),
    'bind instead of the named volume': mutateTemporal((s) => {
      s.container.mounts[0] = {
        Type: 'bind',
        Source: '/data',
        Destination: '/home/temporal',
      };
    }),
    'volume at another path': mutateTemporal((s) => {
      s.container.mounts[0].Destination = '/data';
    }),
    'foreign volume name': mutateTemporal((s) => {
      s.container.mounts[0].Name = 'other_temporal-data';
    }),
  };
};

test('foreign, stale, ambiguous or unreadable temporal state is refused without any mutation', async () => {
  await temporalConfigured();
  for (const [name, patch] of Object.entries(temporalBad())) {
    const scenario = { ...ownedTemporal(), ...patch };
    for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
      const result = await run(['service', 'temporal', action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name /,
        `${action}: ${name}`,
      );
    }
  }
});

test('temporal admission refuses a start colliding with another optional port; other actions do not admit', async () => {
  await temporalConfigured();
  const redisFile = join(tree, '.env.redis.ports');
  let saved = null;
  try {
    saved = readFileSync(redisFile, 'utf8');
  } catch {
    // Redis metadata may not exist in this order.
  }
  writeFileSync(
    redisFile,
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=${temporalPorts[1]}\n`,
    { mode: 0o600 },
  );
  try {
    const up = await run(['service', 'temporal', 'up'], ABSENT_TEMPORAL());
    assert.notEqual(up.status, 0);
    assert.doesNotMatch(up.log, / compose --project-name /);
    const ps = await run(['service', 'temporal', 'ps'], ownedTemporal());
    assert.equal(ps.status, 0, ps.stderr);
  } finally {
    if (saved === null) rmSync(redisFile, { force: true });
    else writeFileSync(redisFile, saved, { mode: 0o600 });
  }
});

test('temporal and redis state never gate or alter the PostgreSQL commands', async () => {
  await temporalConfigured();
  const started = await run(['db']);
  assert.equal(started.status, 0, started.stderr);
  assert.doesNotMatch(started.log, /temporal/);
  const stopped = await run(['stop']);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.doesNotMatch(stopped.log, /temporal/);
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

// DEV-D01-08: Docker Desktop (WSL2) bind-source and engine identity through the launcher. Real io, no
// fake io: UNC forms are driven by the wslpath stub; opaque and pipe acceptance depend on the host
// filesystem (/mnt/wsl) and are proven only by docker-identity.test.mjs and the native gate.
const ROOT_OF = (distro) => `\\\\wsl.localhost\\${distro}\\`;
const unc = (path, distro) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;
const MUTATING = /(?:^| )(?:rm|stop|up|create|prune)(?: |$)| compose /m;
const PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';

/** Rewrites every path-valued bind Source and Compose path label of a scenario to the UNC spelling. */
function withUnc(scenario, distro) {
  const c = scenario.container;
  for (const key of [
    'com.docker.compose.project.working_dir',
    'com.docker.compose.project.config_files',
  ])
    c.labels[key] = unc(c.labels[key], distro);
  for (const m of c.mounts)
    if (m.Type === 'bind') m.Source = unc(m.Source, distro);
  return { ...scenario, wslroot: ROOT_OF(distro) };
}

async function refused(args, scenario, extraEnv, name) {
  const result = await run(args, scenario, extraEnv);
  assert.equal(result.status, 1, `${name}: ${result.stderr}`);
  assert.match(result.stderr, /^dev: /m, name);
  assert.doesNotMatch(result.log, MUTATING, name);
  assert.equal(result.stdout, '', name);
  return result;
}

test('UNC and exact bind sources and labels are recognized for PostgreSQL, Redis and Temporal under a unix context', async () => {
  const pg = await run(['stop'], withUnc(owned(), 'Real'));
  assert.equal(pg.status, 0, pg.stderr);
  assert.match(pg.log, / stop postgres\n$/);
  // Mixed: exact bind Source with UNC path labels is also the same identity.
  const mixed = withUnc(owned(), 'Real');
  mixed.container.mounts[1].Source = `${tree}/infra/development/postgres-init.sh`;
  const mixedRun = await run(['stop'], mixed);
  assert.equal(mixedRun.status, 0, mixedRun.stderr);
  await configured();
  const redis = await run(
    ['service', 'redis', 'ps'],
    withUnc(ownedRedis(), 'Real'),
  );
  assert.equal(redis.status, 0, redis.stderr);
  assert.match(redis.log, REDIS_COMPOSE('ps redis'));
  await temporalConfigured();
  const temporal = await run(
    ['service', 'temporal', 'ps'],
    withUnc(ownedTemporal(), 'Real'),
  );
  assert.equal(temporal.status, 0, temporal.stderr);
  assert.match(temporal.log, TEMPORAL_COMPOSE('ps temporal'));
  for (const { log } of [pg, mixedRun, redis, temporal])
    assert.doesNotMatch(log, / rm | down |prune/);
});

test('the distro comes from wslpath -w /, never from WSL_DISTRO_NAME', async () => {
  const decoyEnv = { WSL_DISTRO_NAME: 'Decoy' };
  const real = await run(['stop'], withUnc(owned(), 'Real'), decoyEnv);
  assert.equal(real.status, 0, real.stderr);
  for (const [name, scenario] of Object.entries({
    'UNC source of the env distro while wslpath answers Real': {
      ...withUnc(owned(), 'Decoy'),
      wslroot: ROOT_OF('Real'),
    },
  }))
    await refused(['stop'], scenario, decoyEnv, name);
  // Without any wslpath answer a UNC source is underivable and refused, even with a matching env distro.
  await refused(
    ['stop'],
    { ...withUnc(owned(), 'Real'), wslroot: null },
    { WSL_DISTRO_NAME: 'Real' },
    'underivable distro',
  );
  // Redis and Temporal use the same derivation.
  await configured();
  await refused(
    ['service', 'redis', 'ps'],
    { ...withUnc(ownedRedis(), 'Decoy'), wslroot: ROOT_OF('Real') },
    decoyEnv,
    'redis decoy',
  );
  await temporalConfigured();
  await refused(
    ['service', 'temporal', 'ps'],
    { ...withUnc(ownedTemporal(), 'Decoy'), wslroot: ROOT_OF('Real') },
    decoyEnv,
    'temporal decoy',
  );
});

test('an opaque bind source is refused in the real-io tree (no mirror entry), even with exact labels', async () => {
  const { createHash } = await import('node:crypto');
  const init = `${tree}/infra/development/postgres-init.sh`;
  const hash = createHash('sha256').update(init, 'utf8').digest('hex');
  const opaque = (h) =>
    `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/Real/${h}`;
  for (const [name, source] of Object.entries({
    'correct hash, absent entry': opaque(hash),
    'foreign hash': opaque('f'.repeat(64)),
    'malformed hash': opaque('z'.repeat(64)),
    'other distro': opaque(hash).replace('/Real/', '/Decoy/'),
  })) {
    // Labels stay exact: they must not rescue the bad source (label-only negative).
    const scenario = owned({ wslroot: ROOT_OF('Real') });
    scenario.container.mounts[1].Source = source;
    for (const action of ['stop', 'db'])
      await refused([action], scenario, {}, `${action}: ${name}`);
  }
  // Opaque spelling is never accepted as a Compose path label.
  const label = owned({ wslroot: ROOT_OF('Real') });
  label.container.labels['com.docker.compose.project.working_dir'] = opaque(
    createHash('sha256').update(tree, 'utf8').digest('hex'),
  );
  await refused(['stop'], label, {}, 'opaque label');
});

test('UNC refusals: other distro, other path, case variants and wrong labels never mutate', async () => {
  const init = `${tree}/infra/development/postgres-init.sh`;
  const workingDirLabel = 'com.docker.compose.project.working_dir';
  const configFilesLabel = 'com.docker.compose.project.config_files';
  const cases = {
    'source of another path': (c) => {
      c.mounts[1].Source = unc(`${tree}/infra/development/other.sh`, 'Real');
    },
    'source with another case': (c) => {
      c.mounts[1].Source = unc(init, 'Real').toUpperCase();
    },
    'source with trailing separator': (c) => {
      c.mounts[1].Source = `${unc(init, 'Real')}\\`;
    },
    'source of another distro': (c) => {
      c.mounts[1].Source = unc(init, 'Other');
    },
    'label of another distro': (c) => {
      c.labels[workingDirLabel] = unc(tree, 'Other');
    },
    'label of another path': (c) => {
      c.labels[configFilesLabel] = unc('/elsewhere/compose.yaml', 'Real');
    },
  };
  for (const [name, change] of Object.entries(cases)) {
    const scenario = withUnc(owned(), 'Real');
    change(scenario.container);
    await refused(['stop'], scenario, {}, name);
  }
});

/** Runs with DOCKER_CONTEXT=desktop-linux (rewritten in the ignored env file and restored). */
async function onDesktopContext(fn) {
  const file = join(tree, '.env.compose');
  const original = readFileSync(file, 'utf8');
  writeFileSync(
    file,
    original.replace('DOCKER_CONTEXT=ctx', 'DOCKER_CONTEXT=desktop-linux'),
  );
  try {
    return await fn();
  } finally {
    writeFileSync(file, original);
  }
}

test('non-unix engines other than the exact Desktop pipe are refused without mutation', async () => {
  const wsl = { wslroot: ROOT_OF('Real') };
  for (const [name, patch] of Object.entries({
    'other pipe': { ctxhost: 'npipe:////./pipe/other' },
    'pipe of a differently named context': { ctxhost: PIPE },
    'tcp endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'ssh endpoint': { ctxhost: 'ssh://host' },
    'fd endpoint': { ctxhost: 'fd://' },
    'tls verification skipped': {
      ctxhost: 'tcp://127.0.0.1:2376',
      ctxskip: 'true',
    },
  })) {
    const r = await refused(['db'], owned({ ...wsl, ...patch }), {}, name);
    assert.match(r.stderr, /Docker context must use a local unix socket/, name);
  }
  await onDesktopContext(async () => {
    for (const [name, patch] of Object.entries({
      'other pipe': {
        ctxhost: 'npipe:////./pipe/other',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'tcp endpoint': {
        ctxhost: 'tcp://127.0.0.1:2375',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'ssh endpoint': {
        ctxhost: 'ssh://host',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'fd endpoint': {
        ctxhost: 'fd://',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'SkipTLSVerify true': {
        ctxhost: PIPE,
        ctxskip: 'true',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'info other name': { ctxhost: PIPE, info: 'other|linux|Docker Desktop' },
      'info other OS': { ctxhost: PIPE, info: 'docker-desktop|linux|Ubuntu' },
      'info other type': {
        ctxhost: PIPE,
        info: 'docker-desktop|windows|Docker Desktop',
      },
      'info unavailable': { ctxhost: PIPE, info: null },
    })) {
      for (const action of ['db', 'stop']) {
        const r = await refused(
          [action],
          owned({ ...wsl, ...patch }),
          {},
          `${action}: ${name}`,
        );
        assert.match(
          r.stderr,
          /Docker context must use a local unix socket/,
          name,
        );
      }
    }
  });
});

// The observability group actions (infra/platform/observability/dev/REQUIREMENTS.md). Ownership and
// readiness are observability-group.mjs's; here it is a scripted stand-in that records its argv.
const OBS = ['collector', 'prometheus', 'loki', 'tempo', 'grafana'];
const OBS_PORTS = ['24317', '23000'];
const obsAnswer = (statuses) =>
  OBS.map((name, i) => `${name} ${statuses[i]} none\n`).join('');
const all = (status) => OBS.map(() => status);

/**
 * Scripted stand-ins for the launcher's Docker-facing helpers. Each records its argv in the receipts.
 * compose-members answers from members.json (the observability group) or phoenix-members.json
 * (Phoenix); null or nothing queued is a foreign project. phoenix.mjs records whether it got a key and
 * keeps the key in phoenix-key, never in the receipts.
 */
function installStandIns() {
  const helper = (name, body) =>
    writeFileSync(
      join(tree, 'infra/development', name),
      `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const bin = ${JSON.stringify(bin)};
const args = process.argv.slice(2);
const read = (file, fallback) => { try { return JSON.parse(readFileSync(bin + '/' + file)); } catch { return fallback; } };
${body}`,
    );
  helper(
    'compose-members.mjs',
    `appendFileSync(bin + '/receipts.log', ['members', ...args].join(' ') + '\\n');
appendFileSync(bin + '/members-env.log', Object.keys(process.env).sort().join(',') + '\\n');
const file = args.includes('phoenix') ? 'phoenix-members.json' : 'members.json';
const answers = read(file, []);
const answer = answers.shift();
writeFileSync(bin + '/' + file, JSON.stringify(answers));
if (typeof answer !== 'string') {
  process.stdout.write('the x container of project p was created from another directory\\n');
  process.exit(1);
}
process.stdout.write(answer);
`,
  );
  helper(
    'observability-group.mjs',
    `appendFileSync(bin + '/receipts.log', ['group', ...args].join(' ') + '\\n');
const ready = read('ready.json', true);
process.stdout.write(ready === true ? 'ready\\n' : 'not ready: ' + ready + '\\n');
process.exit(ready === true ? 0 : 1);
`,
  );
  helper(
    'phoenix.mjs',
    `const key = process.env.PHOENIX_API_KEY;
appendFileSync(bin + '/receipts.log', ['phoenix', ...args, 'key=' + (key ? 'set' : 'unset')].join(' ') + '\\n');
if (key) writeFileSync(bin + '/phoenix-key', key);
if (args[0] === 'ready') {
  const ready = read('phoenix-ready.json', true);
  process.stdout.write(ready ? 'ready\\n' : 'not ready\\n');
  process.exit(ready ? 0 : 1);
}
const answer = read('phoenix-accepts.json', 'accepted');
if (answer !== 'accepted') process.stdout.write(answer + '\\n');
process.exit(answer === 'accepted' ? 0 : 1);
`,
  );
}

/** `members` are the stand-in's successive ownership answers; null is a foreign group. */
function obsRun(action, members = [], { ready = true } = {}) {
  writeFileSync(join(bin, 'members.json'), JSON.stringify(members));
  writeFileSync(join(bin, 'ready.json'), JSON.stringify(ready));
  return run(['service', 'observability', ...action.split(' ')]);
}
const composeCalls = (log) =>
  log
    .split('\n')
    .filter((line) => line.startsWith('docker') && line.includes(' compose '));

test('OBG-18 observability actions need setup and exact arity before any Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /observability setup <otlp-port>/, action);
    assert.equal(result.log, '', action);
  }
  for (const action of ['setup 24317', 'setup 1 2 3', 'up x', 'down']) {
    const result = await obsRun(action);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /usage/, action);
    assert.equal(result.log, '', action);
  }
  setupService(tree, 'observability', {
    port: OBS_PORTS[0],
    uiPort: OBS_PORTS[1],
  });
});

test('OBG-19 a group created from another directory refuses every action before Compose', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action, [null]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /not confirmed as this checkout's/, action);
    assert.deepEqual(composeCalls(result.log), [], action);
    assert.match(
      result.log,
      new RegExp(
        `^members ${tree} ctx ${project} collector prometheus loki tempo grafana$`,
        'm',
      ),
      action,
    );
  }
});

test('OBG-22 ps and logs only read, and stop keeps the data', async () => {
  const ps = await obsRun('ps', [obsAnswer(all('running'))]);
  assert.equal(ps.status, 0, ps.stderr);
  assert.equal(
    ps.stdout,
    `${obsAnswer(all('running'))}OTLP 127.0.0.1:${OBS_PORTS[0]}  Grafana http://127.0.0.1:${OBS_PORTS[1]}\n`,
  );
  assert.deepEqual(composeCalls(ps.log), []);
  const logs = await obsRun('logs', [obsAnswer(all('running'))]);
  assert.equal(logs.status, 0, logs.stderr);
  assert.deepEqual(
    composeCalls(logs.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    ),
    ['logs --no-color --tail 200'],
  );
  const stop = await obsRun('stop', [obsAnswer(all('running'))]);
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(stop.stdout, 'dev: observability group stopped; data is kept\n');
  assert.deepEqual(
    composeCalls(stop.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    ),
    ['stop --timeout 30'],
  );
});

test('OBG-20 OBG-22 up and restart succeed only when the group is ready, and name what is not', async () => {
  for (const [action, verb] of [
    ['up', 'up --detach --pull never'],
    ['restart', 'restart'],
  ]) {
    const ready = await obsRun(action, [obsAnswer(all('running'))]);
    assert.equal(ready.status, 0, `${action}: ${ready.stderr}`);
    assert.match(
      ready.stdout,
      new RegExp(`Grafana http://127\\.0\\.0\\.1:${OBS_PORTS[1]}\\n$`),
    );
    assert.deepEqual(
      composeCalls(ready.log).map(
        (line) => line.split('/compose.observability.yaml ')[1],
      ),
      [verb],
    );
    assert.match(
      ready.log,
      new RegExp(
        `^group ready ${OBS_PORTS[1]} ${tree}/\\.env\\.observability\\.grafana$`,
        'm',
      ),
    );
    const late = await obsRun(action, [obsAnswer(all('running'))], {
      ready: 'loki, tempo',
    });
    assert.notEqual(late.status, 0, action);
    assert.match(
      late.stderr,
      /the observability group is not ready: loki, tempo/,
      action,
    );
  }
});

test('OBG-23 no observability action removes, prunes or pulls', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await obsRun(action, [obsAnswer(all('running'))]);
    for (const line of result.log
      .split('\n')
      .filter((entry) => entry.startsWith('docker'))) {
      assert.doesNotMatch(
        line,
        / (down|rm|prune|pull)( |$)|--volumes|(^| )-v( |$)/,
        `${action}: ${line}`,
      );
    }
  }
});

test('OBG-38 query reads through the group itself, only after its ownership is confirmed', async () => {
  const running = [obsAnswer(all('running'))];
  for (const [kind, expression, path] of [
    [
      'logs',
      '{service_name="game-worker"}',
      'http://loki:3100/loki/api/v1/query_range?',
    ],
    ['traces', '{ name = "x" }', 'http://tempo:3200/api/search?'],
    ['trace', 'a'.repeat(32), `http://tempo:3200/api/traces/${'a'.repeat(32)}`],
    ['metrics', 'up', 'http://localhost:9090/api/v1/query?query=up'],
  ]) {
    writeFileSync(join(bin, 'members.json'), JSON.stringify(running));
    const result = await run([
      'service',
      'observability',
      'query',
      kind,
      expression,
    ]);
    assert.equal(result.status, 0, `${kind}: ${result.stderr}`);
    const calls = composeCalls(result.log).map(
      (line) => line.split('/compose.observability.yaml ')[1],
    );
    assert.equal(calls.length, 1, kind);
    assert.ok(
      calls[0].startsWith(`exec -T prometheus wget -qO- ${path}`),
      `${kind}: ${calls[0]}`,
    );
  }
  for (const rest of [
    [],
    ['logs'],
    ['logs', ''],
    ['users', 'x'],
    ['trace', 'not-an-id'],
    ['logs', 'x', 'y'],
  ]) {
    const result = await run(['service', 'observability', 'query', ...rest]);
    assert.notEqual(result.status, 0, rest.join(' '));
    assert.match(result.stderr, /query <logs\|traces\|trace\|metrics>/);
    assert.equal(result.log, '', rest.join(' '));
  }
  writeFileSync(join(bin, 'members.json'), JSON.stringify([null]));
  const foreign = await run([
    'service',
    'observability',
    'query',
    'metrics',
    'up',
  ]);
  assert.notEqual(foreign.status, 0);
  assert.deepEqual(composeCalls(foreign.log), []);
});

// Export activation in `pnpm dev` (OBG-24, OBG-25). The stand-in above and the setup are reused.
const TELEMETRY = [
  'DEPLOYMENT_ENVIRONMENT',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_SDK_DISABLED',
];
const APPS = [
  ['api-start', (log) => mainKeys(log, 'API-MAIN')],
  ['web', (log) => keysOf(log, 'pnpm exec next')],
];
const EXPORT_OFF =
  'dev: observability export is off (the observability group is not running); starting without it\n';

/** Launches one application with scripted ownership answers and a private TMPDIR that must be left empty. */
async function appRun(action, answers, scenario = owned(), extraEnv = {}) {
  writeFileSync(join(bin, 'members.json'), JSON.stringify(answers));
  writeFileSync(join(bin, 'members-env.log'), '');
  const scratch = mkdtempSync(join(tree, 'tmp-'));
  const result = await run(action.split(' '), scenario, {
    TMPDIR: scratch,
    OTEL_EXPORTER_OTLP_HEADERS: 'ambient',
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'ambient',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'ambient',
    OTEL_SDK_DISABLED: 'ambient',
    ...extraEnv,
  });
  assert.deepEqual(readdirSync(scratch), [], 'scratch is removed before exec');
  rmSync(scratch, { recursive: true });
  return result;
}

function assertDisabled(result, keys, name) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, EXPORT_OFF, name);
  assert.equal(result.stdout, '', name);
  const got = keys(result.log);
  for (const key of [...TELEMETRY, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

function withoutObservability(body) {
  const paths = ['.env.observability.ports', '.env.observability.grafana'].map(
    (path) => join(tree, path),
  );
  for (const path of paths) renameSync(path, `${path}.away`);
  return Promise.resolve()
    .then(body)
    .finally(() => {
      for (const path of paths) renameSync(`${path}.away`, path);
    });
}

test('OBG-24 without observability configuration the applications start with export off and no group call', async () => {
  await withoutObservability(async () => {
    for (const [action, keys] of APPS) {
      const result = await appRun(action, []);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.doesNotMatch(result.log, /^members .* collector /m);
      for (const key of TELEMETRY) assert.ok(!keys(result.log).has(key), key);
    }
  });
});

test('OBG-24 OBG-25 a running Collector adds exactly the three telemetry fields and never a Grafana credential', async () => {
  for (const [action, keys] of APPS) {
    const off = await appRun(action, [obsAnswer(all('exited'))]);
    assertDisabled(off, keys, `${action}: stopped`);
    const on = await appRun(action, [obsAnswer(all('running'))]);
    assert.equal(on.status, 0, on.stderr);
    assert.equal(on.stderr, '');
    assert.equal(on.stdout, '');
    assert.deepEqual(
      [...keys(on.log)].filter((key) => !keys(off.log).has(key)).sort(),
      TELEMETRY,
      action,
    );
    for (const key of keys(off.log)) assert.ok(keys(on.log).has(key), key);
    for (const key of [
      'OTEL_EXPORTER_OTLP_HEADERS',
      'GF_SECURITY_ADMIN_PASSWORD',
      'GF_SECURITY_ADMIN_USER',
      'OTLP_PORT',
      'GRAFANA_PORT',
    ])
      assert.ok(!keys(on.log).has(key), `${action}: ${key}`);
  }
});

test('OBG-24 a stopped, absent or foreign group starts the applications with export off and one line', async () => {
  for (const [action, keys] of APPS) {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      [
        'collector stopped',
        obsAnswer(['exited', 'running', 'running', 'running', 'running']),
      ],
      ['foreign', null],
    ])
      assertDisabled(
        await appRun(action, [answer]),
        keys,
        `${action}: ${name}`,
      );
  }
});

// `play worker`. Its role already says OTEL_SDK_DISABLED=true, so only the other two fields are new.
const ENDPOINT_FIELDS = TELEMETRY.filter((key) => key !== 'OTEL_SDK_DISABLED');
const WORKER_CREDENTIALS = [
  'DATABASE_URL',
  'PAYLOAD_CODEC_KEYS',
  'REDIS_URL',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'MODELS_API_KEY',
];

function ownedObjects(port) {
  return {
    volume: {
      name: `${project}_objects-data`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.volume': 'objects-data',
      },
    },
    network: {
      name: `${project}_objects`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.network': 'objects',
      },
    },
    container: {
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.service': 'objects',
        'com.docker.compose.project.working_dir': tree,
        'com.docker.compose.project.config_files': `${tree}/compose.objects.yaml`,
        'com.docker.compose.container-number': '1',
        'com.docker.compose.oneoff': 'False',
      },
      ports: { '8333/tcp': [{ HostIp: '127.0.0.1', HostPort: port }] },
      mounts: [
        {
          Type: 'volume',
          Name: `${project}_objects-data`,
          Destination: '/data',
        },
        {
          Type: 'bind',
          Source: `${tree}/.offscreen-dev-runtime/objects/s3.json`,
          Destination: '/etc/offscreen/s3.json',
          RW: false,
        },
      ],
      networks: { [`${project}_objects`]: {} },
      status: 'running',
      health: { Status: 'healthy' },
    },
  };
}

/** A docker stub that, unlike the shared one, answers for all four services `play` checks at once. */
function playDockerStub(objectsPort) {
  const dir = join(bin, 'play');
  mkdirSync(dir, { recursive: true });
  const services = {
    postgres: owned(),
    redis: ownedRedis(),
    temporal: ownedTemporal(),
    objects: ownedObjects(objectsPort),
  };
  const volumes = [];
  const networks = [];
  const cases = [];
  const answer = (pattern, file, value) => {
    writeFileSync(join(dir, file), `${JSON.stringify(value)}\n`);
    cases.push(`${pattern}) cat "$dir/play/${file}" ;;`);
  };
  Object.entries(services).forEach(([service, state], index) => {
    const id = 'abcd'[index].repeat(12);
    for (const [kind, list] of [
      ['volume', volumes],
      ['network', networks],
    ]) {
      const resource = state[kind];
      if (!resource) continue;
      list.push(resource.name);
      answer(
        `*" ${kind} inspect "*" ${resource.name} "*`,
        `${service}.${kind}`,
        resource,
      );
    }
    answer(
      `*" container inspect "*" ${id} "*`,
      `${service}.container`,
      state.container,
    );
    cases.push(`*"service=${service} "*|*"-${service}-1\\$ "*) echo ${id} ;;`);
  });
  return `dir="$(dirname "$0")"
echo "docker $*" >> "$dir/receipts.log"
if [ -f "$dir/dockerfail" ]; then fail="$(cat "$dir/dockerfail")"
  case " $* " in *"$fail"*) exit 1 ;; esac; fi
case " $* " in
" context inspect "*) echo 'unix:///var/run/docker.sock|false' ;;
*" volume ls "*) printf '%s\\n' ${volumes.join(' ')} ;;
*" network ls "*) printf '%s\\n' ${networks.join(' ')} ;;
*" port postgres 5432 "*) echo 127.0.0.1:${ports.pg} ;;
${cases.join('\n')}
esac`;
}

let objectsPort;

/**
 * Live-mode story play (fake provider key, no call is made) so the Worker holds every credential it
 * can. The play files are removed again: they would also change what the API role receives.
 */
async function withPlayWorker(body) {
  await configured();
  await temporalConfigured();
  if (!objectsPort) {
    objectsPort = await freePort();
    setupService(tree, 'objects', { port: objectsPort });
    mkdirSync(join(tree, 'apps/worker/dist'), { recursive: true });
    writeFileSync(
      join(tree, 'apps/worker/dist/main.js'),
      `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'WORKER-MAIN sdk-disabled=' + process.env.OTEL_SDK_DISABLED + ' ' + Object.keys(process.env).sort().join(',') + '\\n');`,
    );
  }
  setupPlay(tree, await freePort());
  const playFiles = [
    '.env.play',
    '.env.play.provider',
    '.env.play.route.json',
  ].map((name) => join(tree, name));
  writeFileSync(playFiles[1], 'MODELS_API_KEY=fake-key\n', { mode: 0o600 });
  writeFileSync(
    playFiles[2],
    JSON.stringify({
      transport: 'live',
      routeId: 'live-test',
      routeVersion: '1',
      supplier: 'openrouter',
      providerId: 'openai',
      modelId: 'openai/gpt-4o-mini',
      issuer: 'dev',
      billingNamespace: 'dev',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      priceVersion: 'dev-1',
      unitPrices: {
        inputMicrousdPerMillionTokens: '150000',
        outputMicrousdPerMillionTokens: '600000',
      },
      maxInputTokensPerStep: 128_000,
      maxPhysicalDispatches: 1,
      maxOutputTokensPerStep: 8192,
      capMicrousd: {
        initialization: '300000',
        opening: '250000',
        continuation: '200000',
      },
    }),
    { mode: 0o600 },
  );
  const shared = join(bin, 'docker');
  renameSync(shared, `${shared}.shared`);
  stub('docker', playDockerStub(objectsPort));
  try {
    await body();
  } finally {
    renameSync(`${shared}.shared`, shared);
    for (const path of playFiles) rmSync(path, { force: true });
  }
}

function assertWorkerExportOff(result, name, stderr) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, stderr, name);
  assert.match(result.log, /^WORKER-MAIN sdk-disabled=true /m, name);
  const got = mainKeys(result.log, 'WORKER-MAIN');
  for (const key of [...ENDPOINT_FIELDS, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

test('OBG-24 the play worker gets the endpoint and deployment from a running Collector', async () => {
  await withPlayWorker(async () => {
    const off = await appRun('play worker', [obsAnswer(all('exited'))]);
    const on = await appRun('play worker', [obsAnswer(all('running'))]);
    assert.equal(on.status, 0, on.stderr);
    assert.equal(on.stderr, '');
    assert.equal(on.stdout, '');
    assert.match(on.log, /^WORKER-MAIN sdk-disabled=false /m);
    const offKeys = mainKeys(off.log, 'WORKER-MAIN');
    const onKeys = mainKeys(on.log, 'WORKER-MAIN');
    assert.deepEqual(
      [...onKeys].filter((key) => !offKeys.has(key)).sort(),
      ENDPOINT_FIELDS,
    );
    for (const key of offKeys) assert.ok(onKeys.has(key), key);
    for (const key of WORKER_CREDENTIALS)
      assert.ok(onKeys.has(key), `worker: ${key}`);
    const group = readFileSync(join(bin, 'members-env.log'), 'utf8');
    for (const key of WORKER_CREDENTIALS)
      assert.ok(!group.includes(key), `group child: ${key}`);
  });
});

test('OBG-24 the play worker launches with export off when the group is not running or not configured', async () => {
  await withPlayWorker(async () => {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      ['foreign', null],
    ])
      assertWorkerExportOff(
        await appRun('play worker', [answer]),
        name,
        EXPORT_OFF,
      );
    await withoutObservability(async () => {
      const result = await appRun('play worker', []);
      assertWorkerExportOff(result, 'not configured', '');
      assert.doesNotMatch(result.log, /^members .* collector /m);
    });
  });
});

// The story Worker's agent tracing activation (OBP-11, OBP-12). The stand-ins above answer for Phoenix.
const AGENT_TRACING = ['AGENT_TRACING_API_KEY', 'AGENT_TRACING_ENDPOINT'];
const PHOENIX_INGEST_KEY = 'a'.repeat(43);
const tracingOff = (reason) =>
  `dev: agent tracing is off (${reason}); starting without it\n`;

function writePhoenixIngest(
  body = `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\n`,
  mode = 0o600,
) {
  const path = join(tree, '.env.phoenix.ingest');
  rmSync(path, { force: true });
  writeFileSync(path, body, { mode });
  chmodSync(path, mode);
}

/** Starts the Worker with the observability group stopped and the given Phoenix answers. */
function workerRun(phoenixMembers, accepts = 'accepted') {
  writeFileSync(
    join(bin, 'phoenix-members.json'),
    JSON.stringify(phoenixMembers),
  );
  writeFileSync(join(bin, 'phoenix-accepts.json'), JSON.stringify(accepts));
  rmSync(join(bin, 'phoenix-key'), { force: true });
  return appRun('play worker', [obsAnswer(all('exited'))]);
}

function assertTracingOff(result, name, reason) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, `${EXPORT_OFF}${tracingOff(reason)}`, name);
  const got = mainKeys(result.log, 'WORKER-MAIN');
  for (const key of AGENT_TRACING) assert.ok(!got.has(key), `${name}: ${key}`);
  assert.ok(!result.log.includes(PHOENIX_INGEST_KEY), name);
}

test('OBP-11 without an ingest key file the worker starts untraced, silently and without asking Phoenix', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    const result = await workerRun([PHX('running')]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, EXPORT_OFF);
    assert.doesNotMatch(result.log, /^(members .* phoenix haproxy|phoenix )/m);
    for (const key of AGENT_TRACING)
      assert.ok(!mainKeys(result.log, 'WORKER-MAIN').has(key), key);
  });
});

test('OBP-11 OBP-12 a running Phoenix that accepts the key gives the worker alone the endpoint and key', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    writePhoenixIngest();
    try {
      const on = await workerRun([PHX('running')]);
      assert.equal(on.status, 0, on.stderr);
      assert.equal(on.stderr, EXPORT_OFF);
      assert.deepEqual(
        [...mainKeys(on.log, 'WORKER-MAIN')]
          .filter((key) => key.startsWith('AGENT_TRACING'))
          .sort(),
        AGENT_TRACING,
      );
      assert.equal(
        readFileSync(join(bin, 'phoenix-key'), 'utf8'),
        PHOENIX_INGEST_KEY,
      );
      assert.match(
        on.log,
        new RegExp(`^phoenix accepts ${phoenixPort} key=set$`, 'm'),
      );
      assert.ok(!(on.log + on.stdout + on.stderr).includes(PHOENIX_INGEST_KEY));
      for (const [action, keys] of APPS) {
        const app = await appRun(action, [obsAnswer(all('exited'))]);
        assert.equal(app.status, 0, app.stderr);
        for (const key of [
          ...AGENT_TRACING,
          'PHOENIX_SECRET',
          'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
          'PHOENIX_API_KEY',
        ])
          assert.ok(!keys(app.log).has(key), `${action}: ${key}`);
      }
      for (const key of [
        'PHOENIX_SECRET',
        'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
        'PHOENIX_API_KEY',
      ])
        assert.ok(!mainKeys(on.log, 'WORKER-MAIN').has(key), key);
    } finally {
      rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    }
  });
});

test('OBP-11 a stopped, foreign or key-refusing Phoenix, or an invalid key file, starts the worker untraced and says why', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    try {
      writePhoenixIngest();
      for (const [name, members] of [
        ['absent', [PHX('absent')]],
        ['stopped', [PHX('exited')]],
        ['relay stopped', [PHX('running', 'exited')]],
        ['foreign', [null]],
      ])
        assertTracingOff(
          await workerRun(members),
          name,
          'Phoenix is not running',
        );
      assertTracingOff(
        await workerRun([PHX('running')], 'refused'),
        'refused',
        'Phoenix refused the key in .env.phoenix.ingest; save a current system key there',
      );
      assertTracingOff(
        await workerRun([PHX('running')], 'unreachable'),
        'unreachable',
        'Phoenix did not answer',
      );
      for (const [name, body, mode] of [
        ['loose mode', `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\n`, 0o644],
        [
          'extra entry',
          `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\nOTHER=1\n`,
          0o600,
        ],
        ['bad key', 'PHOENIX_API_KEY=has space\n', 0o600],
      ]) {
        writePhoenixIngest(body, mode);
        const result = await workerRun([PHX('running')]);
        assertTracingOff(result, name, '.env.phoenix.ingest is invalid');
        assert.doesNotMatch(result.log, /^phoenix accepts/m, name);
      }
    } finally {
      rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    }
  });
});

const HOSTILE_INSPECTION = {
  DEV_INSPECTORS: 'ambient',
  PREVIEW_REDIS_URL: 'ambient',
  PREVIEW_SUBSCRIBER_REDIS_URL: 'ambient',
  OFFSCREEN_DEV_WORKBENCH: '1',
};
const SCRIPTS = ['dev.sh', 'dev-actions.sh'];

/** Appends one line to a fixture role file for the duration of `body`. */
async function withRoleLine(name, line, body) {
  const path = join(tree, name);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, `${original}${line}\n`);
  try {
    await body();
  } finally {
    writeFileSync(path, original);
  }
}

async function launch(action, script) {
  writeFileSync(join(bin, 'members.json'), '[null]');
  const result = await run(
    action.split(' '),
    owned(),
    HOSTILE_INSPECTION,
    script,
  );
  assert.equal(result.status, 0, `${script} ${action}: ${result.stderr}`);
  return result;
}

test('inherited inspection settings reach neither the API nor Web', async () => {
  for (const script of SCRIPTS) {
    const api = mainKeys((await launch('api-start', script)).log, 'API-MAIN');
    assert.ok(!api.has('DEV_INSPECTORS'), script);
    assert.ok(!api.has('PREVIEW_SUBSCRIBER_REDIS_URL'), script);
    const web = keysOf((await launch('web', script)).log, 'pnpm exec next');
    assert.ok(!web.has('OFFSCREEN_DEV_WORKBENCH'), script);
  }
});

test('the role files turn inspection on for the API and Web, and never preview', async () => {
  await withRoleLine('.env.web', 'OFFSCREEN_DEV_WORKBENCH=1', async () => {
    const web = keysOf((await launch('web')).log, 'pnpm exec next');
    assert.ok(web.has('OFFSCREEN_DEV_WORKBENCH'));
  });
  await withPlayWorker(() =>
    withRoleLine('.env.api', 'DEV_INSPECTORS=fixture-user', async () => {
      for (const script of SCRIPTS) {
        const api = mainKeys(
          (await launch('api-start', script)).log,
          'API-MAIN',
        );
        assert.ok(api.has('DEV_INSPECTORS'), script);
        assert.ok(api.has('OFFSCREEN_DEPLOYMENT'), script);
        assert.ok(!api.has('PREVIEW_SUBSCRIBER_REDIS_URL'), script);

        const worker = mainKeys(
          (await launch('play worker', script)).log,
          'WORKER-MAIN',
        );
        for (const key of WORKER_CREDENTIALS)
          assert.ok(worker.has(key), `${script}: ${key}`);
        for (const key of [
          'DEV_INSPECTORS',
          'PREVIEW_REDIS_URL',
          'PREVIEW_SUBSCRIBER_REDIS_URL',
        ])
          assert.ok(!worker.has(key), `${script}: ${key}`);
      }
    }),
  );
});

test('an inspector list without story play stops the API', async () => {
  await withRoleLine('.env.api', 'DEV_INSPECTORS=fixture-user', async () => {
    const result = await run(['api-start']);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.log, /API-MAIN/);
    assert.doesNotMatch(result.stderr, /fixture-user/);
  });
});
