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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createHttp } from 'node:http';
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

function freePort() {
  return new Promise((resolve) => {
    const probe = createTcp();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(String(port)));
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
    'infra/development/host-identity.mjs',
    'infra/development/observability-identity.mjs',
    'infra/development/docker-identity.mjs',
    'infra/development/phoenix-ownership.mjs',
    'compose.phoenix.yaml',
    'infra/development/phoenix-haproxy.cfg',
  ])
    copyFileSync(join(repo, file), join(tree, file));
  writeFileSync(join(tree, 'compose.yaml'), 'services: {}\n');
  // The "applications" report which environment variable names they received.
  const names = `Object.keys(process.env).sort().join(',')`;
  writeFileSync(
    join(tree, 'packages/foundation/db/dist/src/migrations/cli.js'),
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
  if (phoenixVersionServer)
    await new Promise((resolve) => phoenixVersionServer.close(resolve));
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

test('db and stop use explicit selection, preserve data and verify the selected resource first', async () => {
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

test('migrate hands the migrator only the migrator role plus the minimal host variables', async () => {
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

test('api-start admits the API role and identity in a clean child and runs node directly', async () => {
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

test('web admits only its role after authenticated API readiness and starts Next directly', async () => {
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

test('dev checks the database, then hands the watch loop to turbo without credentials', async () => {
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

test('an unconfigured redis refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'redis', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service redis setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('service redis setup forwards one port, creates only local files and never overwrites', async () => {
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

const PHOENIX_IMAGE =
  'docker.io/arizephoenix/phoenix@sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd';
const HAPROXY_IMAGE =
  'docker.io/library/haproxy@sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82';
const PHOENIX_APP_ID = 'c'.repeat(64);
const PHOENIX_RELAY_ID = 'd'.repeat(64);
const PHOENIX_BACKEND_NET_ID = 'b'.repeat(64);
const PHOENIX_INGRESS_NET_ID = 'e'.repeat(64);
const PHOENIX_FOREIGN_ID = 'f'.repeat(64);
const PHOENIX_MEMORY = 768 * 1024 * 1024;
const HAPROXY_MEMORY = 128 * 1024 * 1024;
let phoenixPort;
let phoenixProject;
let phoenixVersionServer;

function phoenixMember(service, id, extra = {}) {
  const relay = service === 'haproxy';
  const projectName = phoenixProject ?? `${project}-phoenix`;
  const port = phoenixPort ?? '59206';
  const backendNet = `${projectName}_phoenix-backend`;
  const ingressNet = `${projectName}_phoenix-ingress`;
  const status = extra.status ?? 'running';
  const running = status === 'running';
  const endpoint = (netId) =>
    running
      ? { NetworkID: netId, EndpointID: 'a'.repeat(64) }
      : { NetworkID: '' };
  return {
    id,
    name: `/${projectName}-${service}-1`,
    labels: {
      'com.docker.compose.project': projectName,
      'com.docker.compose.service': service,
      'com.docker.compose.project.working_dir': tree,
      'com.docker.compose.project.config_files': `${tree}/compose.phoenix.yaml`,
      'com.docker.compose.container-number': '1',
      'com.docker.compose.oneoff': 'False',
    },
    image: relay ? HAPROXY_IMAGE : PHOENIX_IMAGE,
    user: relay ? 'haproxy' : '65532',
    ports: relay
      ? { '6006/tcp': [{ HostIp: '127.0.0.1', HostPort: port }] }
      : {},
    mounts: relay
      ? [
          {
            Type: 'bind',
            Source: `${tree}/infra/development/phoenix-haproxy.cfg`,
            Destination: '/usr/local/etc/haproxy/haproxy.cfg',
            RW: false,
          },
        ]
      : [
          { Type: 'tmpfs', Destination: '/data' },
          { Type: 'tmpfs', Destination: '/tmp' },
        ],
    tmpfs: relay
      ? {}
      : {
          '/data': 'uid=65532,gid=65532,mode=0700,size=192m',
          '/tmp': 'size=32m',
        },
    networks: relay
      ? {
          [backendNet]: endpoint(PHOENIX_BACKEND_NET_ID),
          [ingressNet]: endpoint(PHOENIX_INGRESS_NET_ID),
        }
      : { [backendNet]: endpoint(PHOENIX_BACKEND_NET_ID) },
    privileged: false,
    capDrop: ['ALL'],
    capAdd: [],
    readonlyRootfs: true,
    securityOpt: ['no-new-privileges:true'],
    sysctls: { 'net.ipv4.ip_forward': '0' },
    memory: relay ? HAPROXY_MEMORY : PHOENIX_MEMORY,
    status,
    health: null,
    ...extra,
  };
}

function ownedPhoenix(overrides = {}) {
  phoenixProject = `${project}-phoenix`;
  const backend = {
    id: PHOENIX_BACKEND_NET_ID,
    name: `${phoenixProject}_phoenix-backend`,
    labels: {
      'com.docker.compose.project': phoenixProject,
      'com.docker.compose.network': 'phoenix-backend',
    },
    driver: 'bridge',
    internal: true,
    enableIPv6: false,
    options: { 'com.docker.network.bridge.gateway_mode_ipv4': 'isolated' },
    containers: {
      [PHOENIX_APP_ID]: {},
      [PHOENIX_RELAY_ID]: {},
    },
  };
  const ingress = {
    id: PHOENIX_INGRESS_NET_ID,
    name: `${phoenixProject}_phoenix-ingress`,
    labels: {
      'com.docker.compose.project': phoenixProject,
      'com.docker.compose.network': 'phoenix-ingress',
    },
    driver: 'bridge',
    internal: false,
    enableIPv6: false,
    options: {},
    containers: { [PHOENIX_RELAY_ID]: {} },
  };
  return structuredClone({
    ctxhost: 'unix:///var/run/docker.sock',
    'ps-phoenix': PHOENIX_APP_ID,
    'ps-haproxy': PHOENIX_RELAY_ID,
    'ls-phoenix': PHOENIX_APP_ID,
    'ls-haproxy': PHOENIX_RELAY_ID,
    networks: `other\n${phoenixProject}_phoenix-backend\n${phoenixProject}_phoenix-ingress`,
    'networks-ls': `${PHOENIX_BACKEND_NET_ID}|${phoenixProject}_phoenix-backend\n${PHOENIX_INGRESS_NET_ID}|${phoenixProject}_phoenix-ingress`,
    'holders-phoenix-backend': `${PHOENIX_APP_ID}\n${PHOENIX_RELAY_ID}`,
    'holders-phoenix-ingress': PHOENIX_RELAY_ID,
    'network-phoenix-backend': backend,
    'network-phoenix-ingress': ingress,
    [`container-${PHOENIX_APP_ID}`]: phoenixMember(
      'phoenix',
      PHOENIX_APP_ID,
      overrides.phoenix,
    ),
    [`container-${PHOENIX_RELAY_ID}`]: phoenixMember(
      'haproxy',
      PHOENIX_RELAY_ID,
      overrides.haproxy,
    ),
    ps: '',
    ls: '',
    container: phoenixMember('phoenix', PHOENIX_APP_ID),
    ...overrides.scenario,
  });
}

const ABSENT_PHOENIX = () =>
  ownedPhoenix({
    scenario: {
      'ps-phoenix': '',
      'ps-haproxy': '',
      'ls-phoenix': '',
      'ls-haproxy': '',
      [`container-${PHOENIX_APP_ID}`]: 'null',
      [`container-${PHOENIX_RELAY_ID}`]: 'null',
      networks: 'other',
      'networks-ls': 'other',
      'network-phoenix-backend': 'null',
      'network-phoenix-ingress': 'null',
      'holders-phoenix-backend': null,
      'holders-phoenix-ingress': null,
    },
  });

const PHOENIX_COMPOSE = (verb) =>
  new RegExp(
    `docker --context ctx compose --project-name ${project}-phoenix --project-directory ${tree} --env-file ${tree}/\\.env\\.phoenix\\.ports -f ${tree}/compose\\.phoenix\\.yaml ${verb}`,
  );

async function configuredPhoenix() {
  if (!phoenixPort) {
    const portsFile = join(tree, '.env.phoenix.ports');
    if (existsSync(portsFile)) {
      phoenixPort = readFileSync(portsFile, 'utf8').match(
        /PHOENIX_PORT=(\S+)/,
      )[1];
    } else {
      phoenixPort = await freePort();
      setupService(tree, 'phoenix', { port: phoenixPort });
    }
    phoenixVersionServer = createHttp((req, res) => {
      if (req.url === '/arize_phoenix_version') res.end('22.1.0');
      else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise((resolve, reject) => {
      phoenixVersionServer.on('error', reject);
      phoenixVersionServer.listen(Number(phoenixPort), '127.0.0.1', resolve);
    });
  }
}

test('an unconfigured phoenix refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'phoenix', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service phoenix setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('service phoenix setup forwards one port and never overwrites', async () => {
  const port = await freePort();
  const created = await run(['service', 'phoenix', 'setup', port]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const again = await run(['service', 'phoenix', 'setup', await freePort()]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
});

test('phoenix up, ps, logs and stop verify the owned pair first and run one literal Compose call', async () => {
  await configuredPhoenix();
  const exited = ownedPhoenix({
    phoenix: { status: 'exited' },
    haproxy: { status: 'exited' },
  });
  for (const [action, tail, scenario] of [
    ['up', 'up -d --wait phoenix haproxy', ownedPhoenix()],
    ['ps', null, ownedPhoenix()],
    ['logs', 'logs --tail 200 phoenix haproxy', ownedPhoenix()],
    ['stop', 'stop phoenix haproxy', exited],
  ]) {
    const result = await run(['service', 'phoenix', action], scenario);
    assert.equal(result.status, 0, `${action}: ${result.stderr}`);
    if (tail) assert.match(result.log, PHOENIX_COMPOSE(tail), action);
    else assert.doesNotMatch(result.log, / compose --project-name /);
    assert.doesNotMatch(result.log, / down |-v\b|prune|--remove-orphans/);
    if (action === 'stop') assert.match(result.stderr, /discard stored traces/);
  }
});

test('phoenix actions refuse a foreign, partial, or ambiguous pair without mutation', async () => {
  await configuredPhoenix();
  const mutate = (change) => {
    const scenario = ownedPhoenix();
    change(scenario);
    return scenario;
  };
  const cases = {
    'half pair': mutate((s) => {
      s['ps-haproxy'] = '';
      s['ls-haproxy'] = '';
      s[`container-${PHOENIX_RELAY_ID}`] = 'null';
    }),
    'wrong phoenix image': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].image = 'other@sha256:deadbeef';
    }),
    'extra published port on phoenix': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].ports = {
        '6006/tcp': [{ HostIp: '127.0.0.1', HostPort: '1' }],
      };
    }),
    'wrong relay port': mutate((s) => {
      s[`container-${PHOENIX_RELAY_ID}`].ports = {
        '6006/tcp': [{ HostIp: '127.0.0.1', HostPort: '9999' }],
      };
    }),
    'backend not internal': mutate((s) => {
      s['network-phoenix-backend'].internal = false;
    }),
    'backend gateway': mutate((s) => {
      delete s['network-phoenix-backend'].options[
        'com.docker.network.bridge.gateway_mode_ipv4'
      ];
    }),
    'foreign phoenix project': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].labels['com.docker.compose.project'] =
        'other';
    }),
    'extra backend holder': mutate((s) => {
      s['holders-phoenix-backend'] =
        `${PHOENIX_APP_ID}\n${PHOENIX_RELAY_ID}\n${PHOENIX_FOREIGN_ID}`;
      s['network-phoenix-backend'].containers[PHOENIX_FOREIGN_ID] = {};
    }),
    'extra ingress holder': mutate((s) => {
      s['holders-phoenix-ingress'] =
        `${PHOENIX_RELAY_ID}\n${PHOENIX_FOREIGN_ID}`;
      s['network-phoenix-ingress'].containers[PHOENIX_FOREIGN_ID] = {};
    }),
    'mismatched backend network id': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].networks[
        `${phoenixProject}_phoenix-backend`
      ].NetworkID = 'a'.repeat(64);
    }),
    'extra capability': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].capAdd = ['NET_ADMIN'];
    }),
    'writable root filesystem': mutate((s) => {
      s[`container-${PHOENIX_RELAY_ID}`].readonlyRootfs = false;
    }),
    'privilege escalation allowed': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].securityOpt = [];
    }),
    'root user': mutate((s) => {
      s[`container-${PHOENIX_RELAY_ID}`].user = '';
    }),
    'wrong memory limit': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].memory = 0;
    }),
    'unbounded tmpfs': mutate((s) => {
      s[`container-${PHOENIX_APP_ID}`].tmpfs['/tmp'] = '';
    }),
    'paused member without a network id': mutate((s) => {
      const app = s[`container-${PHOENIX_APP_ID}`];
      app.status = 'paused';
      app.networks[`${phoenixProject}_phoenix-backend`].NetworkID = '';
    }),
  };
  for (const [name, scenario] of Object.entries(cases)) {
    for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
      const result = await run(['service', 'phoenix', action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name /,
        `${action}: ${name}`,
      );
    }
  }
  const secretsPath = join(tree, '.env.phoenix');
  const savedSecrets = readFileSync(secretsPath, 'utf8');
  writeFileSync(
    secretsPath,
    'PHOENIX_SECRET=short\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=x\n',
  );
  const invalidUp = await run(['service', 'phoenix', 'up'], ownedPhoenix());
  assert.notEqual(invalidUp.status, 0);
  assert.equal(invalidUp.log, '');
  writeFileSync(secretsPath, savedSecrets);
});

test('phoenix inspect accepts stopped or created pairs without compose', async () => {
  await configuredPhoenix();
  for (const status of ['exited', 'created']) {
    const scenario = ownedPhoenix({
      phoenix: { status },
      haproxy: { status },
    });
    const result = await run(['service', 'phoenix', 'ps'], scenario);
    assert.equal(result.status, 0, `${status}: ${result.stderr}`);
    assert.doesNotMatch(result.log, / compose --project-name /);
    assert.match(result.stdout, new RegExp(`phoenix - ${status}`));
  }
});

test('phoenix up and restart require both members running and version 22.1.0', async () => {
  await configuredPhoenix();
  const up = await run(['service', 'phoenix', 'up'], ownedPhoenix());
  assert.equal(up.status, 0, up.stderr);
  assert.match(up.log, PHOENIX_COMPOSE('up -d --wait phoenix haproxy'));

  const asymmetric = ownedPhoenix({
    phoenix: { status: 'running' },
    haproxy: { status: 'exited' },
  });
  const badRestart = await run(['service', 'phoenix', 'restart'], asymmetric);
  assert.notEqual(badRestart.status, 0);
  assert.match(badRestart.stderr, /did not leave both members running/);
});

test('phoenix version wait refuses wrong, oversized, truncated and slow responses', async () => {
  const { waitForPhoenixVersion } = await import('./phoenix-ownership.mjs');
  const responses = {
    'wrong version': (res) => res.end('22.0.0'),
    'error status': (res) => {
      res.statusCode = 503;
      res.end('22.1.0');
    },
    oversized: (res) => res.end('22.1.0' + ' '.repeat(200)),
    truncated: (res) => {
      res.writeHead(200, { 'content-length': '64' });
      res.write('22.1.0', () => res.destroy());
    },
    'slow trickle': (res) => {
      res.writeHead(200);
      const drip = setInterval(() => res.write(' '), 50);
      res.on('close', () => clearInterval(drip));
    },
  };
  for (const [name, respond] of Object.entries(responses)) {
    const server = createHttp((req, res) => respond(res));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const startedAt = Date.now();
    const ready = await waitForPhoenixVersion(server.address().port, {
      attemptMs: 200,
      totalMs: 500,
      pauseMs: 50,
    });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    assert.equal(ready, false, name);
    assert.ok(Date.now() - startedAt < 3000, `${name}: bounded`);
  }
});

test('phoenix ps and stop succeed when no pair exists', async () => {
  await configuredPhoenix();
  for (const action of ['ps', 'stop']) {
    const result = await run(['service', 'phoenix', action], ABSENT_PHOENIX());
    assert.equal(result.status, 0, `${action}: ${result.stderr}`);
    assert.doesNotMatch(result.stdout, /present/);
    assert.doesNotMatch(result.log, / compose --project-name /);
  }
});

test('phoenix stop verifies both members are stopped or created', async () => {
  await configuredPhoenix();
  const half = ownedPhoenix({
    phoenix: { status: 'exited' },
    haproxy: { status: 'running' },
  });
  const fail = await run(['service', 'phoenix', 'stop'], half);
  assert.notEqual(fail.status, 0);
  assert.match(fail.stderr, /stop did not complete/);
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
const TEMPORAL_FILE = () => join(tree, '.env.temporal.ports');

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
  const WD = 'com.docker.compose.project.working_dir';
  const CF = 'com.docker.compose.project.config_files';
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
      c.labels[WD] = unc(tree, 'Other');
    },
    'label of another path': (c) => {
      c.labels[CF] = unc('/elsewhere/compose.yaml', 'Real');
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

// The observability launcher actions. Custody itself is covered by observability-custody.test.mjs, so
// here the helper is a scripted stand-in that records its argv and whether the group lock was held.
const OBS = ['collector', 'prometheus', 'loki', 'tempo', 'grafana'];
const OBS_PORTS = ['24317', '23000'];
const obsId = (i) => String(i + 1).repeat(64);
const obsAnswer = (statuses, ids = OBS.map((_, i) => obsId(i))) =>
  `${OBS.map((name, i) =>
    statuses[i] === 'absent'
      ? `${name} - absent none\n`
      : `${name} ${ids[i]} ${statuses[i]} none\n`,
  ).join('')}ok\n`;
const all = (status) => OBS.map(() => status);
const obsLock = () => join(tree, '.offscreen-dev-runtime/observability/lock');

/** `answers` are the helper's successive custody replies; null is a refusal. */
function obsRun(action, answers = [], { health = true, fail } = {}) {
  writeFileSync(join(bin, 'custody.json'), JSON.stringify(answers));
  writeFileSync(join(bin, 'health.json'), JSON.stringify(health));
  rmSync(join(bin, 'dockerfail'), { force: true });
  if (fail) writeFileSync(join(bin, 'dockerfail'), fail);
  return run(['service', 'observability', ...action.split(' ')]).finally(() =>
    rmSync(join(bin, 'dockerfail'), { force: true }),
  );
}
const mutations = / compose |container stop| logs /;

test('observability actions need explicit setup and strict arity before any Docker call', async () => {
  writeFileSync(
    join(tree, 'infra/development/observability-custody.mjs'),
    `import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const bin = ${JSON.stringify(bin)};
const [mode, ...args] = process.argv.slice(2);
const locked = spawnSync('flock', ['-n', ${JSON.stringify(obsLock())}, 'true']).status === 1;
appendFileSync(bin + '/receipts.log', ['custody', mode, ...args, 'locked=' + locked].join(' ') + '\\n');
appendFileSync(bin + '/custody-env.log', Object.keys(process.env).sort().join(',') + '\\n');
if (mode === 'health') {
  if (!JSON.parse(readFileSync(bin + '/health.json'))) process.exit(1);
  process.stdout.write('ok\\n');
} else {
  const answers = JSON.parse(readFileSync(bin + '/custody.json'));
  const answer = answers.shift();
  writeFileSync(bin + '/custody.json', JSON.stringify(answers));
  if (typeof answer !== 'string') process.exit(1);
  process.stdout.write(answer);
}
`,
  );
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

test('ps, logs and stop use structural custody and exact IDs, never Compose or activation', async () => {
  const key = join(tree, '.offscreen-dev-runtime/observability/server.key');
  const original = readFileSync(key);
  writeFileSync(key, 'broken');
  try {
    const partial = ['running', 'absent', 'exited', 'paused', 'restarting'];
    const ps = await obsRun('ps', [obsAnswer(partial)]);
    assert.equal(ps.status, 0, ps.stderr);
    assert.equal(
      ps.stdout,
      [
        `collector ${obsId(0)} running none port=127.0.0.1:${OBS_PORTS[0]}`,
        'prometheus - absent none',
        `loki ${obsId(2)} exited none`,
        `tempo ${obsId(3)} paused none`,
        `grafana ${obsId(4)} restarting none configured-port=127.0.0.1:${OBS_PORTS[1]}`,
        '',
      ].join('\n'),
    );
    assert.match(
      ps.log,
      new RegExp(
        `^custody inspect ${tree} ctx ${project} ${OBS_PORTS.join(' ')} locked=false\n$`,
      ),
    );
    const logs = await obsRun('logs', [obsAnswer(partial)]);
    assert.equal(logs.status, 0, logs.stderr);
    assert.deepEqual(
      logs.log.split('\n').filter((line) => line.startsWith('docker ')),
      [0, 2, 3, 4].map(
        (i) => `docker --context ctx logs --tail 200 ${obsId(i)}`,
      ),
    );
    const settled = ['exited', 'absent', 'exited', 'exited', 'exited'];
    const stop = await obsRun('stop', [obsAnswer(partial), obsAnswer(settled)]);
    assert.equal(stop.status, 0, stop.stderr);
    assert.deepEqual(
      stop.log.split('\n').filter((line) => line.startsWith('docker ')),
      [
        `docker --context ctx container stop --time 30 ${[0, 3, 4].map(obsId).join(' ')}`,
      ],
    );
    assert.equal(stop.log.match(/custody inspect .* locked=true/g).length, 2);
    const absent = await obsRun('stop', [obsAnswer(all('absent'))]);
    assert.equal(absent.status, 0, absent.stderr);
    assert.doesNotMatch(absent.log, mutations);
    const still = await obsRun('stop', [
      obsAnswer(partial),
      obsAnswer(partial),
    ]);
    assert.notEqual(still.status, 0);
    // The same broken credential refuses a start before custody or Docker.
    const up = await obsRun('up', [obsAnswer(all('absent'))]);
    assert.notEqual(up.status, 0);
    assert.equal(up.log, '');
  } finally {
    writeFileSync(key, original);
  }
});

test('a refused, truncated or malformed custody answer never mutates', async () => {
  const good = obsAnswer(all('running'));
  for (const answer of [
    null,
    '',
    good.replace('ok\n', ''),
    good.slice(0, -1),
    `${good}ok\n`,
    good.replace(obsId(0), 'abc'),
    good.replace('loki', 'other'),
  ]) {
    for (const action of ['up', 'restart', 'stop', 'logs']) {
      const result = await obsRun(action, [answer]);
      assert.notEqual(result.status, 0, `${action}: ${answer}`);
      assert.doesNotMatch(result.log, mutations, `${action}: ${answer}`);
    }
  }
});

test('up and restart run the selected five services under the lock, then reverify and check health', async () => {
  const running = obsAnswer(all('running'));
  const selected = `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/.env.observability.ports -f ${tree}/compose.observability.yaml`;
  for (const [action, before, verb] of [
    ['up', all('absent'), 'up -d --wait --wait-timeout 60 --pull never'],
    ['restart', all('running'), 'restart'],
  ]) {
    rmSync(join(bin, 'wslenv.log'), { force: true });
    const result = await obsRun(action, [obsAnswer(before), running, running]);
    assert.equal(result.status, 0, result.stderr);
    // Only the two identities cross to a Windows CLI; the ambient bridge is gone.
    assert.equal(
      readFileSync(join(bin, 'wslenv.log'), 'utf8'),
      'OBS_UID/w:OBS_GID/w\n',
      action,
    );
    assert.equal(result.stdout, 'group started; Grafana ready\n');
    const lines = result.log.trim().split('\n');
    assert.equal(lines.length, 5, result.log);
    assert.match(lines[0], /^custody activate .* locked=true$/);
    assert.equal(lines[1], `${selected} ${verb} ${OBS.join(' ')}`);
    assert.match(lines[2], /^custody activate .* locked=true$/);
    assert.match(lines[3], /^custody health 23000 /);
    assert.match(lines[4], /^custody activate .* locked=true$/);
  }
  const partial = await obsRun('restart', [
    obsAnswer(['running', 'absent', 'running', 'running', 'running']),
  ]);
  assert.notEqual(partial.status, 0);
  assert.match(partial.stderr, /observability up/);
  assert.doesNotMatch(partial.log, mutations);
  const replaced = OBS.map((_, i) => (i === 4 ? 'f'.repeat(64) : obsId(i)));
  const recreated = obsAnswer(all('running'), replaced);
  const some = ['running', 'absent', 'exited', 'running', 'running'];
  for (const [name, answers] of [
    ['recreated by up', [running, recreated, recreated]],
    ['partial group', [obsAnswer(some), running, running]],
  ]) {
    const result = await obsRun('up', answers);
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
    assert.equal(result.stdout, 'group started; Grafana ready\n', name);
  }
  const changed = await obsRun('restart', [running, recreated, recreated]);
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /changed during restart/);
  assert.equal(changed.stdout, '');
  assert.doesNotMatch(changed.log, /custody health/);
  for (const [name, answers, options] of [
    ['compose failure', [running], { fail: 'compose' }],
    ['member exited', [running, obsAnswer(all('exited'))], {}],
    ['replaced after health', [running, running, recreated], {}],
    ['exited after health', [running, running, obsAnswer(all('exited'))], {}],
    ['custody refused after health', [running, running, null], {}],
    ['not healthy', [running, running], { health: false }],
  ]) {
    const result = await obsRun('up', answers, options);
    assert.notEqual(result.status, 0, name);
    assert.doesNotMatch(result.stdout, /Grafana ready/, name);
    assert.doesNotMatch(result.log, / down | rm |container stop/, name);
  }
});

test('a concurrent holder of the observability lock refuses every mutating action', async () => {
  const holder = spawn('flock', [obsLock(), 'sh', '-c', 'echo held; cat']);
  await new Promise((resolve) => holder.stdout.once('data', resolve));
  try {
    for (const action of ['up', 'restart', 'stop']) {
      const result = await obsRun(action, [obsAnswer(all('running'))]);
      assert.notEqual(result.status, 0, action);
      assert.match(result.stderr, /in progress/, action);
      assert.equal(result.log, '', action);
    }
  } finally {
    holder.stdin.end();
    await new Promise((resolve) => holder.on('close', resolve));
  }
});

// Optional application telemetry (the custody stand-in and observability setup above are reused).
const TELEMETRY = [
  'DEPLOYMENT_ENVIRONMENT',
  'OTEL_EXPORTER_OTLP_CERTIFICATE',
  'OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE',
  'OTEL_EXPORTER_OTLP_CLIENT_KEY',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_SDK_DISABLED',
];
const APPS = [
  ['api-start', (log) => mainKeys(log, 'API-MAIN')],
  ['web', (log) => keysOf(log, 'pnpm exec next')],
];
const REASON = {
  childFailed: 'projection child failed',
  invalid: 'invalid projection',
  timedOut: 'projection timed out',
  forceTerminated: 'projection force-terminated',
  terminated: 'projection terminated',
};

function diagnostic(reason) {
  if (!reason) {
    return 'dev: observability export is off (optional telemetry was not admitted); starting without it\n';
  }
  return `dev: observability export is off (optional telemetry was not admitted: ${reason}); starting without it\n`;
}

/** Launches one application with scripted custody and a private TMPDIR that must be left empty. */
async function appRun(action, answers, scenario = owned(), extraEnv = {}) {
  writeFileSync(join(bin, 'custody.json'), JSON.stringify(answers));
  writeFileSync(join(bin, 'custody-env.log'), '');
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
  return {
    ...result,
    childEnv: readFileSync(join(bin, 'custody-env.log'), 'utf8'),
  };
}

function assertDisabled(result, keys, name, reason) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, diagnostic(reason), name);
  assert.equal(result.stdout, '', name);
  const got = keys(result.log);
  for (const key of [...TELEMETRY, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

test('without any observability configuration the applications start with no optional child', async () => {
  const paths = [
    '.env.observability.ports',
    '.env.observability.grafana',
    '.offscreen-dev-runtime/observability',
  ].map((path) => join(tree, path));
  for (const path of paths) renameSync(path, `${path}.away`);
  try {
    for (const [action, keys] of APPS) {
      const result = await appRun(action, []);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.doesNotMatch(result.log, /custody/);
      if (action === 'web') assert.doesNotMatch(result.log, /docker/);
      for (const key of TELEMETRY) assert.ok(!keys(result.log).has(key), key);
    }
  } finally {
    for (const path of paths) renameSync(`${path}.away`, path);
  }
});

test('a running owned Collector adds exactly six fields; its child sees no application secret', async () => {
  for (const [action, keys] of APPS) {
    const off = await appRun(action, [null]);
    assertDisabled(off, keys, `${action}: refused`, REASON.childFailed);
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
      'OFFSCREEN_DEPLOYMENT',
      'NODE_TLS_REJECT_UNAUTHORIZED',
      'OTLP_PORT',
      'COMPOSE_PROJECT_NAME',
    ])
      assert.ok(!keys(on.log).has(key), `${action}: ${key}`);
    assert.match(on.log, /^custody activate .* locked=false$/m);
    const child = new Set(on.childEnv.trim().split(','));
    assert.ok(child.has('COMPOSE_PROJECT_NAME'));
    for (const key of [
      ...AMBIENT,
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'GITHUB_CLIENT_SECRET',
      'DEV_API_TLS_KEY_FILE',
      'API_INTERNAL_URL',
      'NODE_OPTIONS',
      'SSL_CERT_FILE',
      'GF_SECURITY_ADMIN_PASSWORD',
      ...TELEMETRY,
    ])
      assert.ok(!child.has(key), `${action} child: ${key}`);
  }
});

test('absent, stopped, foreign or invalid groups leave the base launch working with export off', async () => {
  const key = join(tree, '.offscreen-dev-runtime/observability/client.key');
  for (const [action, keys] of APPS) {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      ['foreign', null],
      ['truncated', obsAnswer(all('running')).replace('ok\n', '')],
    ])
      assertDisabled(
        await appRun(action, [answer]),
        keys,
        name,
        REASON.childFailed,
      );
    const original = readFileSync(key);
    writeFileSync(key, 'broken');
    try {
      const result = await appRun(action, [obsAnswer(all('running'))]);
      assertDisabled(result, keys, 'invalid identity', REASON.childFailed);
      assert.doesNotMatch(result.log, /custody/);
    } finally {
      writeFileSync(key, original);
    }
  }
});

/** Replaces config.mjs so the projection child answers from `fixture` while that file exists. */
function fakeProjectionReplies(agentFixtureName = 'projection.json') {
  const config = join(tree, 'infra/development/config.mjs');
  const real = join(tree, 'infra/development/config-real.mjs');
  const observabilityFixture = join(bin, 'projection.json');
  const agentFixture = join(bin, agentFixtureName);
  renameSync(config, real);
  writeFileSync(
    config,
    `import { existsSync, fstatSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const observabilityFixture = ${JSON.stringify(observabilityFixture)};
const agentFixture = ${JSON.stringify(agentFixture)};
const fixture =
  process.argv[3] === 'agentTracingClient' ? agentFixture : observabilityFixture;
if (
  (process.argv[3] === 'observabilityClient' ||
    process.argv[3] === 'agentTracingClient') &&
  existsSync(fixture)
) {
  const payload = JSON.parse(readFileSync(fixture));
  const { text, stall, ignoreTerm, exitCode } = payload;
  writeFileSync(fixture + '.mode', (fstatSync(1).mode & 0o777).toString(8));
  process.stdout.write(text);
  if (stall) setInterval(() => {}, 1000);
  else if (ignoreTerm) {
    process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
  }
  else if (exitCode) process.exit(Number(exitCode));
  else process.exit(0);
} else {
  process.argv[1] = fileURLToPath(new URL('./config-real.mjs', import.meta.url));
  await import('./config-real.mjs');
}
`,
  );
  return {
    fixture:
      agentFixtureName === 'projection.json'
        ? observabilityFixture
        : agentFixture,
    agentFixture,
    restore() {
      rmSync(observabilityFixture, { force: true });
      rmSync(agentFixture, { force: true });
      rmSync(`${observabilityFixture}.mode`, { force: true });
      rmSync(`${agentFixture}.mode`, { force: true });
      renameSync(real, config);
    },
  };
}

test('a partial, altered, failed, oversized or stalled projection is discarded whole', async () => {
  const { fixture, restore } = fakeProjectionReplies();
  try {
    const dir = join(tree, '.offscreen-dev-runtime/observability');
    const fields = [
      'OTEL_SDK_DISABLED=false',
      `OTEL_EXPORTER_OTLP_ENDPOINT=https://127.0.0.1:${OBS_PORTS[0]}`,
      'DEPLOYMENT_ENVIRONMENT=development',
      `OTEL_EXPORTER_OTLP_CERTIFICATE=${dir}/ca.crt`,
      `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE=${dir}/client.crt`,
      `OTEL_EXPORTER_OTLP_CLIENT_KEY=${dir}/client.key`,
    ];
    const frame = (entries) =>
      [...entries, 'OFFSCREEN_CONFIG_OK'].map((e) => `${e}\0`).join('');
    const swap = (i, value) => fields.map((e, j) => (i === j ? value : e));
    const launch = (reply) => {
      const encoded = JSON.stringify(reply);
      writeFileSync(fixture, encoded);
      assert.equal(readFileSync(fixture, 'utf8'), encoded);
      return appRun('api-start', [obsAnswer(all('running'))]);
    };
    const umask = process.umask(0o022);
    const accepted = await launch({ text: frame(fields) }).finally(() =>
      process.umask(umask),
    );
    assert.equal(readFileSync(`${fixture}.mode`, 'utf8'), '600');
    assert.equal(accepted.stderr, '');
    assert.ok(mainKeys(accepted.log, 'API-MAIN').has('OTEL_SDK_DISABLED'));
    for (const [name, reply] of Object.entries({
      empty: { text: '' },
      partial: { text: frame(fields.slice(1)) },
      'no sentinel': { text: fields.map((e) => `${e}\0`).join('') },
      unterminated: { text: frame(fields).slice(0, -1) },
      'trailing data': { text: `${frame(fields)}X=1` },
      extra: { text: frame([...fields, 'NODE_TLS_REJECT_UNAUTHORIZED=0']) },
      duplicate: { text: frame(swap(2, fields[0])) },
      'other key': { text: frame(swap(2, 'OFFSCREEN_DEPLOYMENT=development')) },
      'plain http': {
        text: frame(swap(1, fields[1].replace('https', 'http'))),
      },
      'other port': { text: frame(swap(1, `${fields[1]}1`)) },
      'foreign path': {
        text: frame(swap(5, 'OTEL_EXPORTER_OTLP_CLIENT_KEY=/tmp/client.key')),
      },
      oversized: { text: `${frame(fields)}${'x'.repeat(20000)}` },
    })) {
      const result = await launch(reply);
      assertDisabled(
        result,
        (log) => mainKeys(log, 'API-MAIN'),
        name,
        REASON.invalid,
      );
    }
    for (const [name, reply, reason] of [
      [
        'child exit 1',
        { text: frame(fields), exitCode: 1 },
        REASON.childFailed,
      ],
      ['timeout', { text: frame(fields), stall: true }, REASON.timedOut],
      [
        'force-terminated',
        { text: frame(fields), ignoreTerm: true },
        REASON.forceTerminated,
      ],
      ['exit 143', { text: frame(fields), exitCode: 143 }, REASON.terminated],
    ]) {
      const result = await launch(reply);
      assertDisabled(result, (log) => mainKeys(log, 'API-MAIN'), name, reason);
    }
  } finally {
    restore();
  }
});

// `play worker`. Its role already says OTEL_SDK_DISABLED=true, so only the other five fields are new.
const CERTIFICATE_AND_ENDPOINT = TELEMETRY.filter(
  (key) => key !== 'OTEL_SDK_DISABLED',
);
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

function phoenixDockerTail() {
  return `
*" container ls "*) case " $* " in
  *-phoenix-phoenix-1*) [ -f "$dir/ls-phoenix" ] && emit_phx ls-phoenix ;;
  *-phoenix-haproxy-1*) [ -f "$dir/ls-haproxy" ] && emit_phx ls-haproxy ;; esac ;;
*" ps "*) case " $* " in
  *network=*) case " $* " in
    *phoenix-backend*|*bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb*)
      [ -f "$dir/holders-phoenix-backend" ] && emit_phx holders-phoenix-backend ;;
    *phoenix-ingress*|*eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee*)
      [ -f "$dir/holders-phoenix-ingress" ] && emit_phx holders-phoenix-ingress ;; esac ;;
  *label=com.docker.compose.service=phoenix*) [ -f "$dir/ps-phoenix" ] && emit_phx ps-phoenix ;;
  *label=com.docker.compose.service=haproxy*) [ -f "$dir/ps-haproxy" ] && emit_phx ps-haproxy ;; esac ;;
*" container inspect "*) id="\${@: -1}"
  [ -f "$dir/container-$id" ] && emit_phx "container-$id" ;;
*" network inspect "*) case " $* " in
  *phoenix-backend*|*bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb*)
    [ -f "$dir/network-phoenix-backend" ] && emit_phx network-phoenix-backend ;;
  *phoenix-ingress*|*eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee*)
    [ -f "$dir/network-phoenix-ingress" ] && emit_phx network-phoenix-ingress ;; esac ;;
`;
}

/** A docker stub that, unlike the shared one, answers for all four services `play` checks at once. */
function playDockerStub(objectsPort, { includePhoenix = false } = {}) {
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
  const networkLs = includePhoenix
    ? `*" network ls "*) case " $* " in
  *--no-trunc*) [ -f "$dir/networks-ls" ] && cat "$dir/networks-ls" ;;
  *) printf '%s\\n' ${networks.join(' ')} ;; esac ;;`
    : `*" network ls "*) printf '%s\\n' ${networks.join(' ')} ;;`;
  const phoenixCases = includePhoenix ? phoenixDockerTail() : '';
  const phoenixHelper = includePhoenix
    ? 'emit_phx() { [ -f "$dir/$1" ] || exit 1; cat "$dir/$1"; }\n'
    : '';
  return `dir="$(dirname "$0")"
${phoenixHelper}echo "docker $*" >> "$dir/receipts.log"
if [ -f "$dir/dockerfail" ]; then fail="$(cat "$dir/dockerfail")"
  case " $* " in *"$fail"*) exit 1 ;; esac; fi
case " $* " in
" context inspect "*) echo 'unix:///var/run/docker.sock|false' ;;
*" volume ls "*) printf '%s\\n' ${volumes.join(' ')} ;;
${networkLs}
*" port postgres 5432 "*) echo 127.0.0.1:${ports.pg} ;;
${cases.join('\n')}
${phoenixCases}
esac`;
}

let objectsPort;

/**
 * Live-mode story play (fake provider key, no call is made) so the Worker holds every credential it
 * can. The play files are removed again: they would also change what the API role receives.
 */
async function withPlayWorker(body, { includePhoenix = false } = {}) {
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
  stub('docker', playDockerStub(objectsPort, { includePhoenix }));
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
  for (const key of [...CERTIFICATE_AND_ENDPOINT, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

test('play worker gets the six fields from a running owned Collector; the child sees no Worker credential', async () => {
  await withPlayWorker(async () => {
    const off = await appRun('play worker', [null]);
    const on = await appRun('play worker', [obsAnswer(all('running'))]);
    assert.equal(on.status, 0, on.stderr);
    assert.equal(on.stderr, '');
    assert.equal(on.stdout, '');
    assert.match(on.log, /^WORKER-MAIN sdk-disabled=false /m);
    const offKeys = mainKeys(off.log, 'WORKER-MAIN');
    const onKeys = mainKeys(on.log, 'WORKER-MAIN');
    assert.deepEqual(
      [...onKeys].filter((key) => !offKeys.has(key)).sort(),
      CERTIFICATE_AND_ENDPOINT,
    );
    for (const key of offKeys) assert.ok(onKeys.has(key), key);
    const child = new Set(on.childEnv.trim().split(','));
    assert.ok(child.has('COMPOSE_PROJECT_NAME'));
    for (const key of WORKER_CREDENTIALS) {
      assert.ok(onKeys.has(key), `worker: ${key}`);
      assert.ok(!child.has(key), `child: ${key}`);
    }
    for (const key of [...AMBIENT, 'STORY_QUOTE_KEYS', ...TELEMETRY])
      assert.ok(!child.has(key), `child: ${key}`);
  });
});

test('play worker still launches with export off when telemetry is not admitted', async () => {
  await withPlayWorker(async () => {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      ['foreign', null],
      ['malformed', obsAnswer(all('running')).replace('ok\n', '')],
    ])
      assertWorkerExportOff(
        await appRun('play worker', [answer]),
        name,
        diagnostic(REASON.childFailed),
      );

    const { fixture, restore } = fakeProjectionReplies();
    try {
      writeFileSync(fixture, JSON.stringify({ text: '', stall: true }));
      assertWorkerExportOff(
        await appRun('play worker', [obsAnswer(all('running'))]),
        'timed out',
        diagnostic(REASON.timedOut),
      );
    } finally {
      restore();
    }

    const paths = [
      '.env.observability.ports',
      '.env.observability.grafana',
      '.offscreen-dev-runtime/observability',
    ].map((path) => join(tree, path));
    for (const path of paths) renameSync(path, `${path}.away`);
    try {
      const result = await appRun('play worker', []);
      assertWorkerExportOff(result, 'not configured', '');
      assert.doesNotMatch(result.log, /custody/);
    } finally {
      for (const path of paths) renameSync(`${path}.away`, path);
    }
  });
});

// Optional agent metadata tracing through a running owned Phoenix pair.
const AGENT_TRACING = ['AGENT_TRACING_ENDPOINT', 'AGENT_TRACING_API_KEY'];
const AGENT_TRACING_OFF =
  'dev: agent tracing is off (Phoenix is not running or its configuration is invalid); starting without it\n';
const PHOENIX_INGEST_KEY = 'a'.repeat(43);

function writePhoenixIngest(key = PHOENIX_INGEST_KEY) {
  writeFileSync(join(tree, '.env.phoenix.ingest'), `PHOENIX_API_KEY=${key}\n`, {
    mode: 0o600,
  });
}

function workerAppRun(scenario, extraEnv = {}) {
  const answers = existsSync(join(tree, '.env.observability.ports'))
    ? [obsAnswer(all('running'))]
    : [];
  return appRun('play worker', answers, scenario, extraEnv);
}

function phoenixScenario(extra = {}) {
  const base = owned();
  const phoenix = ownedPhoenix();
  delete phoenix.ps;
  delete phoenix.ls;
  delete phoenix.container;
  return {
    ...base,
    ...phoenix,
    ...extra,
    ps: base.ps,
    ls: base.ls,
    container: base.container,
    port: base.port,
    volumes: base.volumes,
    volume: base.volume,
  };
}

function assertAgentTracingOff(result, name) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, AGENT_TRACING_OFF, name);
  assert.equal(result.stdout, '', name);
  assert.ok(!result.stdout.includes(PHOENIX_INGEST_KEY), name);
  assert.ok(!result.stderr.includes(PHOENIX_INGEST_KEY), name);
  assert.ok(!result.log.includes(PHOENIX_INGEST_KEY), name);
  const got = mainKeys(result.log, 'WORKER-MAIN');
  for (const key of [
    ...AGENT_TRACING,
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  ])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

test('without a Phoenix ingest file the worker starts with no tracing child or Phoenix Docker call', async () => {
  await withPlayWorker(
    async () => {
      const result = await workerAppRun(owned());
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.doesNotMatch(
        result.log,
        /phoenix-ownership|ps-phoenix|ls-phoenix/,
      );
      for (const key of AGENT_TRACING)
        assert.ok(!mainKeys(result.log, 'WORKER-MAIN').has(key), key);
    },
    { includePhoenix: false },
  );
});

test('a running owned Phoenix pair admits exactly two agent tracing fields on the worker only', async () => {
  await configuredPhoenix();
  await withPlayWorker(
    async () => {
      writePhoenixIngest();
      const off = await workerAppRun(phoenixScenario(ABSENT_PHOENIX()));
      assert.equal(off.stderr, AGENT_TRACING_OFF);
      const on = await workerAppRun(phoenixScenario());
      assert.equal(on.status, 0, on.stderr);
      assert.equal(on.stderr, '');
      assert.equal(on.stdout, '');
      assert.ok(!on.stdout.includes(PHOENIX_INGEST_KEY));
      assert.ok(!on.log.includes(PHOENIX_INGEST_KEY));
      const offKeys = mainKeys(off.log, 'WORKER-MAIN');
      const onKeys = mainKeys(on.log, 'WORKER-MAIN');
      assert.deepEqual(
        [...onKeys].filter((key) => !offKeys.has(key)).sort(),
        [...AGENT_TRACING].sort(),
      );
      assert.ok(onKeys.has('AGENT_TRACING_ENDPOINT'));
      for (const key of offKeys) assert.ok(onKeys.has(key), key);
      for (const [action, keys] of APPS) {
        const app = await appRun(action, [], phoenixScenario());
        assert.equal(app.status, 0, app.stderr);
        const got = keys(app.log);
        for (const key of AGENT_TRACING)
          assert.ok(!got.has(key), `${action}: ${key}`);
      }
      assert.doesNotMatch(on.log, /PHOENIX_API_KEY=/);
      assert.doesNotMatch(on.log, new RegExp(`docker .+${PHOENIX_INGEST_KEY}`));
    },
    { includePhoenix: true },
  );
});

test('stopped, foreign, half, hung or invalid Phoenix or ingest states start the worker without agent tracing', async () => {
  await configuredPhoenix();
  await withPlayWorker(
    async () => {
      writePhoenixIngest();
      const frame = (endpoint, key) =>
        [
          `AGENT_TRACING_ENDPOINT=${endpoint}`,
          `AGENT_TRACING_API_KEY=${key}`,
          'OFFSCREEN_CONFIG_OK',
        ]
          .map((entry) => `${entry}\0`)
          .join('');
      const endpoint = `http://127.0.0.1:${phoenixPort}/v1/traces`;
      for (const [name, scenario] of [
        ['absent', phoenixScenario(ABSENT_PHOENIX())],
        [
          'stopped',
          phoenixScenario(
            ownedPhoenix({
              phoenix: { status: 'exited' },
              haproxy: { status: 'exited' },
            }),
          ),
        ],
        ['foreign', phoenixScenario({ 'ps-phoenix': null })],
        [
          'half pair',
          phoenixScenario(
            ownedPhoenix({
              phoenix: { status: 'running' },
              haproxy: { status: 'exited' },
            }),
          ),
        ],
      ])
        assertAgentTracingOff(await workerAppRun(scenario), name);
      writeFileSync(
        join(bin, 'dockerfail'),
        'label=com.docker.compose.service=phoenix',
      );
      try {
        assertAgentTracingOff(
          await workerAppRun(phoenixScenario()),
          'hung docker',
        );
      } finally {
        rmSync(join(bin, 'dockerfail'), { force: true });
      }
      chmodSync(join(tree, '.env.phoenix.ingest'), 0o644);
      assertAgentTracingOff(
        await workerAppRun(phoenixScenario()),
        'wrong mode',
      );
      chmodSync(join(tree, '.env.phoenix.ingest'), 0o600);
      writeFileSync(
        join(tree, '.env.phoenix.ingest'),
        `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\nEXTRA=1\n`,
        { mode: 0o600 },
      );
      assertAgentTracingOff(await workerAppRun(phoenixScenario()), 'extra key');
      writeFileSync(
        join(tree, '.env.phoenix.ingest'),
        'PHOENIX_API_KEY=has space\n',
        { mode: 0o600 },
      );
      assertAgentTracingOff(await workerAppRun(phoenixScenario()), 'bad key');
      writePhoenixIngest();
      const dangling = join(tree, '.env.phoenix.ingest.broken');
      rmSync(join(tree, '.env.phoenix.ingest'));
      symlinkSync(dangling, join(tree, '.env.phoenix.ingest'));
      assertAgentTracingOff(await workerAppRun(phoenixScenario()), 'symlink');
      rmSync(join(tree, '.env.phoenix.ingest'));
      writePhoenixIngest();
      const { agentFixture, restore } = fakeProjectionReplies(
        'agent-projection.json',
      );
      try {
        writeFileSync(
          agentFixture,
          JSON.stringify({
            text: frame(endpoint, PHOENIX_INGEST_KEY),
            ignoreTerm: true,
          }),
        );
        assertAgentTracingOff(
          await workerAppRun(phoenixScenario()),
          'hung projection',
        );
        for (const [name, reply] of [
          ['empty', { text: '' }],
          [
            'partial',
            { text: frame(endpoint, PHOENIX_INGEST_KEY).slice(0, 10) },
          ],
          [
            'foreign host',
            {
              text: frame(
                'http://example.com:6006/v1/traces',
                PHOENIX_INGEST_KEY,
              ),
            },
          ],
          [
            'another variable',
            {
              text: frame(endpoint, PHOENIX_INGEST_KEY).replace(
                'AGENT_TRACING_API_KEY=',
                'NODE_OPTIONS=',
              ),
            },
          ],
          ['bad key', { text: frame(endpoint, 'has space') }],
        ]) {
          writeFileSync(agentFixture, JSON.stringify(reply));
          assertAgentTracingOff(await workerAppRun(phoenixScenario()), name);
        }
      } finally {
        restore();
      }
    },
    { includePhoenix: true },
  );
});

test('captured agent tracing values survive ingest changes and ambient OTLP headers never reach the worker', async () => {
  await configuredPhoenix();
  await withPlayWorker(
    async () => {
      rmSync(join(bin, 'dockerfail'), { force: true });
      writePhoenixIngest();
      const captured = 'c'.repeat(44);
      writeFileSync(
        join(tree, 'apps/worker/dist/main.js'),
        `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'WORKER-MAIN sdk-disabled=' + process.env.OTEL_SDK_DISABLED + ' agent-key-len=' + (process.env.AGENT_TRACING_API_KEY?.length ?? 0) + ' ' + Object.keys(process.env).sort().join(',') + '\\n');`,
      );
      const { agentFixture, restore } = fakeProjectionReplies(
        'agent-projection.json',
      );
      try {
        const endpoint = `http://127.0.0.1:${phoenixPort}/v1/traces`;
        writeFileSync(
          agentFixture,
          JSON.stringify({
            text: [
              `AGENT_TRACING_ENDPOINT=${endpoint}`,
              `AGENT_TRACING_API_KEY=${captured}`,
              'OFFSCREEN_CONFIG_OK',
            ]
              .map((entry) => `${entry}\0`)
              .join(''),
          }),
        );
        writeFileSync(
          join(tree, '.env.phoenix.ingest'),
          `PHOENIX_API_KEY=${'b'.repeat(43)}\n`,
          { mode: 0o600 },
        );
        const result = await workerAppRun(phoenixScenario());
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stderr, '');
        assert.match(result.log, /agent-key-len=44 /);
        assert.doesNotMatch(result.log, /agent-key-len=43 /);
        const got = mainKeys(result.log, 'WORKER-MAIN');
        assert.ok(got.has('AGENT_TRACING_API_KEY'));
        assert.ok(!result.stdout.includes(captured));
        assert.ok(!result.stderr.includes(captured));
        assert.ok(!got.has('OTEL_EXPORTER_OTLP_HEADERS'));
        assert.ok(!got.has('OTEL_EXPORTER_OTLP_TRACES_HEADERS'));
      } finally {
        restore();
      }
    },
    { includePhoenix: true },
  );
});

// Developer inspection opt-in. `dev.sh` already drops the caller's environment, so the internal
// actions script is also run directly (fixture only) to show that each role drops these itself.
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
  writeFileSync(join(bin, 'custody.json'), '[null]');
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
