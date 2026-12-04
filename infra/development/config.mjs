// Checkout-local development configuration. Pure functions plus a tiny CLI; no Docker,
// no network, no port selection. `setup` writes the ignored `.env.*` files once, `emit`
// prints one validated role's variables for scripts/dev.sh (never to a terminal).
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** The API binding is fixed: Web's dev rewrite only accepts this origin (apps/web/src/config/api-internal-url.ts). */
export const API_PORT = 3001;
export const DATABASE = 'game';
export const SENTINEL = 'OFFSCREEN_CONFIG_OK';

const ROLE_FILES = {
  compose: '.env.compose',
  postgres: '.env.postgres',
  api: '.env.api',
  migrate: '.env.migrate',
  web: '.env.web',
};
const FILE_KEYS = {
  compose: [
    'COMPOSE_PROJECT_NAME',
    'DOCKER_CONTEXT',
    'WEB_PORT',
    'POSTGRES_PORT',
  ],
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

/** Project name derived from the canonical checkout path, never from a branch or supplied name. */
export function projectName(root) {
  return `offscreen-${createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 16)}`;
}

function port(value, label) {
  if (
    !/^[0-9]{1,5}$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > 65535
  ) {
    throw new Error(`${label} must be a decimal port from 1 to 65535`);
  }
  return Number(value);
}

function secret() {
  return randomBytes(32).toString('base64url');
}

function uri(role, password, postgresPort) {
  const url = new URL(`postgresql://127.0.0.1:${postgresPort}/${DATABASE}`);
  url.username = role;
  url.password = password;
  return url.href;
}

function serialize(values) {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;
}

/** Create every file exclusively (mode 0600); refuses to touch anything that already exists. */
export function setup(root, { context, webPort, postgresPort }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(context ?? ''))
    throw new Error('docker context must be one ordinary name');
  const web = port(webPort, 'web port');
  const pg = port(postgresPort, 'postgres port');
  if (new Set([web, pg, API_PORT]).size !== 3)
    throw new Error(
      `web, postgres and the fixed API port ${API_PORT} must differ`,
    );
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
      POSTGRES_PORT: pg,
    },
    postgres: {
      POSTGRES_PASSWORD: passwords.postgres,
      GAME_MIGRATE_PASSWORD: passwords.migrate,
      GAME_RUNTIME_PASSWORD: passwords.runtime,
    },
    api: {
      API_HOST: '127.0.0.1',
      API_PORT,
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
    web: { PORT: web, API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}` },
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

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** Read and validate one role file. Error messages carry no values. */
export function readRole(root, role) {
  if (!(role in ROLE_FILES)) throw new Error(`unknown role ${role}`);
  const path = join(root, ROLE_FILES[role]);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error(`${ROLE_FILES[role]} must be a regular file`);
  if ((stat.mode & 0o077) !== 0)
    throw new Error(
      `${ROLE_FILES[role]} must not be readable by group or others`,
    );
  const values = parseEnv(readFileSync(path, 'utf8'));
  const keys = Object.keys(values).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...FILE_KEYS[role]].sort())) {
    throw new Error(
      `${ROLE_FILES[role]} must contain exactly the expected keys`,
    );
  }
  const compose =
    role === 'compose'
      ? values
      : parseEnv(readFileSync(join(root, ROLE_FILES.compose), 'utf8'));
  if (compose.COMPOSE_PROJECT_NAME !== projectName(root)) {
    throw new Error(
      'configuration belongs to another checkout; run setup in this one',
    );
  }
  const web = port(compose.WEB_PORT ?? '', 'WEB_PORT');
  const pg = port(compose.POSTGRES_PORT ?? '', 'POSTGRES_PORT');
  const expect =
    {
      api: {
        API_HOST: '127.0.0.1',
        API_PORT: String(API_PORT),
        APP_ORIGIN: `http://127.0.0.1:${web}`,
        BETTER_AUTH_COOKIE_PREFIX: compose.COMPOSE_PROJECT_NAME,
        DB_POOL_MAX: '2',
      },
      migrate: {
        DB_MIGRATE_EXPECTED_DATABASE: DATABASE,
        DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
      },
      web: {
        PORT: String(web),
        API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
      },
    }[role] ?? {};
  for (const [key, value] of Object.entries(expect)) {
    if (values[key] !== value)
      throw new Error(
        `${ROLE_FILES[role]}: ${key} does not match this checkout`,
      );
  }
  if (role === 'api' || role === 'migrate') {
    const url = new URL(values.DATABASE_URL);
    const user = role === 'api' ? 'game_runtime' : 'game_migrate';
    if (
      url.protocol !== 'postgresql:' ||
      url.hostname !== '127.0.0.1' ||
      url.port !== String(pg) ||
      url.pathname !== `/${DATABASE}` ||
      url.username !== user ||
      url.search ||
      !url.password
    ) {
      throw new Error(
        `${ROLE_FILES[role]}: DATABASE_URL does not match this checkout`,
      );
    }
    const bootstrap = parseEnv(
      readFileSync(join(root, ROLE_FILES.postgres), 'utf8'),
    );
    const expected =
      role === 'api'
        ? bootstrap.GAME_RUNTIME_PASSWORD
        : bootstrap.GAME_MIGRATE_PASSWORD;
    if (decodeURIComponent(url.password) !== expected)
      throw new Error(
        `${ROLE_FILES[role]}: credential does not match .env.postgres`,
      );
  }
  if (role === 'postgres') {
    if (
      new Set(Object.values(values)).size !== 3 ||
      Object.values(values).some((value) => !value)
    ) {
      throw new Error('.env.postgres needs three distinct nonempty passwords');
    }
  }
  return values;
}

/** NUL-delimited KEY=value entries followed by the success sentinel. */
export function emit(root, role) {
  const values = readRole(root, role);
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}\0`)
    .join('')}${SENTINEL}\0`;
}

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'setup' && args.length === 3) {
      const project = setup(root, {
        context: args[0],
        webPort: args[1],
        postgresPort: args[2],
      });
      console.log(
        `Created checkout configuration for project ${project}. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.api.`,
      );
    } else if (command === 'emit' && args.length === 1) {
      process.stdout.write(emit(root, args[0]));
    } else {
      throw new Error(
        'usage: config.mjs setup <docker-context> <web-port> <postgres-port> | emit <compose|api|migrate|web>',
      );
    }
  } catch (error) {
    console.error(`dev config: ${error.message}`);
    process.exit(1);
  }
}
