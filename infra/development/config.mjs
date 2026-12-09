// Checkout-local development configuration. Pure functions plus a tiny CLI; no Docker,
// no network, no port selection. `setup` writes the ignored `.env.*` files once (and the native host
// identity), `emit` prints one validated role's variables for scripts/dev.sh (never to a terminal).
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  linkSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import process from 'node:process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  RUNTIME_DIR,
  derivedEnv,
  identityAbsent,
  readPrivateFile,
  setupIdentity,
  validateIdentity,
  waitForApi,
} from './host-identity.mjs';
import {
  observabilityIdentityAbsent,
  readMetricsPassword,
  setupObservabilityIdentity,
  validateObservabilityIdentity,
  validateObservabilityStructure,
} from './observability-identity.mjs';

export const DATABASE = 'game';
export const SENTINEL = 'OFFSCREEN_CONFIG_OK';
/** Reserved API port of the DB-only E1 compose shape that has no API_PORT key. */
export const LEGACY_API_PORT = 3001;

const ROLE_FILES = {
  compose: '.env.compose',
  postgres: '.env.postgres',
  api: '.env.api',
  migrate: '.env.migrate',
  web: '.env.web',
  redisPorts: '.env.redis.ports',
  redisProbe: '.env.redis.probe',
  redisRuntime: '.env.redis.runtime',
  temporalPorts: '.env.temporal.ports',
  objectsPorts: '.env.objects.ports',
  observabilityPorts: '.env.observability.ports',
  phoenixPorts: '.env.phoenix.ports',
};
/** Native Phoenix signing secret and initial admin password; read by Compose only, never an emitted role. */
const PHOENIX_SECRETS_FILE = '.env.phoenix';
const PHOENIX_SECRETS_KEYS = [
  'PHOENIX_SECRET',
  'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
];
/** Operator-written Phoenix ingest API key; read only by agent tracing projection, never an emitted role. */
const PHOENIX_INGEST_FILE = '.env.phoenix.ingest';
const PHOENIX_INGEST_KEYS = ['PHOENIX_API_KEY'];
/** Initial Grafana admin credential: read by Compose and activation validation, never an emitted role. */
const GRAFANA_ADMIN_FILE = '.env.observability.grafana';
const GRAFANA_ADMIN_KEYS = [
  'GF_SECURITY_ADMIN_USER',
  'GF_SECURITY_ADMIN_PASSWORD',
];
/** Optional services admitted by `setupService`. */
const SERVICES = ['phoenix', 'redis', 'temporal', 'objects', 'observability'];
/** Optional port metadata that a new optional port must not collide with (read-only; a service skips its own file). */
const OPTIONAL_PORT_FILES = {
  '.env.redis.ports': ['COMPOSE_PROJECT_NAME', 'REDIS_PORT'],
  '.env.objects.ports': ['COMPOSE_PROJECT_NAME', 'OBJECT_STORAGE_PORT'],
  '.env.temporal.ports': [
    'COMPOSE_PROJECT_NAME',
    'TEMPORAL_PORT',
    'TEMPORAL_UI_PORT',
  ],
  '.env.observability.ports': [
    'COMPOSE_PROJECT_NAME',
    'OTLP_PORT',
    'GRAFANA_PORT',
  ],
  '.env.phoenix.ports': ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
};
const REDIS_DIR = 'redis';
/** Local scripted story play. `.env.play` present means the whole story set is supplied. */
const PLAY_FILE = '.env.play';
const PLAY_KEYS = [
  'WORKER_HEALTH_PORT',
  'PAYLOAD_CODEC_KEY',
  'STORY_QUOTE_KEY',
  'MODELS_TRANSPORT',
];
const PLAY_MODES = new Set(['live', 'scripted']);
const PLAY_ROUTE_FILE = '.env.play.route.json';
export const PLAY_AUTHORIZATION_FILE = '.env.play.authorization.json';
const PLAY_LIVE_BOOTSTRAP_FILE = '.env.play.live-bootstrap.json';
export { PLAY_LIVE_BOOTSTRAP_FILE as PLAY_LIVE_BOOTSTRAP_RECEIPT_FILE };
const PLAY_LIVE_ACTIVATION_FILE = '.env.play.live-activation.json';
export { PLAY_LIVE_ACTIVATION_FILE as PLAY_LIVE_ACTIVATION_RECEIPT_FILE };
const PLAY_PROVIDER_FILE = '.env.play.provider';
const PLAY_PROVIDER_KEYS = ['MODELS_API_KEY'];
const LIVE_MODELS_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const FUNDING_FILE = '.env.play.funding';
const FUNDING_KEYS = ['FUNDING_LANE_ID', 'FUNDED_ACCOUNT_IDS'];
const OBJECTS_FILE = '.env.objects';
const OBJECTS_KEYS = [
  'OBJECT_STORAGE_ACCESS_KEY_ID',
  'OBJECT_STORAGE_SECRET_ACCESS_KEY',
];
export const OBJECTS_BUCKET = 'offscreen-dev';
const PLAY_QUEUE = 'story-play-dev';
const BUILD_ID = 'dev';
const REDIS_ACL = 'users.acl';
const REDIS_CACHE_GRANTS =
  '~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe';
const REDIS_PROBE_GRANTS = '-@all +ping';
const BASE_ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'];
const COMPOSE_KEYS = [
  'COMPOSE_PROJECT_NAME',
  'DOCKER_CONTEXT',
  'WEB_PORT',
  'API_PORT',
  'POSTGRES_PORT',
];
const FILE_KEYS = {
  compose: COMPOSE_KEYS,
  postgres: [
    'POSTGRES_PASSWORD',
    'GAME_MIGRATE_PASSWORD',
    'GAME_RUNTIME_PASSWORD',
  ],
  api: [
    'API_HOST',
    'API_PORT',
    'DATABASE_URL',
    'DB_POOL_MAX',
    'APP_ORIGIN',
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_COOKIE_PREFIX',
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
  ],
  migrate: [
    'DATABASE_URL',
    'DB_MIGRATE_EXPECTED_DATABASE',
    'DB_MIGRATE_EXPECTED_ROLE',
  ],
  web: ['PORT', 'API_INTERNAL_URL'],
  redisPorts: ['COMPOSE_PROJECT_NAME', 'REDIS_PORT'],
  redisProbe: ['REDISCLI_AUTH'],
  redisRuntime: ['CACHE_REDIS_URL'],
  temporalPorts: ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  objectsPorts: ['COMPOSE_PROJECT_NAME', 'OBJECT_STORAGE_PORT'],
  observabilityPorts: ['COMPOSE_PROJECT_NAME', 'OTLP_PORT', 'GRAFANA_PORT'],
  phoenixPorts: ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
};
/** Developer inspection opt-in: the one extra line a role file may carry, added by hand. */
const OPT_IN_KEYS = { api: 'DEV_INSPECTORS', web: 'OFFSCREEN_DEV_WORKBENCH' };
/**
 * Local Admin access (`pnpm dev:admin`). Only the active file makes the API start with Admin. The API
 * reads the same file with packages/domain/admin/src/local-profile.ts, so the two must accept the same
 * keys and formats.
 */
export const ADMIN_FILES = {
  active: '.env.admin',
  disabled: '.env.admin.disabled',
};
export const ADMIN_DATABASE_ROLE = 'game_admin_allowance';
const ADMIN_KEYS = [
  'ADMIN_PROJECT',
  'ADMIN_USER_ID',
  'ADMIN_DESIGNATION_ID',
  'ADMIN_EXPIRES_AT',
  'ADMIN_DATABASE_URL',
];
const LOWERCASE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UTC_INSTANT =
  /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?Z$/;
const EMPTY_ALLOWED = new Set(['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']);
const SECRET = /^[A-Za-z0-9_-]{43}$/;
/** Local Grafana login only (127.0.0.1): any short word is allowed; setup still generates a strong one. */
const LOCAL_GRAFANA_PASSWORD = /^[A-Za-z0-9_-]+$/;
/** Phoenix requires at least 32 characters with a lowercase letter and a digit. */
const PHOENIX_SIGNING_SECRET = /^(?=.*[a-z])(?=.*[0-9])[a-z0-9]{32,}$/;

/** Project name derived from the canonical checkout path, never from a branch or supplied name. */
export function projectName(root) {
  return `offscreen-${createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 16)}`;
}

/** Legacy E1 bound: decimal 1..65535 (DB-only compatibility). */
function legacyPort(value, label) {
  if (
    !/^[0-9]{1,5}$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > 65535
  ) {
    throw new Error(`${label} must be a decimal port from 1 to 65535`);
  }
  return Number(value);
}

/** New ports: exact decimal 1024..65535 with no leading zero. */
function port(value, label) {
  if (
    typeof value !== 'string' ||
    !/^[1-9][0-9]{3,4}$/.test(value) ||
    Number(value) < 1024 ||
    Number(value) > 65535
  ) {
    throw new Error(
      `${label} must be an exact decimal port from 1024 to 65535`,
    );
  }
  return Number(value);
}

function secret() {
  return randomBytes(32).toString('base64url');
}

/** Phoenix auth signing secret: lowercase hex, at least 32 characters. */
function phoenixSigningSecret() {
  return randomBytes(32).toString('hex');
}

function uri(role, password, postgresPort) {
  return `postgresql://${role}:${password}@127.0.0.1:${postgresPort}/${DATABASE}`;
}

function serialize(values) {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;
}

/** Create every role file exclusively (mode 0600); refuses to touch anything that already exists. */
export function setup(root, { context, webPort, apiPort, postgresPort }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(context ?? ''))
    throw new Error('docker context must be one ordinary name');
  const web = port(webPort, 'web port');
  const api = port(apiPort, 'api port');
  const pg = port(postgresPort, 'postgres port');
  if (new Set([web, api, pg]).size !== 3)
    throw new Error('web, api and postgres ports must all differ');
  const project = projectName(root);
  const passwords = {
    postgres: secret(),
    migrate: secret(),
    runtime: secret(),
  };
  const files = {
    compose: {
      COMPOSE_PROJECT_NAME: project,
      DOCKER_CONTEXT: context,
      WEB_PORT: web,
      API_PORT: api,
      POSTGRES_PORT: pg,
    },
    postgres: {
      POSTGRES_PASSWORD: passwords.postgres,
      GAME_MIGRATE_PASSWORD: passwords.migrate,
      GAME_RUNTIME_PASSWORD: passwords.runtime,
    },
    api: {
      API_HOST: '127.0.0.1',
      API_PORT: api,
      DATABASE_URL: uri('game_runtime', passwords.runtime, pg),
      DB_POOL_MAX: 2,
      APP_ORIGIN: `http://127.0.0.1:${web}`,
      BETTER_AUTH_SECRET: secret(),
      BETTER_AUTH_COOKIE_PREFIX: project,
      // Fill in a GitHub OAuth app for local use before starting the API (see docs/runbooks/development.md).
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
    },
    migrate: {
      DATABASE_URL: uri('game_migrate', passwords.migrate, pg),
      DB_MIGRATE_EXPECTED_DATABASE: DATABASE,
      DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
    },
    web: { PORT: web, API_INTERNAL_URL: `https://127.0.0.1:${api}` },
  };
  const targets = Object.keys(files).map((name) =>
    join(root, ROLE_FILES[name]),
  );
  for (const target of targets) {
    if (exists(target))
      throw new Error(
        `${target} already exists; setup never overwrites or adopts a file`,
      );
  }
  for (const [name, values] of Object.entries(files)) {
    writeExclusive(join(root, ROLE_FILES[name]), serialize(values), 0o600);
  }
  return project;
}

/** Exclusive no-follow create with an exact final mode (independent of umask). */
function writeExclusive(path, text, mode) {
  const fd = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    mode,
  );
  try {
    fchmodSync(fd, mode);
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** The generated hashes-only ACL; the only place the allowlist is spelled out. */
function redisAcl(runtimePassword, probePassword) {
  return [
    'user default off',
    `user cache on #${sha256(runtimePassword)} ${REDIS_CACHE_GRANTS}`,
    `user probe on #${sha256(probePassword)} ${REDIS_PROBE_GRANTS}`,
    '',
  ].join('\n');
}

/** Ports of other optional services already configured; any unreadable or malformed one refuses. */
function otherOptionalPorts(root, project, own) {
  const ports = [];
  for (const [name, keys] of Object.entries(OPTIONAL_PORT_FILES)) {
    if (name === own || !exists(join(root, name))) continue;
    const values = readPrivateNamed(root, name, [keys]);
    if (values.COMPOSE_PROJECT_NAME !== project)
      throw new Error(`${name} belongs to another checkout`);
    for (const key of keys.slice(1))
      ports.push(port(values[key], `${name} ${key}`));
  }
  return ports;
}

/**
 * Explicit setup of one optional service: absent destinations only, private role files, no Docker.
 * Redis passwords are generated here and written only to 0600 role files; the ACL holds hashes only.
 * Temporal dev has no credentials: only its project-bound ports file is written.
 * Observability takes the OTLP port as `port` and the Grafana port as `uiPort`.
 */
export function setupService(root, service, { port: requested, uiPort } = {}) {
  if (!SERVICES.includes(service))
    throw new Error(`unknown optional service ${service}`);
  const compose = readCompose(root);
  if (service === 'phoenix') return setupPhoenix(root, compose, requested);
  if (service === 'temporal')
    return setupTemporal(root, compose, requested, uiPort);
  if (service === 'observability')
    return setupObservability(root, compose, requested, uiPort);
  if (service === 'objects') return setupObjects(root, compose, requested);
  const redisPort = port(requested, 'redis port');
  if ([compose.web, compose.api, compose.pg].includes(redisPort))
    throw new Error('redis port must differ from the base ports');
  if (
    otherOptionalPorts(
      root,
      compose.values.COMPOSE_PROJECT_NAME,
      ROLE_FILES.redisPorts,
    ).includes(redisPort)
  )
    throw new Error('redis port must differ from other optional ports');
  const roles = ['redisPorts', 'redisProbe', 'redisRuntime'];
  const runtimeDir = join(root, RUNTIME_DIR);
  const redisDir = join(runtimeDir, REDIS_DIR);
  for (const target of [
    ...roles.map((role) => join(root, ROLE_FILES[role])),
    redisDir,
  ]) {
    if (exists(target))
      throw new Error(
        `${target} already exists; setup never overwrites or adopts redis state`,
      );
  }
  if (!exists(runtimeDir)) mkdirSync(runtimeDir, { mode: 0o700 });
  privateDir(runtimeDir, RUNTIME_DIR);
  const probe = secret();
  const runtime = secret();
  mkdirSync(redisDir, { mode: 0o700 });
  chmodSync(redisDir, 0o700);
  writeExclusive(join(redisDir, REDIS_ACL), redisAcl(runtime, probe), 0o444);
  writeExclusive(
    join(root, ROLE_FILES.redisProbe),
    serialize({ REDISCLI_AUTH: probe }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisRuntime),
    serialize({
      CACHE_REDIS_URL: `redis://cache:${runtime}@127.0.0.1:${redisPort}`,
    }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisPorts),
    serialize({
      COMPOSE_PROJECT_NAME: compose.values.COMPOSE_PROJECT_NAME,
      REDIS_PORT: redisPort,
    }),
    0o600,
  );
  return compose.values.COMPOSE_PROJECT_NAME;
}

/** Optional native Phoenix: project-bound port file plus Compose-only auth secrets. */
function setupPhoenix(root, compose, requested) {
  const phoenixPort = port(requested, 'phoenix port');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if ([compose.web, compose.api, compose.pg].includes(phoenixPort))
    throw new Error('phoenix port must differ from the base ports');
  if (
    otherOptionalPorts(root, project, ROLE_FILES.phoenixPorts).includes(
      phoenixPort,
    )
  )
    throw new Error('phoenix port must differ from other optional ports');
  const workerHealth = configuredWorkerHealthPort(root);
  if (workerHealth !== undefined && workerHealth === phoenixPort)
    throw new Error('phoenix port must differ from the worker health port');
  const portsFile = join(root, ROLE_FILES.phoenixPorts);
  const secretsFile = join(root, PHOENIX_SECRETS_FILE);
  if (exists(portsFile) || exists(secretsFile))
    throw new Error(
      'phoenix state already exists; setup never overwrites or adopts it',
    );
  writeExclusive(
    secretsFile,
    serialize({
      PHOENIX_SECRET: phoenixSigningSecret(),
      PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD: secret(),
    }),
    0o600,
  );
  writeExclusive(
    portsFile,
    serialize({
      COMPOSE_PROJECT_NAME: project,
      PHOENIX_PORT: phoenixPort,
    }),
    0o600,
  );
  return project;
}

function configuredWorkerHealthPort(root) {
  if (!exists(join(root, PLAY_FILE))) return undefined;
  const play = readPrivateNamed(root, PLAY_FILE, [PLAY_KEYS]);
  return port(play.WORKER_HEALTH_PORT, 'WORKER_HEALTH_PORT');
}

/** Local S3 (SeaweedFS): one port, one generated identity in a private directory. */
function setupObjects(root, compose, requested) {
  const objectsPort = port(requested, 'object storage port');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (
    [compose.web, compose.api, compose.pg].includes(objectsPort) ||
    otherOptionalPorts(root, project, ROLE_FILES.objectsPorts).includes(
      objectsPort,
    )
  )
    throw new Error('object storage port must differ from other ports');
  const runtimeDir = join(root, RUNTIME_DIR);
  const dir = join(runtimeDir, 'objects');
  const portsFile = join(root, ROLE_FILES.objectsPorts);
  const secretsFile = join(root, OBJECTS_FILE);
  for (const target of [portsFile, secretsFile, dir]) {
    if (exists(target))
      throw new Error(
        `${target} already exists; setup never overwrites or adopts objects state`,
      );
  }
  if (!exists(runtimeDir)) mkdirSync(runtimeDir, { mode: 0o700 });
  privateDir(runtimeDir, RUNTIME_DIR);
  const accessKey = secret();
  const secretKey = secret();
  mkdirSync(dir, { mode: 0o700 });
  chmodSync(dir, 0o700);
  writeExclusive(
    join(dir, 's3.json'),
    `${JSON.stringify({
      identities: [
        {
          name: 'development',
          credentials: [{ accessKey, secretKey }],
          actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
        },
      ],
    })}\n`,
    0o444,
  );
  writeExclusive(
    secretsFile,
    serialize({
      OBJECT_STORAGE_ACCESS_KEY_ID: accessKey,
      OBJECT_STORAGE_SECRET_ACCESS_KEY: secretKey,
    }),
    0o600,
  );
  writeExclusive(
    portsFile,
    serialize({
      COMPOSE_PROJECT_NAME: project,
      OBJECT_STORAGE_PORT: objectsPort,
    }),
    0o600,
  );
  return project;
}

/** Whether this checkout was prepared for scripted story play. */
export function playConfigured(root) {
  return exists(join(root, PLAY_FILE));
}

/** Read the configured story-play transport mode; missing or invalid input refuses. */
export function readPlayMode(root) {
  const values = readPrivateNamed(root, PLAY_FILE, [PLAY_KEYS]);
  const mode = values.MODELS_TRANSPORT;
  if (!PLAY_MODES.has(mode))
    throw new Error('.env.play: MODELS_TRANSPORT must be live or scripted');
  return mode;
}

/** Synthetic funding is scripted-only; call before any database connection. */
export function assertScriptedPlayFunding(root) {
  if (!playConfigured(root)) throw new Error('story play is not configured');
  if (readPlayMode(root) !== 'scripted')
    throw new Error('synthetic funding is not available in live mode');
}

/** Private OpenRouter credential for live local worker qualification (read-only lookups). */
export function readPlayProviderKey(root) {
  if (!playConfigured(root)) throw new Error('story play is not configured');
  if (readPlayMode(root) !== 'live')
    throw new Error('live provider credential requires MODELS_TRANSPORT=live');
  return readPrivateNamed(root, PLAY_PROVIDER_FILE, [PLAY_PROVIDER_KEYS])
    .MODELS_API_KEY;
}

/** Live provisioning requires the owned development checkout in live transport. */
export function assertLivePlayProvisioning(root) {
  if (!playConfigured(root)) throw new Error('story play is not configured');
  if (readPlayMode(root) !== 'live')
    throw new Error('live provisioning requires MODELS_TRANSPORT=live');
  if (exists(join(root, FUNDING_FILE)))
    throw new Error('live mode does not permit synthetic funding metadata');
  const project = projectName(root);
  validateIdentity(root, project);
  readRole(root, 'migrate');
  return {
    target: {
      project,
      database: DATABASE,
      role: 'game_migrate',
    },
  };
}

export async function validateLivePlayRoute(root) {
  const route = readLiveRoute(root);
  const storyPlay = join(
    root,
    'packages/domain/story-play/dist/src/execution/index.js',
  );
  const { writerRouteConfigurationSchema, writerAdmissionPolicy } =
    await import(pathToFileURL(storyPlay).href);
  const parsed = writerRouteConfigurationSchema.parse(route);
  if (parsed.transport !== 'live') {
    throw new Error(`${PLAY_ROUTE_FILE} must declare live transport`);
  }
  const policy = writerAdmissionPolicy(parsed);
  return {
    route: parsed,
    priceDigest: policy.initialization.priceDigest,
  };
}

export function readLiveBootstrapReceipt(root) {
  const path = join(root, PLAY_LIVE_BOOTSTRAP_FILE);
  if (!exists(path)) return undefined;
  const text = readPrivateFile(path, PLAY_LIVE_BOOTSTRAP_FILE);
  return JSON.parse(text);
}

export function writeLiveBootstrapReceipt(root, receipt) {
  const path = join(root, PLAY_LIVE_BOOTSTRAP_FILE);
  const text = `${JSON.stringify(receipt, null, 2)}\n`;
  if (!exists(path)) writeExclusive(path, text, 0o600);
  else writeFileSync(path, text);
}

export function writePlayLiveAuthorization(root, authorization) {
  const path = join(root, PLAY_AUTHORIZATION_FILE);
  const text = `${JSON.stringify(authorization, null, 2)}\n`;
  if (!exists(path)) writeExclusive(path, text, 0o600);
  else writeFileSync(path, text);
}

export function readPlayLiveAuthorization(root) {
  const authorization = readPlayAuthorization(root, 'live');
  if (authorization === undefined) {
    throw new Error(
      `${PLAY_AUTHORIZATION_FILE} is missing; run provision-live first`,
    );
  }
  return authorization;
}

export function readLiveActivationReceipt(root) {
  const path = join(root, PLAY_LIVE_ACTIVATION_FILE);
  if (!exists(path)) return undefined;
  const text = readPrivateFile(path, PLAY_LIVE_ACTIVATION_FILE);
  return JSON.parse(text);
}

export function writeLiveActivationReceipt(root, receipt) {
  const path = join(root, PLAY_LIVE_ACTIVATION_FILE);
  const text = `${JSON.stringify(receipt, null, 2)}\n`;
  if (!exists(path)) writeExclusive(path, text, 0o600);
  else writeFileSync(path, text);
}

function readLiveRoute(root) {
  const label = PLAY_ROUTE_FILE;
  let text;
  try {
    text = readPrivateFile(join(root, label), label);
  } catch {
    throw new Error(`${label} must be a readable private JSON file`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label} must be valid JSON`);
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.endpoint !== LIVE_MODELS_ENDPOINT
  )
    throw new Error(
      `${label} endpoint must be the OpenRouter chat completions URL`,
    );
  return parsed;
}

function readPlayRoute(root, mode) {
  if (mode === 'scripted')
    return JSON.parse(
      readFileSync(new URL('./scripted-route.json', import.meta.url), 'utf8'),
    );
  return readLiveRoute(root);
}

function readPlayAuthorization(root, mode) {
  const path = join(root, PLAY_AUTHORIZATION_FILE);
  const present = exists(path);
  if (mode === 'scripted') {
    if (present) {
      throw new Error(
        `${PLAY_AUTHORIZATION_FILE} is not permitted in scripted mode`,
      );
    }
    return undefined;
  }
  if (!present) {
    return undefined;
  }
  const label = PLAY_AUTHORIZATION_FILE;
  let text;
  try {
    text = readPrivateFile(path, label);
  } catch {
    throw new Error(`${label} must be a readable private JSON file`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} must be valid JSON`);
  }
}

/** Creates the story-play secrets once; the redis, temporal and objects services must be configured. */
export function setupPlay(root, healthPort, transport) {
  if (!PLAY_MODES.has(transport))
    throw new Error('transport must be live or scripted');
  const compose = readCompose(root);
  const health = port(healthPort, 'worker health port');
  for (const role of ['redisRuntime', 'temporalPorts', 'objectsPorts'])
    readRole(root, role);
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (
    [compose.web, compose.api, compose.pg].includes(health) ||
    otherOptionalPorts(root, project, PLAY_FILE).includes(health)
  )
    throw new Error('worker health port must differ from other ports');
  writeExclusive(
    join(root, PLAY_FILE),
    serialize({
      WORKER_HEALTH_PORT: health,
      PAYLOAD_CODEC_KEY: secret(),
      STORY_QUOTE_KEY: secret(),
      MODELS_TRANSPORT: transport,
    }),
    0o600,
  );
  return project;
}

/** Synthetic funding stays off until this records an explicitly funded account. */
export function readFunding(root) {
  if (!exists(join(root, FUNDING_FILE))) return undefined;
  const values = readPrivateNamed(root, FUNDING_FILE, [FUNDING_KEYS]);
  return {
    laneId: values.FUNDING_LANE_ID,
    accountIds: values.FUNDED_ACCOUNT_IDS.split(','),
  };
}

export function writeFunding(root, { laneId, accountIds }) {
  const text = serialize({
    FUNDING_LANE_ID: laneId,
    FUNDED_ACCOUNT_IDS: accountIds.join(','),
  });
  const path = join(root, FUNDING_FILE);
  if (!exists(path)) return writeExclusive(path, text, 0o600);
  writeFileSync(path, text);
}

/** The story settings the API and Worker must agree on; every value is derived from role files. */
function playShared(root) {
  const compose = readCompose(root);
  const play = readPrivateNamed(root, PLAY_FILE, [PLAY_KEYS]);
  const mode = readPlayMode(root);
  if (mode === 'live' && exists(join(root, FUNDING_FILE)))
    throw new Error('live mode does not permit synthetic funding metadata');
  const temporal = readRole(root, 'temporalPorts');
  const objects = readRole(root, 'objectsPorts');
  const keys = readPrivateNamed(root, OBJECTS_FILE, [OBJECTS_KEYS]);
  const funding = mode === 'scripted' ? readFunding(root) : undefined;
  const route = readPlayRoute(root, mode);
  const authorization = readPlayAuthorization(root, mode);
  return {
    play,
    mode,
    env: {
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      REDIS_URL: readRole(root, 'redisRuntime').CACHE_REDIS_URL,
      TEMPORAL_ADDRESS: `127.0.0.1:${temporal.TEMPORAL_PORT}`,
      TEMPORAL_NAMESPACE: compose.values.COMPOSE_PROJECT_NAME,
      TEMPORAL_TASK_QUEUE: PLAY_QUEUE,
      PAYLOAD_CODEC_KEYS: JSON.stringify({
        current: { id: 'dev', key: play.PAYLOAD_CODEC_KEY },
        previous: [],
      }),
      WRITER_ROUTE: JSON.stringify(route),
      OBJECT_STORAGE_BUCKET: OBJECTS_BUCKET,
      OBJECT_STORAGE_REGION: 'us-east-1',
      OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${objects.OBJECT_STORAGE_PORT}`,
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
      AWS_ACCESS_KEY_ID: keys.OBJECT_STORAGE_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: keys.OBJECT_STORAGE_SECRET_ACCESS_KEY,
      MODELS_TRANSPORT: mode,
      ...(funding && {
        STORY_SYNTHETIC_FUNDING: 'enabled',
        STORY_SYNTHETIC_FUNDING_ACCOUNTS: funding.accountIds.join(','),
      }),
      ...(authorization !== undefined && {
        STORY_LIVE_AUTHORIZATION: JSON.stringify(authorization),
      }),
    },
  };
}

function playApi(root) {
  const { play, env } = playShared(root);
  return {
    ...env,
    OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc',
    STORY_QUOTE_TTL: '600',
    STORY_QUOTE_KEYS: JSON.stringify({
      current: { kid: 'dev', key: play.STORY_QUOTE_KEY },
      previous: [],
    }),
    STARTER_CONTENT_DIR: join(realpathSync(root), 'content/starter'),
  };
}

function playWorker(root) {
  const { play, mode, env } = playShared(root);
  const worker = {
    ...env,
    NODE_ENV: 'development',
    DATABASE_URL: readRole(root, 'api').DATABASE_URL,
    DB_POOL_MAX: '4',
    OTEL_SDK_DISABLED: 'true',
    WORKER_ROLE: 'story-play',
    WORKER_DEPLOYMENT_NAME: PLAY_QUEUE,
    WORKER_BUILD_ID: BUILD_ID,
    HEALTH_HOST: '127.0.0.1',
    HEALTH_PORT: play.WORKER_HEALTH_PORT,
  };
  if (mode === 'scripted')
    return {
      ...worker,
      MODELS_SCRIPT_MODULE: join(
        realpathSync(root),
        'infra/development/scripted-model.mjs',
      ),
    };
  return { ...worker, MODELS_API_KEY: readPlayProviderKey(root) };
}

/** Temporal dev server metadata: two distinct ports, no secret material, exclusive create. */
function setupTemporal(root, compose, requested, requestedUi) {
  const temporalPort = port(requested, 'temporal port');
  const uiPort = port(requestedUi, 'temporal ui port');
  if (temporalPort === uiPort)
    throw new Error('temporal port and ui port must differ');
  for (const candidate of [temporalPort, uiPort]) {
    if ([compose.web, compose.api, compose.pg].includes(candidate))
      throw new Error('temporal ports must differ from the base ports');
  }
  const taken = otherOptionalPorts(
    root,
    compose.values.COMPOSE_PROJECT_NAME,
    ROLE_FILES.temporalPorts,
  );
  if (taken.includes(temporalPort) || taken.includes(uiPort))
    throw new Error('temporal ports must differ from other optional ports');
  const target = join(root, ROLE_FILES.temporalPorts);
  if (exists(target))
    throw new Error(
      `${target} already exists; setup never overwrites or adopts temporal state`,
    );
  writeExclusive(
    target,
    serialize({
      COMPOSE_PROJECT_NAME: compose.values.COMPOSE_PROJECT_NAME,
      TEMPORAL_PORT: temporalPort,
      TEMPORAL_UI_PORT: uiPort,
    }),
    0o600,
  );
  return compose.values.COMPOSE_PROJECT_NAME;
}

/**
 * Observability: scoped TLS identity, initial Grafana admin credential and, last, the ports file, so a
 * failed setup never looks configured. Partial state stays private and refuses any later setup.
 */
function setupObservability(root, compose, requestedOtlp, requestedGrafana) {
  const otlpPort = port(requestedOtlp, 'otlp port');
  const grafanaPort = port(requestedGrafana, 'grafana port');
  if (otlpPort === grafanaPort)
    throw new Error('otlp port and grafana port must differ');
  const selected = [otlpPort, grafanaPort];
  if (selected.some((p) => [compose.web, compose.api, compose.pg].includes(p)))
    throw new Error('observability ports must differ from the base ports');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  const taken = otherOptionalPorts(
    root,
    project,
    ROLE_FILES.observabilityPorts,
  );
  if (selected.some((p) => taken.includes(p)))
    throw new Error(
      'observability ports must differ from other optional ports',
    );
  const portsFile = join(root, ROLE_FILES.observabilityPorts);
  const adminFile = join(root, GRAFANA_ADMIN_FILE);
  if (
    exists(portsFile) ||
    exists(adminFile) ||
    !observabilityIdentityAbsent(root)
  )
    throw new Error(
      'observability state already exists; setup never overwrites or adopts it',
    );
  setupObservabilityIdentity(root, project);
  writeExclusive(
    adminFile,
    serialize({
      GF_SECURITY_ADMIN_USER: 'admin',
      GF_SECURITY_ADMIN_PASSWORD: secret(),
    }),
    0o600,
  );
  writeExclusive(
    portsFile,
    serialize({
      COMPOSE_PROJECT_NAME: project,
      OTLP_PORT: otlpPort,
      GRAFANA_PORT: grafanaPort,
    }),
    0o600,
  );
  return project;
}

function privateDir(path, label) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`${label} must be a real directory`);
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    throw new Error(`${label} must be owned by this user`);
  return stat;
}

/** Validate the private redis directory and ACL file against the two role passwords; no values in errors. */
function validateRedisAcl(root, runtimePassword, probePassword) {
  const dir = join(root, RUNTIME_DIR, REDIS_DIR);
  privateDir(join(root, RUNTIME_DIR), RUNTIME_DIR);
  if ((privateDir(dir, 'redis runtime directory').mode & 0o777) !== 0o700)
    throw new Error('redis runtime directory must have mode 0700');
  let fd;
  try {
    fd = openSync(
      join(dir, REDIS_ACL),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    throw new Error('redis users.acl must be a readable regular file');
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile())
      throw new Error('redis users.acl must be a regular file');
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid())
      throw new Error('redis users.acl must be owned by this user');
    if ((stat.mode & 0o777) !== 0o444)
      throw new Error('redis users.acl must have mode 0444');
    const expected = redisAcl(runtimePassword, probePassword);
    if (stat.size !== Buffer.byteLength(expected))
      throw new Error('redis users.acl does not match the role files');
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (buffer.toString('utf8') !== expected)
      throw new Error('redis users.acl does not match the role files');
  } finally {
    closeSync(fd);
  }
}

/** Full explicit setup: all destinations absent first, then role files, then the native host identity. */
export function setupHost(root, options, identityOptions) {
  if (!identityAbsent(root))
    throw new Error(
      'host identity already exists; setup never adopts, rotates or overwrites it',
    );
  const project = setup(root, options);
  setupIdentity(root, project, identityOptions);
  return project;
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** Literal `KEY=value` lines only; no duplicates, quotes, interpolation, comments, escapes or whitespace. */
function parseLiteral(text, label) {
  if (text.includes('\0') || text.includes('\r'))
    throw new Error(`${label} contains forbidden characters`);
  if (!text.endsWith('\n') || text.endsWith('\n\n'))
    throw new Error(`${label} must be literal KEY=value lines`);
  const values = {};
  for (const line of text.slice(0, -1).split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=([^\s"'`$#\\]*)$/.exec(line);
    if (!match) throw new Error(`${label} must be literal KEY=value lines`);
    if (Object.hasOwn(values, match[1]))
      throw new Error(`${label} must not repeat a key`);
    values[match[1]] = match[2];
  }
  return values;
}

/** Descriptor-safe read of one role file from the canonical root, grammar and key set checked. */
function readPrivateRole(root, role, keys) {
  return readPrivateNamed(root, ROLE_FILES[role], keys);
}

function readPrivateNamed(root, name, keys) {
  let rootStat;
  try {
    rootStat = lstatSync(root);
  } catch {
    throw new Error('checkout root is unreadable');
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw new Error('checkout root must be a real directory');
  if (typeof process.getuid === 'function' && rootStat.uid !== process.getuid())
    throw new Error('checkout root must be owned by this user');
  const values = parseLiteral(readPrivateFile(join(root, name), name), name);
  const actual = Object.keys(values).sort();
  if (
    !keys.some(
      (set) => JSON.stringify(actual) === JSON.stringify([...set].sort()),
    )
  )
    throw new Error(`${name} must contain exactly the expected keys`);
  for (const [key, value] of Object.entries(values)) {
    if (value === '' && !EMPTY_ALLOWED.has(key))
      throw new Error(`${name}: ${key} must not be empty`);
  }
  return values;
}

/** Validate compose; the legacy DB-only shape (no API_PORT) is reported with `legacy: true`. */
function readCompose(root) {
  const legacyKeys = COMPOSE_KEYS.filter((key) => key !== 'API_PORT');
  const values = readPrivateRole(root, 'compose', [COMPOSE_KEYS, legacyKeys]);
  const legacy = !('API_PORT' in values);
  if (values.COMPOSE_PROJECT_NAME !== projectName(root))
    throw new Error(
      'configuration belongs to another checkout; run setup in this one',
    );
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(values.DOCKER_CONTEXT))
    throw new Error('.env.compose: DOCKER_CONTEXT is not an ordinary name');
  let web;
  let api;
  let pg;
  if (legacy) {
    web = legacyPort(values.WEB_PORT, 'WEB_PORT');
    pg = legacyPort(values.POSTGRES_PORT, 'POSTGRES_PORT');
    api = LEGACY_API_PORT;
  } else {
    web = port(values.WEB_PORT, 'WEB_PORT');
    api = port(values.API_PORT, 'API_PORT');
    pg = port(values.POSTGRES_PORT, 'POSTGRES_PORT');
  }
  if (new Set([web, api, pg]).size !== 3)
    throw new Error('.env.compose: web, api and postgres ports must differ');
  return { values, legacy, web, api, pg };
}

/** Redis role shape; cross-role password checks use only the sibling role files. */
function validateRedisRole(root, role, values, compose) {
  const name = ROLE_FILES[role];
  if (role === 'redisPorts') {
    if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
      throw new Error(
        `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
      );
    const redisPort = port(values.REDIS_PORT, 'REDIS_PORT');
    if ([compose.web, compose.api, compose.pg].includes(redisPort))
      throw new Error(`${name}: REDIS_PORT collides with a base port`);
    return;
  }
  if (role === 'redisProbe') {
    if (!SECRET.test(values.REDISCLI_AUTH))
      throw new Error(`${name}: REDISCLI_AUTH is malformed`);
    return;
  }
  const match =
    /^redis:\/\/cache:([A-Za-z0-9_-]{43})@127\.0\.0\.1:([0-9]+)$/.exec(
      values.CACHE_REDIS_URL,
    );
  const ports = readPrivateRole(root, 'redisPorts', [FILE_KEYS.redisPorts]);
  if (!match || match[2] !== ports.REDIS_PORT)
    throw new Error(`${name}: CACHE_REDIS_URL does not match this checkout`);
  const probe = readPrivateRole(root, 'redisProbe', [FILE_KEYS.redisProbe]);
  if (match[1] === probe.REDISCLI_AUTH)
    throw new Error(`${name}: credentials must be independent`);
}

/** Temporal ports role shape; no credentials exist for the dev server. */
function validateTemporalRole(values, compose) {
  const name = ROLE_FILES.temporalPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const ports = [
    port(values.TEMPORAL_PORT, 'TEMPORAL_PORT'),
    port(values.TEMPORAL_UI_PORT, 'TEMPORAL_UI_PORT'),
  ];
  if (ports[0] === ports[1])
    throw new Error(`${name}: TEMPORAL_PORT and TEMPORAL_UI_PORT must differ`);
  if (ports.some((p) => [compose.web, compose.api, compose.pg].includes(p)))
    throw new Error(`${name}: a Temporal port collides with a base port`);
}

/** Phoenix ports role shape: one canonical loopback port bound to this checkout. */
function validatePhoenixRole(values, compose) {
  const name = ROLE_FILES.phoenixPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const phoenixPort = port(values.PHOENIX_PORT, 'PHOENIX_PORT');
  if ([compose.web, compose.api, compose.pg].includes(phoenixPort))
    throw new Error(`${name}: PHOENIX_PORT collides with a base port`);
}

/** Observability ports role shape: base configuration only, so recovery ignores other optional files. */
function validateObservabilityRole(values, compose) {
  const name = ROLE_FILES.observabilityPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const ports = [
    port(values.OTLP_PORT, 'OTLP_PORT'),
    port(values.GRAFANA_PORT, 'GRAFANA_PORT'),
  ];
  if (ports[0] === ports[1])
    throw new Error(`${name}: OTLP_PORT and GRAFANA_PORT must differ`);
  if (ports.some((p) => [compose.web, compose.api, compose.pg].includes(p)))
    throw new Error(`${name}: an observability port collides with a base port`);
}

/**
 * The opt-in lines of the API and Web roles. `DEV_INSPECTORS` is a comma-separated list of user IDs,
 * checked as packages/domain/story-play/src/inspection/config.ts reads it.
 */
function validateOptIn(root, role, values) {
  const name = ROLE_FILES[role];
  const key = OPT_IN_KEYS[role];
  if (!Object.hasOwn(values, key)) return;
  if (role === 'web') {
    if (values[key] !== '1')
      throw new Error(`${name}: ${key} must be 1 or the line removed`);
    return;
  }
  if (!values[key].split(',').every((id) => id !== '' && id.length <= 256))
    throw new Error(`${name}: ${key} must be comma-separated user IDs`);
  if (!playConfigured(root))
    throw new Error(`${name}: ${key} needs story play to be configured`);
}

/** Read and validate one role file. Error messages carry no values. */
export function readRole(root, role) {
  if (!(role in ROLE_FILES)) throw new Error(`unknown role ${role}`);
  const name = ROLE_FILES[role];
  const compose = readCompose(root);
  if (compose.legacy && (role === 'api' || role === 'web'))
    throw new Error(
      `${name}: the DB-only configuration has no API port; upgrade it manually, then run host-identity`,
    );
  const keySets = [FILE_KEYS[role]];
  if (Object.hasOwn(OPT_IN_KEYS, role))
    keySets.push([...FILE_KEYS[role], OPT_IN_KEYS[role]]);
  const values =
    role === 'compose' ? compose.values : readPrivateRole(root, role, keySets);
  const { web, api, pg } = compose;
  const expect =
    {
      api: {
        API_HOST: '127.0.0.1',
        API_PORT: String(api),
        APP_ORIGIN: `http://127.0.0.1:${web}`,
        BETTER_AUTH_COOKIE_PREFIX: compose.values.COMPOSE_PROJECT_NAME,
        DB_POOL_MAX: '2',
      },
      migrate: {
        DB_MIGRATE_EXPECTED_DATABASE: DATABASE,
        DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
      },
      web: {
        PORT: String(web),
        API_INTERNAL_URL: `https://127.0.0.1:${api}`,
      },
    }[role] ?? {};
  for (const [key, value] of Object.entries(expect)) {
    if (values[key] !== value)
      throw new Error(`${name}: ${key} does not match this checkout`);
  }
  if (role === 'api' && !SECRET.test(values.BETTER_AUTH_SECRET))
    throw new Error(`${name}: BETTER_AUTH_SECRET is malformed`);
  if (role === 'api' || role === 'migrate') {
    const user = role === 'api' ? 'game_runtime' : 'game_migrate';
    const match =
      /^postgresql:\/\/(game_runtime|game_migrate):([A-Za-z0-9_-]+)@127\.0\.0\.1:([0-9]+)\/game$/.exec(
        values.DATABASE_URL,
      );
    if (!match || match[1] !== user || match[3] !== String(pg))
      throw new Error(`${name}: DATABASE_URL does not match this checkout`);
    const bootstrap = readPrivateRole(root, 'postgres', [FILE_KEYS.postgres]);
    const expected =
      role === 'api'
        ? bootstrap.GAME_RUNTIME_PASSWORD
        : bootstrap.GAME_MIGRATE_PASSWORD;
    if (match[2] !== expected)
      throw new Error(`${name}: credential does not match .env.postgres`);
  }
  if (role.startsWith('redis')) validateRedisRole(root, role, values, compose);
  if (role === 'temporalPorts') validateTemporalRole(values, compose);
  if (
    role === 'objectsPorts' &&
    values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME
  )
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  if (role === 'observabilityPorts') validateObservabilityRole(values, compose);
  if (Object.hasOwn(OPT_IN_KEYS, role)) validateOptIn(root, role, values);
  if (role === 'phoenixPorts') validatePhoenixRole(values, compose);
  if (role === 'postgres') {
    if (
      new Set(Object.values(values)).size !== 3 ||
      !Object.values(values).every((value) => SECRET.test(value))
    ) {
      throw new Error(
        '.env.postgres needs three distinct generated base64url passwords',
      );
    }
  }
  return values;
}

/** Everything `up`, `restart` and app binding require: credentials, identity and collision admission. */
function admitObservability(root) {
  const ports = readRole(root, 'observabilityPorts');
  const project = ports.COMPOSE_PROJECT_NAME;
  const identity = validateObservabilityIdentity(realpathSync(root), project);
  const admin = readPrivateNamed(root, GRAFANA_ADMIN_FILE, [
    GRAFANA_ADMIN_KEYS,
  ]);
  if (
    admin.GF_SECURITY_ADMIN_USER !== 'admin' ||
    !LOCAL_GRAFANA_PASSWORD.test(admin.GF_SECURITY_ADMIN_PASSWORD)
  )
    throw new Error(`${GRAFANA_ADMIN_FILE} is malformed`);
  if (
    admin.GF_SECURITY_ADMIN_PASSWORD === readMetricsPassword(realpathSync(root))
  )
    throw new Error(`${GRAFANA_ADMIN_FILE}: credentials must be independent`);
  const taken = otherOptionalPorts(
    root,
    project,
    ROLE_FILES.observabilityPorts,
  );
  if (
    taken.includes(Number(ports.OTLP_PORT)) ||
    taken.includes(Number(ports.GRAFANA_PORT))
  )
    throw new Error('observability port collides with another optional port');
  return { ports, identity };
}

/** Admission for Phoenix lifecycle: private secrets and no port collisions with other optional files. */
function admitPhoenix(root) {
  const ports = readRole(root, 'phoenixPorts');
  const project = ports.COMPOSE_PROJECT_NAME;
  const secrets = readPrivateNamed(root, PHOENIX_SECRETS_FILE, [
    PHOENIX_SECRETS_KEYS,
  ]);
  if (!PHOENIX_SIGNING_SECRET.test(secrets.PHOENIX_SECRET))
    throw new Error(`${PHOENIX_SECRETS_FILE}: PHOENIX_SECRET is malformed`);
  if (!SECRET.test(secrets.PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD))
    throw new Error(
      `${PHOENIX_SECRETS_FILE}: PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD is malformed`,
    );
  if (secrets.PHOENIX_SECRET === secrets.PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD)
    throw new Error(`${PHOENIX_SECRETS_FILE}: credentials must be independent`);
  const workerHealth = configuredWorkerHealthPort(root);
  if (workerHealth !== undefined && workerHealth === Number(ports.PHOENIX_PORT))
    throw new Error('phoenix port collides with the worker health port');
  const taken = otherOptionalPorts(root, project, ROLE_FILES.phoenixPorts);
  if (taken.includes(Number(ports.PHOENIX_PORT)))
    throw new Error('phoenix port collides with another optional port');
  return ports;
}

function readPhoenixIngestKey(root) {
  const name = PHOENIX_INGEST_FILE;
  const values = readPrivateNamed(root, name, [PHOENIX_INGEST_KEYS]);
  if ((lstatSync(join(root, name)).mode & 0o777) !== 0o600)
    throw new Error(`${name} must have mode 0600`);
  if (!/^[!-~]{1,512}$/.test(values.PHOENIX_API_KEY))
    throw new Error(`${name}: PHOENIX_API_KEY is malformed`);
  return values.PHOENIX_API_KEY;
}

/**
 * The three observability projections. `observabilityPorts` is structural (owned directory and lock
 * only), `observabilityActivation` adds full activation admission and `observabilityClient` is the exact
 * application exporter environment (paths only, never contents).
 */
const OBSERVABILITY_PROJECTIONS = {
  observabilityPorts(root) {
    const ports = readRole(root, 'observabilityPorts');
    const { uid, gid } = validateObservabilityStructure(realpathSync(root));
    return { ...ports, OBS_UID: uid, OBS_GID: gid };
  },
  observabilityActivation(root) {
    const { ports, identity } = admitObservability(root);
    return { ...ports, OBS_UID: identity.uid, OBS_GID: identity.gid };
  },
  observabilityClient(root) {
    const { ports, identity } = admitObservability(root);
    return {
      OTEL_SDK_DISABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: `https://127.0.0.1:${ports.OTLP_PORT}`,
      DEPLOYMENT_ENVIRONMENT: 'development',
      OTEL_EXPORTER_OTLP_CERTIFICATE: identity.paths.caCert,
      OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE: identity.paths.clientCert,
      OTEL_EXPORTER_OTLP_CLIENT_KEY: identity.paths.clientKey,
    };
  },
  // PHOENIX_PORT comes from the launcher, which just proved ownership of the pair on that
  // port. It is not read from the file again.
  agentTracingClient(root) {
    const phoenixPort = port(process.env.PHOENIX_PORT, 'PHOENIX_PORT');
    return {
      AGENT_TRACING_ENDPOINT: `http://127.0.0.1:${phoenixPort}/v1/traces`,
      AGENT_TRACING_API_KEY: readPhoenixIngestKey(root),
    };
  },
};

/** Which Admin profile file this checkout has: 'active', 'disabled' or neither (undefined). */
export function findAdminProfile(root) {
  const found = Object.keys(ADMIN_FILES).filter((state) =>
    exists(join(root, ADMIN_FILES[state])),
  );
  if (found.length > 1)
    throw new Error(
      `${ADMIN_FILES.active} and ${ADMIN_FILES.disabled} both exist; keep only the right one`,
    );
  return found[0];
}

export function adminDatabaseUrl(root, password) {
  return uri(ADMIN_DATABASE_ROLE, password, readCompose(root).pg);
}

/** The user ID is written as it is, never escaped, so unusual characters are refused. */
export function assertAdminUserId(userId) {
  if (
    !/^[^\s"'`$#\\\p{Cc}]+$/u.test(userId) ||
    Buffer.byteLength(userId, 'utf8') > 256
  )
    throw new Error('this user ID cannot be written to the Admin profile');
}

function isUtcInstant(value) {
  const date = UTC_INSTANT.exec(value)?.[1];
  const midnight = new Date(`${date}T00:00:00Z`);
  // Rejects days that do not exist, such as 30 February.
  return (
    !Number.isNaN(midnight.getTime()) && midnight.toISOString().startsWith(date)
  );
}

/** Read and fully check one Admin profile file. Error messages carry no values. */
export function readAdminProfile(root, state) {
  const name = ADMIN_FILES[state];
  const compose = readCompose(root);
  const values = readPrivateNamed(root, name, [ADMIN_KEYS]);
  if ((lstatSync(join(root, name)).mode & 0o777) !== 0o600)
    throw new Error(`${name} must have mode 0600`);
  if (values.ADMIN_PROJECT !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(`${name} belongs to another checkout`);
  assertAdminUserId(values.ADMIN_USER_ID);
  if (!LOWERCASE_UUID.test(values.ADMIN_DESIGNATION_ID))
    throw new Error(`${name}: ADMIN_DESIGNATION_ID is malformed`);
  if (!isUtcInstant(values.ADMIN_EXPIRES_AT))
    throw new Error(`${name}: ADMIN_EXPIRES_AT is malformed`);
  const password = values.ADMIN_DATABASE_URL.split(/[:@]/)[2] ?? '';
  if (
    !SECRET.test(password) ||
    values.ADMIN_DATABASE_URL !== adminDatabaseUrl(root, password)
  )
    throw new Error(`${name}: ADMIN_DATABASE_URL does not match this checkout`);
  return {
    userId: values.ADMIN_USER_ID,
    designationId: values.ADMIN_DESIGNATION_ID,
    expiresAt: values.ADMIN_EXPIRES_AT,
    databaseUrl: values.ADMIN_DATABASE_URL,
  };
}

/** Writes the whole profile to a new private file next to the real ones. */
function writeTemporaryAdminProfile(root, profile) {
  const path = join(root, `${ADMIN_FILES.active}.${secret()}.tmp`);
  writeExclusive(
    path,
    serialize({
      ADMIN_PROJECT: projectName(root),
      ADMIN_USER_ID: profile.userId,
      ADMIN_DESIGNATION_ID: profile.designationId,
      ADMIN_EXPIRES_AT: profile.expiresAt,
      ADMIN_DATABASE_URL: profile.databaseUrl,
    }),
    0o600,
  );
  return path;
}

/** First activation: refuses if an active profile appeared in the meantime. */
export function createAdminProfile(root, profile) {
  const temporary = writeTemporaryAdminProfile(root, profile);
  try {
    linkSync(temporary, join(root, ADMIN_FILES.active));
  } finally {
    unlinkSync(temporary);
  }
}

/** Renewal: the caller has already checked that the existing file is the same user's. */
export function replaceAdminProfile(root, state, profile) {
  renameSync(
    writeTemporaryAdminProfile(root, profile),
    join(root, ADMIN_FILES[state]),
  );
}

/** Enable or disable by renaming, without ever overwriting the destination. */
export function moveAdminProfile(root, from, to) {
  linkSync(join(root, ADMIN_FILES[from]), join(root, ADMIN_FILES[to]));
  unlinkSync(join(root, ADMIN_FILES[from]));
}

function frame(entries) {
  return `${entries.map(([key, value]) => `${key}=${value}\0`).join('')}${SENTINEL}\0`;
}

/**
 * NUL-delimited KEY=value entries followed by the success sentinel. API and Web additionally receive
 * their derived host-identity entries (paths only, never contents) after the identity validates.
 */
export function emit(root, role, { admit = false } = {}) {
  if (Object.hasOwn(OBSERVABILITY_PROJECTIONS, role)) {
    if (admit) throw new Error(`${role} takes no admit action`);
    return frame(Object.entries(OBSERVABILITY_PROJECTIONS[role](root)));
  }
  if (role === 'worker') return frame(Object.entries(playWorker(root)));
  // Only `api-start` asks for this, and only the Admin password leaves the profile this way.
  if (role === 'admin') {
    if (admit) throw new Error(`${role} takes no admit action`);
    if (findAdminProfile(root) !== 'active')
      throw new Error('local Admin access is not active');
    const { databaseUrl } = readAdminProfile(root, 'active');
    return frame([['ADMIN_DATABASE_URL', databaseUrl]]);
  }
  const values = readRole(root, role);
  if (role.startsWith('redis')) {
    const probe = readPrivateRole(root, 'redisProbe', [FILE_KEYS.redisProbe]);
    const url = readPrivateRole(root, 'redisRuntime', [FILE_KEYS.redisRuntime]);
    validateRedisAcl(
      root,
      /^redis:\/\/cache:([^@]*)@/.exec(url.CACHE_REDIS_URL)?.[1] ?? '',
      probe.REDISCLI_AUTH,
    );
    if (admit && role === 'redisPorts') {
      const compose = readCompose(root);
      if (
        otherOptionalPorts(
          root,
          compose.values.COMPOSE_PROJECT_NAME,
          ROLE_FILES.redisPorts,
        ).includes(Number(values.REDIS_PORT))
      )
        throw new Error('redis port collides with another optional port');
    }
  }
  if (admit && role === 'temporalPorts') {
    const taken = otherOptionalPorts(
      root,
      readCompose(root).values.COMPOSE_PROJECT_NAME,
      ROLE_FILES.temporalPorts,
    );
    if (
      taken.includes(Number(values.TEMPORAL_PORT)) ||
      taken.includes(Number(values.TEMPORAL_UI_PORT))
    )
      throw new Error('temporal port collides with another optional port');
  }
  if (admit && role === 'phoenixPorts') admitPhoenix(root);
  let entries = Object.entries(values);
  if (role === 'api' || role === 'web') {
    validateIdentity(root, projectName(root), {
      key: role === 'api',
    });
    entries = [...entries, ...Object.entries(derivedEnv(root, role))];
  }
  if (role === 'api' && playConfigured(root))
    entries = [...entries, ...Object.entries(playApi(root))];
  return frame(entries);
}

/** Explicit upgrade action: all five roles must already agree on the new shape; nothing is rewritten. */
export function initializeHostIdentity(root, identityOptions) {
  for (const role of BASE_ROLES) readRole(root, role);
  const project = projectName(root);
  setupIdentity(root, project, identityOptions);
  return project;
}

/** Bounded authenticated readiness of the API using only the validated Web role and the leaf. */
export async function ready(root, options = {}) {
  const web = readRole(root, 'web');
  const identity = validateIdentity(root, projectName(root));
  await waitForApi({
    ...options,
    certPem: identity.certPem,
    port: Number(new URL(web.API_INTERNAL_URL).port),
  });
}

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'setup' && args.length === 4) {
      const project = setupHost(root, {
        context: args[0],
        webPort: args[1],
        apiPort: args[2],
        postgresPort: args[3],
      });
      console.log(
        `Created checkout configuration and host identity for project ${project}. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.api.`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'redis'
    ) {
      const project = setupService(root, 'redis', { port: args[1] });
      console.log(`Created redis configuration for project ${project}.`);
    } else if (
      command === 'setup-service' &&
      args.length === 3 &&
      args[0] === 'temporal'
    ) {
      const project = setupService(root, 'temporal', {
        port: args[1],
        uiPort: args[2],
      });
      console.log(`Created temporal configuration for project ${project}.`);
    } else if (
      command === 'setup-service' &&
      args.length === 3 &&
      args[0] === 'observability'
    ) {
      const project = setupService(root, 'observability', {
        port: args[1],
        uiPort: args[2],
      });
      process.stdout.write(
        `Created observability configuration for project ${project}.\n`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'objects'
    ) {
      const project = setupService(root, 'objects', { port: args[1] });
      console.log(
        `Created object storage configuration for project ${project}.`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'phoenix'
    ) {
      const project = setupService(root, 'phoenix', { port: args[1] });
      process.stdout.write(
        `Created phoenix configuration for project ${project}.\n`,
      );
    } else if (command === 'setup-play' && args.length === 2) {
      if (playConfigured(root)) {
        if (readPlayMode(root) !== args[1])
          throw new Error(
            '.env.play is already configured with a different transport mode',
          );
        console.log('Story play is already configured.');
      } else
        console.log(
          `Created story play configuration for ${setupPlay(root, args[0], args[1])}.`,
        );
    } else if (command === 'assert-play-mode' && args.length === 1) {
      if (!PLAY_MODES.has(args[0]))
        throw new Error('expected mode must be live or scripted');
      if (!playConfigured(root))
        throw new Error('story play is not configured');
      const actual = readPlayMode(root);
      if (actual !== args[0])
        throw new Error(
          `configured story play mode is ${actual}, not ${args[0]}`,
        );
    } else if (command === 'host-identity' && args.length === 0) {
      const project = initializeHostIdentity(root);
      console.log(`Initialized host identity for project ${project}.`);
    } else if (command === 'ready' && args.length === 0) {
      await ready(root);
      console.log('Host API is ready.');
    } else if (
      command === 'emit' &&
      (args.length === 1 || (args.length === 2 && args[1] === 'admit'))
    ) {
      process.stdout.write(emit(root, args[0], { admit: args.length === 2 }));
    } else {
      throw new Error(
        'usage: config.mjs setup <docker-context> <web-port> <api-port> <postgres-port> | setup-service phoenix <port> | setup-service redis <port> | setup-service temporal <port> <ui-port> | setup-service observability <otlp-port> <grafana-port> | setup-play <worker-health-port> <live|scripted> | assert-play-mode <live|scripted> | host-identity | ready | emit <compose|postgres|api|migrate|web|redisPorts|redisProbe|redisRuntime|temporalPorts|phoenixPorts|worker> [admit] | emit admin | emit <observabilityPorts|observabilityActivation|observabilityClient|agentTracingClient>',
      );
    }
  } catch (error) {
    console.error(`dev config: ${error.message}`);
    process.exit(1);
  }
}
