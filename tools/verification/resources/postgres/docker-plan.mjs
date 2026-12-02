import { randomBytes } from 'node:crypto';
import { readFileSync, statfsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { parsePins } from '../../../../infra/platform/common/pins.mjs';

export const VERIFY_RUN_LABEL = 'offscreen.verify.run';
export const VERIFY_DATABASE_NAME = 'offscreen_db_test';
export const VERIFY_ADMIN_ROLE = 'verify_admin';
export const VERIFY_RUNTIME_ROLE = 'verify_runtime';

export const HEADROOM_BYTES = 2 * 1024 ** 3;
export const MIN_DISK_FREE_BYTES = 2 * 1024 ** 3;
export const TMPFS_DATA_MIB = 256;

/** Docker Desktop WSL engine-side capacity reader (VER02-R01). */
export const DOCKER_DESKTOP_WSL_DISTRO = 'docker-desktop';
export const DOCKER_DESKTOP_READ_TIMEOUT_MS = 15_000;
const DOCKER_DESKTOP_OS = 'Docker Desktop';
const WSL_KERNEL_RE = /-microsoft-standard-WSL2\b/;
const ENGINE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE_ROOT_RE =
  /^\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const IDENTITY_FORMAT = '{{.ID}}|{{.OperatingSystem}}|{{.KernelVersion}}';

/**
 * Fixed script run inside the already-running docker-desktop distribution. The only variable input is the validated DockerRootDir
 * (positional argument, never interpolated). It requires exactly one process whose comm is `dockerd`, reads that daemon's own
 * `engine-id` through its process root, and statfs-es the daemon's engine root through the same process root. Read-only.
 */
const DOCKER_DESKTOP_MEASURE_SCRIPT = [
  'root="$1"; found=0; pid=""',
  'for d in /proc/[0-9]*; do',
  '  [ "$(cat "$d/comm" 2>/dev/null)" = dockerd ] || continue',
  '  found=$((found+1)); pid="${d#/proc/}"',
  'done',
  '[ "$found" -eq 1 ] || exit 3',
  'base="/proc/$pid/root$root"',
  'id=$(cat "$base/engine-id" 2>/dev/null) || exit 4',
  'out=$(stat -f -c "%S %a" "$base" 2>/dev/null) || exit 5',
  'set -- $out',
  'echo "pid=$pid"; echo "engine-id=$id"; echo "bsize=$1"; echo "bavail=$2"',
].join('\n');

/** Closed Docker profiles for VER02; replicated/dual-replicated belong to CNPG adapters. */
export const POSTGRES_DOCKER_PROFILES = Object.freeze({
  single: Object.freeze({
    memoryMiB: 768,
    cpus: 1,
    maxConnections: 100,
    tmpfsDataMiB: TMPFS_DATA_MIB,
  }),
  constrained: Object.freeze({
    memoryMiB: 384,
    cpus: 0.5,
    maxConnections: 20,
    tmpfsDataMiB: TMPFS_DATA_MIB,
  }),
});

const moduleDir = dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = join(moduleDir, '../../../..');

/**
 * @param {NodeJS.ProcessEnv} env
 */
export function refuseDockerEnvOverrides(env = process.env) {
  if (env.DOCKER_HOST || env.DOCKER_CONTEXT || env.DOCKER_TLS_VERIFY) {
    return {
      ok: false,
      reason: 'docker-endpoint-override',
      message: 'Docker endpoint override refused',
    };
  }
  if (env.DATABASE_URL) {
    return {
      ok: false,
      reason: 'database-url-reuse',
      message: 'DATABASE_URL reuse refused',
    };
  }
  return { ok: true };
}

/**
 * @param {string} text
 */
export function parseMemAvailableBytes(text) {
  const match = String(text ?? '').match(/^MemAvailable:\s+(\d+)\s+kB/im);
  if (!match) return null;
  return Number.parseInt(match[1], 10) * 1024;
}

/**
 * @param {string} path
 */
export function readPathFreeBytes(path) {
  try {
    const stats = statfsSync(path);
    return Number(stats.bsize) * Number(stats.bavail);
  } catch {
    return null;
  }
}

/**
 * Strict identity decode. Only an exact `<uuid>|Docker Desktop|<...-microsoft-standard-WSL2>` line positively identifies a
 * Docker Desktop WSL engine; anything else (including classic engines) returns null and keeps the native statfs route.
 * @param {string} stdout
 * @returns {{ id: string } | null}
 */
export function parseDockerDesktopWslIdentity(stdout) {
  const lines = String(stdout ?? '')
    .split(/\r?\n/)
    .filter((row) => row !== '');
  if (lines.length !== 1) return null;
  const parts = lines[0].split('|');
  if (parts.length !== 3) return null;
  const [id, operatingSystem, kernel] = parts;
  if (!ENGINE_ID_RE.test(id)) return null;
  if (operatingSystem !== DOCKER_DESKTOP_OS) return null;
  if (!WSL_KERNEL_RE.test(kernel)) return null;
  return { id };
}

/**
 * Engine-side free-capacity reader for Docker Desktop on WSL, whose DockerRootDir is not visible in the Ubuntu distribution.
 * Never substitutes Windows or Ubuntu filesystem space: capacity is the daemon's own engine-root statfs, accepted only when the
 * daemon's engine-id equals the engine identity reported by the Docker CLI. Does not start a stopped distribution.
 * @param {{ run: Function, engineId: string, dockerRoot: string, timeoutMs?: number }} input
 * @returns {{ ok: true, bytes: number } | { ok: false, detail: string }}
 */
export function readDockerDesktopWslFreeBytes({
  run,
  engineId,
  dockerRoot,
  timeoutMs = DOCKER_DESKTOP_READ_TIMEOUT_MS,
}) {
  if (
    typeof dockerRoot !== 'string' ||
    dockerRoot.length > 128 ||
    !SAFE_ROOT_RE.test(dockerRoot) ||
    dockerRoot.split('/').includes('..')
  ) {
    return { ok: false, detail: 'docker-root-unsafe' };
  }
  const failed = (result, detail) => ({
    ok: false,
    detail: result?.timedOut === true ? 'reader-timeout' : detail,
  });
  let running;
  try {
    running = run('wsl.exe', ['--list', '--running', '--quiet'], { timeoutMs });
  } catch {
    return { ok: false, detail: 'reader-unavailable' };
  }
  if (!running?.ok) return failed(running, 'reader-unavailable');
  // wsl.exe lists names as UTF-16; a utf8 decode leaves NULs/BOM/replacement characters that carry no information.
  const names = String(running.stdout ?? '')
    .replace(/[\0\uFEFF\uFFFD]/g, '')
    .split(/\r?\n/)
    .map((row) => row.trim());
  if (!names.includes(DOCKER_DESKTOP_WSL_DISTRO))
    return { ok: false, detail: 'distro-not-running' };

  let measured;
  try {
    measured = run(
      'wsl.exe',
      [
        '--distribution',
        DOCKER_DESKTOP_WSL_DISTRO,
        '--cd',
        '/',
        '--exec',
        '/bin/sh',
        '-c',
        DOCKER_DESKTOP_MEASURE_SCRIPT,
        'sh',
        dockerRoot,
      ],
      { timeoutMs },
    );
  } catch {
    return { ok: false, detail: 'reader-unavailable' };
  }
  if (!measured?.ok) return failed(measured, 'reader-failed');
  const lines = String(measured.stdout ?? '')
    .split(/\r?\n/)
    .filter((row) => row !== '');
  const shape = [
    /^pid=(\d{1,10})$/,
    /^engine-id=([0-9a-f-]{36})$/,
    /^bsize=(\d{1,9})$/,
    /^bavail=(\d{1,18})$/,
  ];
  if (lines.length !== shape.length)
    return { ok: false, detail: 'reader-malformed' };
  const values = [];
  for (let index = 0; index < shape.length; index += 1) {
    const match = lines[index].match(shape[index]);
    if (!match) return { ok: false, detail: 'reader-malformed' };
    values.push(match[1]);
  }
  const [, observedEngineId, bsize, bavail] = values;
  if (
    typeof engineId !== 'string' ||
    !ENGINE_ID_RE.test(engineId) ||
    observedEngineId !== engineId
  ) {
    return { ok: false, detail: 'engine-identity-mismatch' };
  }
  const blockSize = Number(bsize);
  const bytes = blockSize * Number(bavail);
  if (!(blockSize > 0) || !Number.isSafeInteger(bytes))
    return { ok: false, detail: 'reader-malformed' };
  return { ok: true, bytes };
}

/**
 * @param {string} stdout
 */
function parseDockerRootDir(stdout) {
  const line = String(stdout ?? '')
    .split('\n')
    .map((row) => row.trim())
    .find(Boolean);
  return line && line !== '/' ? line : '/';
}

/**
 * @typedef {{
 *   ok: boolean,
 *   stdout: string,
 *   stderr?: string,
 * }} CommandResult
 */

/**
 * @param {CommandResult} active
 * @param {CommandResult} endpointResult
 * @param {string} [platform]
 */
export function validateLocalDockerContext(
  active,
  endpointResult,
  platform = process.platform,
) {
  const contextName = active.stdout.trim();
  if (!active.ok || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(contextName)) {
    return {
      ok: false,
      reason: 'docker-context-unavailable',
      contextName: null,
    };
  }
  let endpoint;
  try {
    endpoint = endpointResult.ok ? JSON.parse(endpointResult.stdout) : null;
  } catch {
    endpoint = null;
  }
  if (typeof endpoint !== 'string') {
    return { ok: false, reason: 'docker-endpoint-unreadable', contextName };
  }
  const isUnix = endpoint.startsWith('unix:///');
  const isNpipe = endpoint.startsWith('npipe://');
  if (platform === 'linux' || platform === 'android') {
    if (!isUnix) {
      return {
        ok: false,
        reason: 'docker-endpoint-not-local',
        contextName,
        endpoint,
      };
    }
  } else if (!isUnix && !isNpipe) {
    return {
      ok: false,
      reason: 'docker-endpoint-not-local',
      contextName,
      endpoint,
    };
  }
  return { ok: true, contextName, endpoint };
}

/**
 * @param {{
 *   readFile?: (path: string) => string,
 *   repoRoot?: string,
 * }} [deps]
 */
export function loadPinnedPostgresImage(deps = {}) {
  const repoRoot = deps.repoRoot ?? defaultRepoRoot;
  const readFile = deps.readFile ?? ((path) => readFileSync(path, 'utf8'));
  const pinPath = join(
    repoRoot,
    'tools/verification/resources/postgres/image.pin',
  );
  const pins = parsePins(readFile(pinPath), [
    'POSTGRES_IMAGE',
    'POSTGRES_DIGEST',
  ]);
  return {
    image: pins.POSTGRES_IMAGE,
    digest: pins.POSTGRES_DIGEST,
  };
}

/**
 * Normalize docker image inspect Id to bare sha256 hex.
 * @param {string} raw
 */
export function normalizeImageId(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (value.startsWith('sha256:'))
    return value.slice('sha256:'.length).toLowerCase();
  return value.toLowerCase();
}

/**
 * @param {{
 *   image: string,
 *   live: boolean,
 *   run: (command: string, args: string[]) => CommandResult,
 * }} input
 */
export function resolvePinnedPostgresImageId({ image, live, run }) {
  const inspect = run('docker', [
    'image',
    'inspect',
    image,
    '--format',
    '{{json .Id}}',
  ]);
  if (inspect.ok) {
    try {
      const parsed = JSON.parse(inspect.stdout);
      const imageId = normalizeImageId(
        typeof parsed === 'string' ? parsed : '',
      );
      if (imageId) {
        return { ok: true, image, imageId, pulled: false };
      }
    } catch {
      /* fall through */
    }
  }
  if (!live) {
    return {
      ok: false,
      reason: 'image-not-local',
      message: `pinned image ${image} is not available locally`,
    };
  }
  const pull = run('docker', ['pull', image]);
  if (!pull.ok) {
    return {
      ok: false,
      reason: 'image-pull-failed',
      message: `failed to pull pinned image ${image}`,
    };
  }
  const afterPull = run('docker', [
    'image',
    'inspect',
    image,
    '--format',
    '{{json .Id}}',
  ]);
  if (!afterPull.ok) {
    return {
      ok: false,
      reason: 'image-inspect-failed',
      message: `pinned image ${image} unreadable after pull`,
    };
  }
  try {
    const parsed = JSON.parse(afterPull.stdout);
    const imageId = normalizeImageId(typeof parsed === 'string' ? parsed : '');
    if (!imageId) {
      return { ok: false, reason: 'image-id-unavailable' };
    }
    return { ok: true, image, imageId, pulled: true };
  } catch {
    return { ok: false, reason: 'image-id-unavailable' };
  }
}

/**
 * @param {string} runId
 * @param {() => Buffer} [random]
 */
export function generatePostgresResourceIdentity(
  runId,
  random = () => randomBytes(32),
) {
  const suffix = randomBytes(8).toString('hex');
  return {
    runId,
    containerName: `offscreen-verify-pg-${suffix}`,
    labels: { [VERIFY_RUN_LABEL]: runId },
    database: VERIFY_DATABASE_NAME,
    adminRole: VERIFY_ADMIN_ROLE,
    runtimeRole: VERIFY_RUNTIME_ROLE,
    credentials: {
      adminPassword: random().toString('hex'),
      runtimePassword: random().toString('hex'),
    },
  };
}

/**
 * @param {{
 *   profile: string,
 *   runId?: string,
 *   live?: boolean,
 *   env?: NodeJS.ProcessEnv,
 *   run?: (command: string, args: string[]) => CommandResult,
 *   readMeminfo?: () => string,
 *   readDiskFree?: (path: string) => number | null,
 *   random?: () => Buffer,
 *   platform?: string,
 * }} options
 */
export function planPostgresDockerResource(options) {
  const {
    profile,
    runId = randomBytes(8).toString('hex'),
    live = false,
    env = process.env,
    run = () => ({ ok: false, stdout: '', stderr: 'run adapter missing' }),
    readMeminfo = () => readFileSync('/proc/meminfo', 'utf8'),
    readDiskFree = readPathFreeBytes,
    random,
    platform = process.platform,
  } = options;

  const envGate = refuseDockerEnvOverrides(env);
  if (!envGate.ok) return envGate;

  const profileSpec = POSTGRES_DOCKER_PROFILES[profile];
  if (!profileSpec) {
    return {
      ok: false,
      reason: 'unsupported-profile',
      message: `unsupported postgres docker profile: ${profile}`,
    };
  }

  const active = run('docker', ['context', 'show']);
  const contextName = active.stdout.trim();
  const endpointResult = run('docker', [
    'context',
    'inspect',
    contextName,
    '--format',
    '{{json .Endpoints.docker.Host}}',
  ]);
  const context = validateLocalDockerContext(active, endpointResult, platform);
  if (!context.ok) return context;

  const info = run('docker', ['info', '--format', '{{.DockerRootDir}}']);
  if (!info.ok) {
    return { ok: false, reason: 'docker-info-unavailable' };
  }

  const memAvailable = parseMemAvailableBytes(readMeminfo());
  const requiredBytes = profileSpec.memoryMiB * 1024 ** 2 + HEADROOM_BYTES;
  if (memAvailable == null || memAvailable < requiredBytes) {
    return {
      ok: false,
      reason: 'insufficient-memory',
      memAvailableBytes: memAvailable,
      requiredBytes,
    };
  }

  const dockerRoot = parseDockerRootDir(info.stdout);
  // Capacity is measured afresh on every plan. Docker Desktop on WSL keeps DockerRootDir inside the docker-desktop distribution, so a
  // host statfs of that path is absent or a different filesystem; only a positively identified engine uses the engine-side reader.
  const desktop =
    platform === 'linux'
      ? parseDockerDesktopWslIdentity(
          run('docker', ['info', '--format', IDENTITY_FORMAT]).stdout,
        )
      : null;
  let diskFree;
  let diskMeasure = 'native-statfs';
  if (desktop) {
    diskMeasure = 'docker-desktop-wsl';
    const measured = readDockerDesktopWslFreeBytes({
      run,
      engineId: desktop.id,
      dockerRoot,
    });
    if (!measured.ok) {
      return {
        ok: false,
        reason: 'docker-desktop-capacity-unverified',
        detail: measured.detail,
        requiredBytes: MIN_DISK_FREE_BYTES,
      };
    }
    diskFree = measured.bytes;
  } else {
    diskFree = readDiskFree(dockerRoot);
  }
  if (diskFree == null || diskFree < MIN_DISK_FREE_BYTES) {
    return {
      ok: false,
      reason: 'insufficient-disk',
      diskFreeBytes: diskFree,
      requiredBytes: MIN_DISK_FREE_BYTES,
      diskMeasure,
    };
  }

  const pin = loadPinnedPostgresImage();
  const image = resolvePinnedPostgresImageId({
    image: pin.image,
    live,
    run,
  });
  if (!image.ok) return image;

  const identity = generatePostgresResourceIdentity(runId, random);

  return {
    ok: true,
    plan: {
      schemaVersion: 1,
      kind: 'postgres',
      profile,
      live,
      runId,
      dockerContext: context.contextName,
      image: image.image,
      imageId: image.imageId,
      imagePulled: image.pulled,
      containerName: identity.containerName,
      labels: identity.labels,
      database: identity.database,
      adminRole: identity.adminRole,
      runtimeRole: identity.runtimeRole,
      limits: {
        memoryMiB: profileSpec.memoryMiB,
        cpus: profileSpec.cpus,
        maxConnections: profileSpec.maxConnections,
        tmpfsDataMiB: profileSpec.tmpfsDataMiB,
      },
      preflight: {
        memAvailableBytes: memAvailable,
        requiredMemoryBytes: requiredBytes,
        diskFreeBytes: diskFree,
        diskMeasure,
        dockerRoot,
      },
      credentials: identity.credentials,
    },
  };
}

/**
 * @param {{
 *   containerId: string,
 *   plan: { runId: string, imageId: string, labels: Record<string, string> },
 *   run: (command: string, args: string[]) => CommandResult,
 * }} input
 */
export function assertOwnedContainerIdentity({ containerId, plan, run }) {
  if (!containerId || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
    return { ok: false, reason: 'foreign-container-id' };
  }
  const inspect = run('docker', [
    'inspect',
    containerId,
    '--format',
    '{{json .}}',
  ]);
  if (!inspect.ok) {
    return { ok: false, reason: 'container-unreadable' };
  }
  let rows;
  try {
    rows = JSON.parse(inspect.stdout);
  } catch {
    return { ok: false, reason: 'container-unreadable' };
  }
  const info = Array.isArray(rows) ? rows[0] : rows;
  if (!info) {
    return { ok: false, reason: 'container-unreadable' };
  }
  const labels = info.Config?.Labels ?? {};
  if (labels[VERIFY_RUN_LABEL] !== plan.runId) {
    return { ok: false, reason: 'foreign-run-label' };
  }
  const observedId = normalizeImageId(info.Image);
  const expectedId = normalizeImageId(plan.imageId);
  if (
    !observedId ||
    !expectedId ||
    (observedId !== expectedId &&
      !observedId.startsWith(expectedId) &&
      !expectedId.startsWith(observedId))
  ) {
    return { ok: false, reason: 'foreign-image-id' };
  }
  return { ok: true, containerId, runId: plan.runId };
}
