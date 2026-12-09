// Optional Phoenix pair (application + loopback relay): read-only custody and bounded readiness.
// Node built-ins only. Never projects Config.Env, never echoes Docker output on success.
//
// The caller (scripts/dev-actions.sh) has already checked that the Docker context is a local engine.
//
// CLI (exit 0 ok, 1 refused, 2 usage):
//   node phoenix-ownership.mjs inspect <root> <context> <project> <hostPort>
//       stdout: `absent` or `<phoenixStatus> <phoenixHealth> <haproxyStatus> <haproxyHealth>`
//   node phoenix-ownership.mjs version <hostPort>
//       Waits up to 60s for GET /arize_phoenix_version => 200 and body `22.1.0` (readiness only).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { request } from 'node:http';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';
import {
  realIo,
  sameBindSource,
  verifyBindMounts,
} from './docker-identity.mjs';

const COMPOSE_FILE = 'compose.phoenix.yaml';
const BIND_CFG = 'infra/development/phoenix-haproxy.cfg';
const PHOENIX_IMAGE =
  'docker.io/arizephoenix/phoenix@sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd';
const HAPROXY_IMAGE =
  'docker.io/library/haproxy@sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82';
// The non-root users the pinned images declare.
const PHOENIX_USER = '65532';
const HAPROXY_USER = 'haproxy';
const PHOENIX_MEMORY = 768 * 1024 * 1024;
const HAPROXY_MEMORY = 128 * 1024 * 1024;
const PHOENIX_TMPFS = {
  '/data': 'uid=65532,gid=65532,mode=0700,size=192m',
  '/tmp': 'size=32m',
};
const BACKEND_NET = 'phoenix-backend';
const INGRESS_NET = 'phoenix-ingress';
const COMMAND_TIMEOUT_MS = 15000;
const VERSION_ATTEMPT_MS = 5000;
const VERSION_TOTAL_MS = 60000;
const VERSION_PAUSE_MS = 1000;
const VERSION_MAX_BYTES = 128;
const EXPECTED_VERSION = '22.1.0';
const STATUSES = ['created', 'running', 'restarting', 'paused', 'exited'];
// Docker may report no network ID for a container in one of these states.
const NOT_STARTED_STATUSES = ['created', 'exited'];

// `.Id` makes the Docker CLI render this template against raw JSON, where naming an absent key is
// an error. Keys that Docker may leave out are therefore read with `index`.
const CONTAINER_FORMAT =
  '{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Config.Labels}},"image":{{json .Config.Image}},"user":{{json .Config.User}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"tmpfs":{{json (index .HostConfig "Tmpfs")}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{json (index .State "Health")}},"privileged":{{json .HostConfig.Privileged}},"capDrop":{{json .HostConfig.CapDrop}},"capAdd":{{json .HostConfig.CapAdd}},"readonlyRootfs":{{json .HostConfig.ReadonlyRootfs}},"securityOpt":{{json .HostConfig.SecurityOpt}},"sysctls":{{json (index .HostConfig "Sysctls")}},"memory":{{json .HostConfig.Memory}}}';
const NETWORK_FORMAT =
  '{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Labels}},"driver":{{json .Driver}},"internal":{{json .Internal}},"enableIPv6":{{json .EnableIPv6}},"options":{{json .Options}},"containers":{{json .Containers}}}';

export class OwnershipError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function demand(condition, code) {
  if (!condition) throw new OwnershipError(code);
}

export function dockerRunner(args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: COMMAND_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 256 * 1024,
  });
}

function client(context, run) {
  const docker = (...args) => {
    try {
      return run(['--context', context, ...args]);
    } catch {
      throw new OwnershipError('docker-command');
    }
  };
  const lines = (...args) =>
    docker(...args)
      .split('\n')
      .filter(Boolean);
  const json = (...args) => {
    try {
      const value = JSON.parse(docker(...args));
      demand(value !== null && typeof value === 'object', 'docker-output');
      return value;
    } catch (error) {
      if (error instanceof OwnershipError) throw error;
      throw new OwnershipError('docker-output');
    }
  };
  const ids = (...args) => {
    const found = lines(...args, '--no-trunc', '--format', '{{.ID}}');
    demand(
      found.every((id) => /^[0-9a-f]{64}$/.test(id)),
      'docker-output',
    );
    return found;
  };
  return { lines, json, ids };
}

function memberId({ ids }, project, service) {
  const labelled = ids(
    'ps',
    '-a',
    '--filter',
    `label=com.docker.compose.project=${project}`,
    '--filter',
    `label=com.docker.compose.service=${service}`,
  );
  const named = ids(
    'container',
    'ls',
    '-a',
    '--filter',
    `name=^/${project}-${service}-1$`,
  );
  demand(labelled.length <= 1 && named.length <= 1, 'ambiguous-container');
  demand(labelled[0] === named[0], 'conflicting-container');
  return labelled[0] ?? null;
}

function ownedNetworkLabels(resource, project, short) {
  const labels = resource.labels ?? {};
  demand(
    resource.name === `${project}_${short}` &&
      labels['com.docker.compose.project'] === project &&
      labels['com.docker.compose.network'] === short,
    'network-labels',
  );
}

function networkIdsNamed(docker, name) {
  return docker
    .lines('network', 'ls', '--no-trunc', '--format', '{{.ID}}|{{.Name}}')
    .map((line) => line.split('|'))
    .filter((parts) => parts[1] === name)
    .map(([id]) => id);
}

function checkNetwork(docker, project, networkShort, allowedIds, validate) {
  const name = `${project}_${networkShort}`;
  const matches = networkIdsNamed(docker, name);
  demand(matches.length <= 1, 'ambiguous-network');
  const holders = new Set(
    docker.ids('ps', '-a', '--filter', `network=${name}`),
  );
  let id = null;
  if (matches.length === 1) {
    [id] = matches;
    const network = docker.json(
      'network',
      'inspect',
      '--format',
      NETWORK_FORMAT,
      id,
    );
    demand(network.id === id, 'network-id');
    ownedNetworkLabels(network, project, networkShort);
    validate(network);
    const endpoints = network.containers;
    demand(
      endpoints === null ||
        (typeof endpoints === 'object' && !Array.isArray(endpoints)),
      'docker-output',
    );
    for (const holder of Object.keys(endpoints ?? {})) {
      demand(/^[0-9a-f]{64}$/.test(holder), 'docker-output');
      holders.add(holder);
    }
    for (const holder of docker.ids('ps', '-a', '--filter', `network=${id}`))
      holders.add(holder);
  }
  const owned = allowedIds.filter(Boolean);
  demand(
    [...holders].every((holder) => owned.includes(holder)),
    'network-holder',
  );
  if (owned.length > 0) {
    demand(id !== null, 'network-missing');
    demand(
      owned.every((member) => holders.has(member)),
      'network-holder',
    );
  }
  return id;
}

function checkLabels(labels, { root, project }, service, io) {
  const want = {
    'com.docker.compose.project': project,
    'com.docker.compose.service': service,
    'com.docker.compose.project.working_dir': root,
    'com.docker.compose.project.config_files': `${root}/${COMPOSE_FILE}`,
    'com.docker.compose.container-number': '1',
    'com.docker.compose.oneoff': 'False',
  };
  for (const [key, value] of Object.entries(want)) {
    const got = labels?.[key];
    const unc =
      (key.endsWith('working_dir') || key.endsWith('config_files')) &&
      typeof got === 'string' &&
      got.startsWith('\\\\') &&
      sameBindSource(got, value, io).ok;
    demand(got === value || unc, 'container-labels');
  }
}

function hardeningOk(c) {
  demand(!c.privileged, 'privileged');
  const capDrop = c.capDrop ?? [];
  demand(
    Array.isArray(capDrop) && capDrop.length === 1 && capDrop[0] === 'ALL',
    'capabilities',
  );
  const capAdd = c.capAdd ?? [];
  demand(Array.isArray(capAdd) && capAdd.length === 0, 'capabilities');
  demand(c.readonlyRootfs === true, 'read-only-root');
  const opts = c.securityOpt ?? [];
  demand(
    Array.isArray(opts) && opts.includes('no-new-privileges:true'),
    'no-new-privileges',
  );
  const fwd = (c.sysctls ?? {})['net.ipv4.ip_forward'];
  demand(fwd === '0' || fwd === 0, 'ip_forward');
}

function mountsWithTmpfs(c) {
  const mounts = [...(c.mounts ?? [])];
  for (const destination of Object.keys(c.tmpfs ?? {})) {
    if (!mounts.some((m) => m.Destination === destination))
      mounts.push({ Type: 'tmpfs', Destination: destination });
  }
  return mounts;
}

function checkPhoenixTmpfs(c) {
  const tmpfs = c.tmpfs ?? {};
  demand(
    JSON.stringify(tmpfs) === JSON.stringify(PHOENIX_TMPFS),
    'tmpfs-settings',
  );
  const mounts = mountsWithTmpfs(c);
  demand(
    mounts.length === 2 &&
      mounts.every((m) => m.Type === 'tmpfs') &&
      mounts.some((m) => m.Destination === '/data') &&
      mounts.some((m) => m.Destination === '/tmp'),
    'phoenix-mounts',
  );
}

function checkPhoenixMember(c) {
  demand(c.image === PHOENIX_IMAGE, 'image-reference');
  demand(c.user === PHOENIX_USER, 'container-user');
  demand(c.memory === PHOENIX_MEMORY, 'memory-limit');
  demand(Object.keys(c.ports ?? {}).length === 0, 'port-mapping');
  checkPhoenixTmpfs(c);
}

function checkRelayMember(c, { root, hostPort }, io) {
  demand(c.image === HAPROXY_IMAGE, 'image-reference');
  demand(c.user === HAPROXY_USER, 'container-user');
  demand(c.memory === HAPROXY_MEMORY, 'memory-limit');
  const ports = c.ports ?? {};
  const published = ports['6006/tcp'];
  demand(
    Object.keys(ports).length === 1 &&
      Array.isArray(published) &&
      published.length === 1 &&
      published[0].HostIp === '127.0.0.1' &&
      published[0].HostPort === hostPort,
    'port-mapping',
  );
  const mounts = c.mounts ?? [];
  demand(
    mounts.length === 1 &&
      mounts[0].Type === 'bind' &&
      mounts[0].Destination === '/usr/local/etc/haproxy/haproxy.cfg' &&
      mounts[0].RW === false,
    'haproxy-mount',
  );
  demand(
    verifyBindMounts([mounts[0].Source], [`${root}/${BIND_CFG}`], io).ok,
    'mount-source',
  );
}

// `expected` maps each network name the container must be on to that network's ID.
function checkAttachedNetworks(c, expected) {
  const attached = c.networks ?? {};
  demand(
    Object.keys(attached).length === expected.size &&
      [...expected.keys()].every((name) => Object.hasOwn(attached, name)),
    'container-networks',
  );
  for (const [name, networkId] of expected) {
    const got = attached[name]?.NetworkID ?? '';
    demand(
      got === networkId ||
        (got === '' && NOT_STARTED_STATUSES.includes(c.status)),
      'network-id',
    );
  }
}

function checkContainer(docker, id, service, options, networks, io) {
  const c = docker.json(
    'container',
    'inspect',
    '--format',
    CONTAINER_FORMAT,
    id,
  );
  demand(
    c.id === id && c.name === `/${options.project}-${service}-1`,
    'container-identity',
  );
  demand(STATUSES.includes(c.status), 'container-status');
  checkLabels(c.labels, options, service, io);
  hardeningOk(c);
  if (service === 'phoenix') checkPhoenixMember(c);
  else checkRelayMember(c, options, io);
  checkAttachedNetworks(c, networks);
  const health = c.health?.Status ?? 'none';
  demand(/^[a-z]{1,16}$/.test(health), 'container-health');
  return `${c.status} ${health}`;
}

function demandNoNetwork(docker, project, short) {
  demand(
    networkIdsNamed(docker, `${project}_${short}`).length === 0,
    'networks-without-containers',
  );
}

function validateBackend(network) {
  demand(network.internal === true, 'backend-internal');
  demand(network.driver === 'bridge', 'network-driver');
  demand(network.enableIPv6 === false, 'network-ipv6');
  demand(
    network.options?.['com.docker.network.bridge.gateway_mode_ipv4'] ===
      'isolated',
    'backend-gateway',
  );
}

function validateIngress(network) {
  demand(network.internal === false, 'ingress-internal');
  demand(network.driver === 'bridge', 'network-driver');
  demand(network.enableIPv6 === false, 'network-ipv6');
}

function checkOptions({ root, context, project, hostPort }) {
  demand(
    typeof root === 'string' &&
      root.startsWith('/') &&
      /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(context ?? '') &&
      /^[a-z0-9][a-z0-9_-]*$/.test(project ?? '') &&
      /^[1-9][0-9]{3,4}$/.test(hostPort ?? ''),
    'arguments',
  );
}

/** Returns `{ absent: true }` or the four-field member statuses. */
export function inspectPair(options, deps = {}) {
  checkOptions(options);
  const io = deps.io ?? realIo();
  const docker = client(options.context, deps.run ?? dockerRunner);
  const phoenixId = memberId(docker, options.project, 'phoenix');
  const haproxyId = memberId(docker, options.project, 'haproxy');
  demand(
    (phoenixId === null) === (haproxyId === null),
    'incomplete-phoenix-group',
  );
  if (!phoenixId) {
    demandNoNetwork(docker, options.project, BACKEND_NET);
    demandNoNetwork(docker, options.project, INGRESS_NET);
    return { absent: true };
  }
  const backendId = checkNetwork(
    docker,
    options.project,
    BACKEND_NET,
    [phoenixId, haproxyId],
    validateBackend,
  );
  const ingressId = checkNetwork(
    docker,
    options.project,
    INGRESS_NET,
    [haproxyId],
    validateIngress,
  );
  const backend = [`${options.project}_${BACKEND_NET}`, backendId];
  const ingress = [`${options.project}_${INGRESS_NET}`, ingressId];
  const phoenix = checkContainer(
    docker,
    phoenixId,
    'phoenix',
    options,
    new Map([backend]),
    io,
  );
  const haproxy = checkContainer(
    docker,
    haproxyId,
    'haproxy',
    options,
    new Map([backend, ingress]),
    io,
  );
  return { absent: false, line: `${phoenix} ${haproxy}` };
}

function versionAttempt(port, timeoutMs) {
  return new Promise((done) => {
    const req = request({
      host: '127.0.0.1',
      port,
      path: '/arize_phoenix_version',
      method: 'GET',
      agent: false,
    });
    const settle = (ok) => {
      clearTimeout(timer);
      req.destroy();
      done(ok);
    };
    const timer = setTimeout(() => settle(false), timeoutMs);
    req.on('error', () => settle(false));
    req.on('response', (res) => {
      const chunks = [];
      let size = 0;
      res.on('error', () => settle(false));
      res.on('aborted', () => settle(false));
      if (res.statusCode !== 200) return settle(false);
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > VERSION_MAX_BYTES) return settle(false);
        chunks.push(chunk);
      });
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8').trim();
        settle(body === EXPECTED_VERSION);
      });
    });
    req.end();
  });
}

export async function waitForPhoenixVersion(
  port,
  {
    attemptMs = VERSION_ATTEMPT_MS,
    totalMs = VERSION_TOTAL_MS,
    pauseMs = VERSION_PAUSE_MS,
  } = {},
) {
  const deadline = Date.now() + totalMs;
  for (let left = totalMs; left > 0; left = deadline - Date.now()) {
    if (await versionAttempt(port, Math.min(attemptMs, left))) return true;
    await new Promise((resume) => setTimeout(resume, pauseMs));
  }
  return false;
}

function refuseMessage(code) {
  return `dev: Phoenix resource is not owned by this checkout (${code})\n`;
}

export async function main(argv, deps = {}) {
  const [command, ...args] = argv;
  if (command === 'version' && args.length === 1 && /^\d{1,5}$/.test(args[0])) {
    const ready = await waitForPhoenixVersion(Number(args[0]), deps.version);
    return ready
      ? { code: 0, out: '', err: '' }
      : { code: 1, out: '', err: refuseMessage('phoenix-not-ready') };
  }
  if (command === 'inspect' && args.length === 4) {
    const [root, context, project, hostPort] = args;
    try {
      const result = inspectPair({ root, context, project, hostPort }, deps);
      const out = result.absent ? 'absent\n' : `${result.line}\n`;
      return { code: 0, out, err: '' };
    } catch (error) {
      const code = error instanceof OwnershipError ? error.code : 'unreadable';
      return { code: 1, out: '', err: refuseMessage(code) };
    }
  }
  return {
    code: 2,
    out: '',
    err: 'usage: inspect <root> <context> <project> <hostPort> | version <port>\n',
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const result = await main(process.argv.slice(2));
  process.stdout.write(result.out);
  process.stderr.write(result.err);
  process.exitCode = result.code;
}
