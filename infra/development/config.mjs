// Checkout-local development configuration. Pure functions plus a tiny CLI; no Docker,
// no network, no port selection. `setup` writes the ignored `.env.*` files once (and the native host
// identity), `emit` prints one validated role's variables for scripts/dev.sh (never to a terminal).
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  lstatSync,
  openSync,
  realpathSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  derivedEnv,
  identityAbsent,
  readPrivateFile,
  setupIdentity,
  validateIdentity,
  waitForApi,
} from './host-identity.mjs';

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
};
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
};
const EMPTY_ALLOWED = new Set(['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']);
const SECRET = /^[A-Za-z0-9_-]{43}$/;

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
    const fd = openSync(
      join(root, ROLE_FILES[name]),
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o600,
    );
    try {
      writeSync(fd, serialize(values));
    } finally {
      closeSync(fd);
    }
  }
  return project;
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
  const name = ROLE_FILES[role];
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

/** Read and validate one role file. Error messages carry no values. */
export function readRole(root, role) {
  if (!(role in ROLE_FILES)) throw new Error(`unknown role ${role}`);
  const name = ROLE_FILES[role];
  const compose = readCompose(root);
  if (compose.legacy && (role === 'api' || role === 'web'))
    throw new Error(
      `${name}: the DB-only configuration has no API port; upgrade it manually, then run host-identity`,
    );
  const values =
    role === 'compose'
      ? compose.values
      : readPrivateRole(root, role, [FILE_KEYS[role]]);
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

/**
 * NUL-delimited KEY=value entries followed by the success sentinel. API and Web additionally receive
 * their derived host-identity entries (paths only, never contents) after the identity validates.
 */
export function emit(root, role) {
  const values = readRole(root, role);
  let entries = Object.entries(values);
  if (role === 'api' || role === 'web') {
    validateIdentity(root, projectName(root), {
      key: role === 'api',
    });
    entries = [...entries, ...Object.entries(derivedEnv(root, role))];
  }
  return `${entries.map(([key, value]) => `${key}=${value}\0`).join('')}${SENTINEL}\0`;
}

/** Explicit upgrade action: all five roles must already agree on the new shape; nothing is rewritten. */
export function initializeHostIdentity(root, identityOptions) {
  for (const role of Object.keys(ROLE_FILES)) readRole(root, role);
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
    } else if (command === 'host-identity' && args.length === 0) {
      const project = initializeHostIdentity(root);
      console.log(`Initialized host identity for project ${project}.`);
    } else if (command === 'ready' && args.length === 0) {
      await ready(root);
      console.log('Host API is ready.');
    } else if (command === 'emit' && args.length === 1) {
      process.stdout.write(emit(root, args[0]));
    } else {
      throw new Error(
        'usage: config.mjs setup <docker-context> <web-port> <api-port> <postgres-port> | host-identity | ready | emit <compose|postgres|api|migrate|web>',
      );
    }
  } catch (error) {
    console.error(`dev config: ${error.message}`);
    process.exit(1);
  }
}
