// Read-only custody of the fixed five-member development observability group, plus the bounded Grafana
// readiness wait. Node built-ins only. It never runs a mutating Docker command, never projects
// Config.Env, opens no credential and never echoes Docker output: a failed, ambiguous or unexpected
// answer refuses with a short code and is never read as absence. Lifecycle commands, the lock and
// activation configuration belong to the launcher.
//
// CLI (exit 0 accepted, 1 refused, 2 usage):
//   node observability-custody.mjs inspect  <root> <context> <project> <otlpPort> <grafanaPort>
//   node observability-custody.mjs activate <root> <context> <project> <otlpPort> <grafanaPort>
//       `inspect` is structural custody (for ps/logs/stop). `activate` is the same plus every bind
//       source of all five members existing, including absent ones (for up/restart).
//       stdout: exactly five lines in the order collector prometheus loki tempo grafana, each
//       `<service> <fullId|-> <absent|created|running|restarting|paused|exited> <health|none>`,
//       then the line `ok`. On refusal stdout is empty and stderr is `refuse <code>`.
//   node observability-custody.mjs health <grafanaPort>
//       Waits for GET http://127.0.0.1:<port>/api/health. stdout `ok`, else `refuse grafana-not-ready`.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { request } from 'node:http';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';
import {
  acceptEngine,
  realIo,
  sameBindSource,
  verifyBindMounts,
} from './docker-identity.mjs';
import { validateObservabilityStructure } from './observability-identity.mjs';

const COMPOSE_FILE = 'compose.observability.yaml';
const NETWORK = 'observability';
const ASSETS = 'infra/platform/observability';
const PRIVATE = '.offscreen-dev-runtime/observability';
const COMMAND_TIMEOUT_MS = 15000;
const HEALTH_ATTEMPT_MS = 2000;
const HEALTH_TOTAL_MS = 30000;
const HEALTH_PAUSE_MS = 500;
const HEALTH_MAX_BYTES = 16 * 1024;
const STATUSES = ['created', 'running', 'restarting', 'paused', 'exited'];

const file = (source, target) => ({ source, target });

/** Literal copy of compose.observability.yaml; the test pins the two together. */
export const SERVICE_SPECS = [
  {
    service: 'collector',
    image:
      'ghcr.io/open-telemetry/opentelemetry-collector-releases/opentelemetry-collector-contrib@sha256:e40d61f10c9a617cca1ffd1be4d7e2b3a4b0f0001798ff07e58cabe82e618cea',
    user: 'process',
    processGroup: false,
    port: { container: '4317/tcp', from: 'otlpPort' },
    volume: null,
    binds: [
      file(`${ASSETS}/dev/collector.yaml`, '/etc/otelcol-contrib/config.yaml'),
      file(`${PRIVATE}/server.crt`, '/etc/offscreen/tls/server.crt'),
      file(`${PRIVATE}/server.key`, '/etc/offscreen/tls/server.key'),
      file(`${PRIVATE}/ca.crt`, '/etc/offscreen/tls/ca.crt'),
    ],
  },
  {
    service: 'prometheus',
    image:
      'quay.io/prometheus/prometheus@sha256:9332054523223e2ddc18d8101799d54a4a8d823b030c53216f063a6c117773cd',
    user: 'image',
    processGroup: true,
    port: null,
    volume: { name: 'obs-metrics', target: '/prometheus' },
    binds: [
      file(`${ASSETS}/dev/prometheus.yaml`, '/etc/prometheus/prometheus.yml'),
      file(
        `${PRIVATE}/grafana-metrics-password`,
        '/run/offscreen/grafana-metrics-password',
      ),
    ],
  },
  {
    service: 'loki',
    image:
      'docker.io/grafana/loki@sha256:b43c257ccfc925d4a50b8717cac61a3b51df8c48d01847936057e5c4075a24a7',
    user: 'image',
    processGroup: false,
    port: null,
    volume: { name: 'obs-logs', target: '/loki' },
    binds: [file(`${ASSETS}/dev/loki.yaml`, '/etc/loki/config.yaml')],
  },
  {
    service: 'tempo',
    image:
      'docker.io/grafana/tempo@sha256:64e2fbd56d9c2b3412a4b430a58ea59e91a670b1e75f920a0c702213ad145044',
    user: 'image',
    processGroup: false,
    port: null,
    volume: { name: 'obs-traces', target: '/var/tempo' },
    binds: [file(`${ASSETS}/dev/tempo.yaml`, '/etc/tempo/config.yaml')],
  },
  {
    service: 'grafana',
    image:
      'docker.io/grafana/grafana@sha256:d9425e704fa9dff189966b827fbc9b63befc5b443999c7b82193f1b1a73c74f7',
    user: 'image',
    processGroup: true,
    port: { container: '3000/tcp', from: 'grafanaPort' },
    volume: { name: 'obs-grafana', target: '/var/lib/grafana' },
    binds: [
      file(
        `${ASSETS}/dev/provisioning/datasources.yaml`,
        '/etc/grafana/provisioning/datasources/offscreen.yaml',
      ),
      file(
        `${PRIVATE}/grafana-metrics-password`,
        '/run/offscreen/grafana-metrics-password',
      ),
      file(
        `${ASSETS}/dev/provisioning/dashboards.yaml`,
        '/etc/grafana/provisioning/dashboards/offscreen.yaml',
      ),
      ...['overview', 'runtime', 'telemetry'].map((name) =>
        file(
          `${ASSETS}/dashboards/shared/${name}.json`,
          `/etc/grafana/offscreen-dashboards/${name}.json`,
        ),
      ),
    ],
  },
];

const CONTAINER_FORMAT =
  '{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Config.Labels}},"image":{{json .Config.Image}},"imageId":{{json .Image}},"user":{{json .Config.User}},"groups":{{json .HostConfig.GroupAdd}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{if index .State "Health"}}{{json (index .State "Health").Status}}{{else}}null{{end}}}';
const IMAGE_FORMAT = '{"id":{{json .Id}},"user":{{json .Config.User}}}';
const VOLUME_FORMAT = '{"name":{{json .Name}},"labels":{{json .Labels}}}';
const NETWORK_FORMAT =
  '{"id":{{json .Id}},"name":{{json .Name}},"labels":{{json .Labels}},"containers":{{json .Containers}}}';

export class CustodyError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function demand(condition, code) {
  if (!condition) throw new CustodyError(code);
}

/** The one Docker runner: argv only (no shell), finite deadline, bounded output, silent stderr. */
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
  const call = (args) => {
    try {
      return run(args);
    } catch {
      throw new CustodyError('docker-command');
    }
  };
  const docker = (...args) => call(['--context', context, ...args]);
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
      if (error instanceof CustodyError) throw error;
      throw new CustodyError('docker-output');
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
  return { call, docker, lines, json, ids };
}

function admitEngine(context, { call, docker }, io) {
  const out = call([
    'context',
    'inspect',
    context,
    '--format',
    '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}',
  ]).replace(/\r?\n$/, '');
  const split = out.lastIndexOf('|');
  demand(split > 0, 'engine');
  const host = out.slice(0, split);
  // Only the Desktop pipe candidate is probed; any other endpoint is decided without contact.
  const probe = !host.startsWith('npipe:')
    ? ''
    : docker('info', '--format', '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}');
  const engine = acceptEngine(
    { context, host, skipTlsVerify: out.slice(split + 1), probe },
    io,
  );
  demand(engine.ok, 'engine');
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

function ownedLabels(resource, project, kind, short) {
  const labels = resource.labels ?? {};
  demand(
    resource.name === `${project}_${short}` &&
      labels['com.docker.compose.project'] === project &&
      labels[`com.docker.compose.${kind}`] === short,
    `${kind}-labels`,
  );
}

/** Presence and ownership of one volume, and that only its own member (stopped or not) holds it. */
function checkVolume(docker, listing, project, short, owner) {
  const name = `${project}_${short}`;
  const present = listing.includes(name);
  if (present)
    ownedLabels(
      docker.json('volume', 'inspect', '--format', VOLUME_FORMAT, name),
      project,
      'volume',
      short,
    );
  const holders = docker.ids('ps', '-a', '--filter', `volume=${name}`);
  demand(
    holders.every((id) => id === owner),
    'volume-holder',
  );
  if (owner) {
    demand(present, 'volume-missing');
    demand(holders.length === 1, 'volume-holder');
  }
}

function checkNetwork(docker, project, members) {
  const name = `${project}_${NETWORK}`;
  const matches = docker
    .lines('network', 'ls', '--no-trunc', '--format', '{{.ID}}|{{.Name}}')
    .map((line) => line.split('|'))
    .filter((parts) => parts[1] === name);
  demand(matches.length <= 1, 'ambiguous-network');
  const holders = new Set(
    docker.ids('ps', '-a', '--filter', `network=${name}`),
  );
  let id = null;
  if (matches.length === 1) {
    [[id]] = matches;
    const network = docker.json(
      'network',
      'inspect',
      '--format',
      NETWORK_FORMAT,
      id,
    );
    demand(network.id === id, 'network-id');
    ownedLabels(network, project, 'network', NETWORK);
    // The endpoint map is the network's own view; null means no active endpoints.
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
  const owned = members.filter(Boolean);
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

function checkSourceFile(path, io) {
  let stat;
  try {
    stat = io.lstatSync(path);
  } catch {
    throw new CustodyError('source-missing');
  }
  demand(stat.isFile() && !stat.isSymbolicLink(), 'source-missing');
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
    // Path labels accept the UNC spelling of the same path, never the opaque form.
    const unc =
      (key.endsWith('working_dir') || key.endsWith('config_files')) &&
      typeof got === 'string' &&
      got.startsWith('\\\\') &&
      sameBindSource(got, value, io).ok;
    demand(got === value || unc, 'container-labels');
  }
}

function checkPorts(ports, spec, options) {
  const keys = Object.keys(ports ?? {});
  if (!spec.port) {
    demand(keys.length === 0, 'port-mapping');
    return;
  }
  const bound = ports?.[spec.port.container];
  demand(
    keys.length === 1 &&
      Array.isArray(bound) &&
      bound.length === 1 &&
      bound[0].HostIp === '127.0.0.1' &&
      bound[0].HostPort === options[spec.port.from],
    'port-mapping',
  );
}

function checkMounts(mounts, spec, { root, project }, io) {
  const count = spec.binds.length + (spec.volume ? 1 : 0);
  demand(Array.isArray(mounts) && mounts.length === count, 'mounts');
  const at = (target) => {
    const found = mounts.filter((m) => m.Destination === target);
    demand(found.length === 1, 'mounts');
    return found[0];
  };
  if (spec.volume) {
    const mount = at(spec.volume.target);
    demand(
      mount.Type === 'volume' &&
        mount.Name === `${project}_${spec.volume.name}` &&
        mount.RW === true,
      'volume-mount',
    );
  }
  for (const bind of spec.binds) {
    const mount = at(bind.target);
    const intended = `${root}/${bind.source}`;
    demand(mount.Type === 'bind' && mount.RW === false, 'bind-mount');
    checkSourceFile(intended, io);
    // One pair at a time, so a swapped source cannot satisfy another destination.
    demand(verifyBindMounts([mount.Source], [intended], io).ok, 'mount-source');
  }
}

function checkContainer(docker, id, spec, options, identity, networkId, io) {
  const c = docker.json(
    'container',
    'inspect',
    '--format',
    CONTAINER_FORMAT,
    id,
  );
  const { project } = options;
  demand(
    c.id === id && c.name === `/${project}-${spec.service}-1`,
    'container-identity',
  );
  checkLabels(c.labels, options, spec.service, io);
  demand(c.image === spec.image, 'image-reference');
  const image = docker.json(
    'image',
    'inspect',
    '--format',
    IMAGE_FORMAT,
    spec.image,
  );
  demand(
    /^sha256:[0-9a-f]{64}$/.test(image.id) && c.imageId === image.id,
    'image-id',
  );
  const user =
    spec.user === 'process'
      ? `${identity.uid}:${identity.gid}`
      : (image.user ?? '');
  demand((c.user ?? '') === user, 'container-user');
  const groups = spec.processGroup ? [String(identity.gid)] : [];
  demand(
    JSON.stringify(c.groups ?? []) === JSON.stringify(groups),
    'container-groups',
  );
  checkPorts(c.ports, spec, options);
  checkMounts(c.mounts, spec, options, io);
  demand(STATUSES.includes(c.status), 'container-status');
  const names = Object.keys(c.networks ?? {});
  const name = `${project}_${NETWORK}`;
  demand(names.length === 1 && names[0] === name, 'container-networks');
  // A member that never started may not carry the network ID yet.
  const attached = c.networks[name]?.NetworkID ?? '';
  demand(
    attached === networkId || (attached === '' && c.status !== 'running'),
    'network-id',
  );
  const health = c.health ?? 'none';
  demand(/^[a-z]{1,16}$/.test(health), 'container-health');
  return { service: spec.service, id, status: c.status, health };
}

function checkOptions({ root, context, project, otlpPort, grafanaPort }) {
  demand(
    typeof root === 'string' &&
      root.startsWith('/') &&
      /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(context ?? '') &&
      /^[a-z0-9][a-z0-9_-]*$/.test(project ?? '') &&
      [otlpPort, grafanaPort].every((p) => /^[1-9][0-9]{3,4}$/.test(p ?? '')),
    'arguments',
  );
}

/**
 * Verifies the whole group, present or not, and returns one bounded record per member in fixed order:
 * `{service, id: string|null, status, health}`. `activation` additionally requires every bind source.
 */
export function inspectGroup(options, deps = {}) {
  checkOptions(options);
  const io = deps.io ?? realIo();
  const docker = client(options.context, deps.run ?? dockerRunner);
  let identity;
  try {
    identity = (deps.structure ?? validateObservabilityStructure)(options.root);
  } catch {
    throw new CustodyError('structure');
  }
  if (deps.activation)
    for (const spec of SERVICE_SPECS)
      for (const bind of spec.binds)
        checkSourceFile(`${options.root}/${bind.source}`, io);
  admitEngine(options.context, docker, io);
  const { project } = options;
  const members = SERVICE_SPECS.map((spec) =>
    memberId(docker, project, spec.service),
  );
  const volumes = docker.lines('volume', 'ls', '--format', '{{.Name}}');
  SERVICE_SPECS.forEach((spec, i) => {
    if (spec.volume)
      checkVolume(docker, volumes, project, spec.volume.name, members[i]);
  });
  const networkId = checkNetwork(docker, project, members);
  return SERVICE_SPECS.map((spec, i) =>
    members[i]
      ? checkContainer(
          docker,
          members[i],
          spec,
          options,
          identity,
          networkId,
          io,
        )
      : { service: spec.service, id: null, status: 'absent', health: 'none' },
  );
}

/** One unauthenticated, non-redirecting attempt with a hard deadline and a body cap. */
function healthAttempt(port, timeoutMs) {
  return new Promise((done) => {
    const req = request({
      host: '127.0.0.1',
      port,
      path: '/api/health',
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
        if (size > HEALTH_MAX_BYTES) return settle(false);
        chunks.push(chunk);
      });
      res.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          settle(body?.database === 'ok');
        } catch {
          settle(false);
        }
      });
    });
    req.end();
  });
}

export async function waitForGrafana(
  port,
  {
    attemptMs = HEALTH_ATTEMPT_MS,
    totalMs = HEALTH_TOTAL_MS,
    pauseMs = HEALTH_PAUSE_MS,
  } = {},
) {
  const deadline = Date.now() + totalMs;
  for (let left = totalMs; left > 0; left = deadline - Date.now()) {
    if (await healthAttempt(port, Math.min(attemptMs, left))) return true;
    await new Promise((resume) => setTimeout(resume, pauseMs));
  }
  return false;
}

export async function main(argv, deps = {}) {
  const [command, ...args] = argv;
  const refused = (code) => ({ code: 1, out: '', err: `refuse ${code}\n` });
  if (command === 'health' && args.length === 1 && /^\d{1,5}$/.test(args[0])) {
    const ready = await waitForGrafana(Number(args[0]), deps.health);
    return ready
      ? { code: 0, out: 'ok\n', err: '' }
      : refused('grafana-not-ready');
  }
  if ((command === 'inspect' || command === 'activate') && args.length === 5) {
    const [root, context, project, otlpPort, grafanaPort] = args;
    try {
      const members = inspectGroup(
        { root, context, project, otlpPort, grafanaPort },
        { ...deps, activation: command === 'activate' },
      );
      const out = members.map(
        (m) => `${m.service} ${m.id ?? '-'} ${m.status} ${m.health}\n`,
      );
      return { code: 0, out: `${out.join('')}ok\n`, err: '' };
    } catch (error) {
      return refused(error instanceof CustodyError ? error.code : 'unreadable');
    }
  }
  return {
    code: 2,
    out: '',
    err: 'usage: inspect|activate <root> <context> <project> <otlpPort> <grafanaPort> | health <port>\n',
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
