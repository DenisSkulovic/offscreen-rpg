// The base setup of a checkout, its host identity and the host API's readiness.
import { join } from 'node:path';
import { port, secret } from './values.mjs';
import { DATABASE, projectName, uri } from './checkout.mjs';
import { ROLE_FILES } from './role-files.mjs';
import { exists, serialize, writeExclusive } from './private-files.mjs';
import {
  identityAbsent,
  setupIdentity,
  validateIdentity,
  waitForApi,
} from '../host-identity.mjs';
import { readRole } from './role.mjs';

const BASE_ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'];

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
      // Fill in a GitHub OAuth app for local use before starting the API (see docs/guides/fresh-clone-bootstrap.md).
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
