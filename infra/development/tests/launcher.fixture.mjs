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
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createTcp } from 'node:net';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setupHost } from '../config/host.mjs';
import { setupService } from '../config/services.mjs';
import { identityPaths } from '../host-identity.mjs';

export const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export const ID = 'a'.repeat(12);

export let tree;

export let bin;

export let receipts;

let composeEnv;

export let redisPort;

export function setRedisPort(value) {
  redisPort = value;
}

export let project;

export let ports;

export let apiStatus = 200;

export function setApiStatus(value) {
  apiStatus = value;
}

let apiServer;

export function stub(name, body) {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

// The kernel may hand a closed ephemeral port out again, so one run never reuses a port: a repeat
// would collide with the port files an earlier test left in the shared tree.
const issuedPorts = new Set();

export function freePort() {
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
  mkdirSync(join(tree, 'infra/development/config'), { recursive: true });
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
    ...readdirSync(join(repo, 'infra/development/config')).map(
      (name) => `infra/development/config/${name}`,
    ),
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

export function owned(overrides = {}) {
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
export function run(
  args,
  scenario = owned(),
  extraEnv = {},
  script = 'dev.sh',
) {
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

export const keysOf = (log, prefix) => {
  const line = log.split('\n').find((entry) => entry.startsWith(prefix));
  assert.ok(line, `no ${prefix} in receipts: ${log}`);
  return new Set(line.slice(line.lastIndexOf('[') + 1).split(/,|\]/));
};

export const mainKeys = (log, prefix) =>
  new Set(
    log
      .split('\n')
      .find((entry) => entry.startsWith(prefix))
      .split(' ')
      .pop()
      .split(','),
  );

export const AMBIENT = [
  'OPENAI_API_KEY',
  'AWS_SECRET_ACCESS_KEY',
  'DOCKER_HOST',
  'COMPOSE_FILE',
  'OFFSCREEN_DEV_CLEAN',
  'WSLENV',
];

export function mutate(change) {
  const scenario = owned();
  change(scenario);
  return scenario;
}

export function ownedRedis(overrides = {}) {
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

export const REDIS_COMPOSE = (verb) =>
  new RegExp(
    `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.redis\\.ports -f ${tree}/compose\\.redis\\.yaml ${verb}\\n$`,
  );

export async function configured() {
  if (!redisPort) {
    redisPort = await freePort();
    setupService(tree, 'redis', { port: redisPort });
  }
}

// The Phoenix service actions (infra/platform/observability/phoenix/REQUIREMENTS.md). Ownership and
// readiness are compose-members.mjs's and phoenix.mjs's; here they are the scripted stand-ins below.
export let phoenixPort;

export const PHX = (phoenix, haproxy = phoenix) =>
  `phoenix ${phoenix} none\nhaproxy ${haproxy} none\n`;

export async function configuredPhoenix() {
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

export let temporalPorts;

export function setTemporalPorts(value) {
  temporalPorts = value;
}

export function ownedTemporal(overrides = {}) {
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

export const TEMPORAL_COMPOSE = (verb) =>
  new RegExp(
    `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/\\.env\\.temporal\\.ports -f ${tree}/compose\\.temporal\\.yaml ${verb}\\n$`,
  );

export async function temporalConfigured() {
  if (!temporalPorts) {
    temporalPorts = [await freePort(), await freePort()];
    setupService(tree, 'temporal', {
      port: temporalPorts[0],
      uiPort: temporalPorts[1],
    });
  }
}

const MUTATING = /(?:^| )(?:rm|stop|up|create|prune)(?: |$)| compose /m;

export async function refused(args, scenario, extraEnv, name) {
  const result = await run(args, scenario, extraEnv);
  assert.equal(result.status, 1, `${name}: ${result.stderr}`);
  assert.match(result.stderr, /^dev: /m, name);
  assert.doesNotMatch(result.log, MUTATING, name);
  assert.equal(result.stdout, '', name);
  return result;
}

// The observability group actions (infra/platform/observability/dev/REQUIREMENTS.md). Ownership and
// readiness are observability-group.mjs's; here it is a scripted stand-in that records its argv.
const OBS = ['collector', 'prometheus', 'loki', 'tempo', 'grafana'];

export const obsAnswer = (statuses) =>
  OBS.map((name, i) => `${name} ${statuses[i]} none\n`).join('');

export const all = (status) => OBS.map(() => status);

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
