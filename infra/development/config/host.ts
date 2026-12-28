// The base setup of a checkout, its host identity and the host API's readiness.
import { join } from 'node:path';
import { port, secret } from './values.ts';
import { DATABASE, projectName, uri } from './checkout.ts';
import { ROLE_FILES } from './role-files.ts';
import { serialize } from './key-value-files.ts';
import { exists, writeExclusive } from './private-files.ts';
import {
  identityAbsent,
  renewIdentity,
  setupIdentity,
  validateIdentity,
} from '../host-identity.ts';
import type { IdentityOptions } from '../host-identity.ts';
import { waitForApi } from '../host-readiness.ts';
import type { ProbeOptions } from '../host-readiness.ts';
import { readRole } from './role.ts';

const BASE_ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'] as const;

/** What the developer chooses for a checkout: the Docker context and three free ports. */
export interface HostOptions {
  readonly context: string | undefined;
  readonly webPort: string | undefined;
  readonly apiPort: string | undefined;
  readonly postgresPort: string | undefined;
}

/** The content of the five base role files. */
function baseFiles(
  project: string,
  context: string,
  { web, api, pg }: Record<'web' | 'api' | 'pg', number>,
) {
  const passwords = {
    postgres: secret(),
    migrate: secret(),
    runtime: secret(),
  };
  return {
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
      APP_ORIGIN: `http://127.0.0.1:${String(web)}`,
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
    web: { PORT: web, API_INTERNAL_URL: `https://127.0.0.1:${String(api)}` },
  };
}

/** Create every role file exclusively (mode 0600); refuses to touch anything that already exists. */
export function setup(
  root: string,
  { context, webPort, apiPort, postgresPort }: HostOptions,
): string {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(context ?? '') ||
    context === undefined
  ) {
    throw new Error('docker context must be one ordinary name');
  }
  const web = port(webPort, 'web port');
  const api = port(apiPort, 'api port');
  const pg = port(postgresPort, 'postgres port');
  if (new Set([web, api, pg]).size !== 3) {
    throw new Error('web, api and postgres ports must all differ');
  }
  const project = projectName(root);
  const files = baseFiles(project, context, { web, api, pg });
  const targets = BASE_ROLES.map((role) => join(root, ROLE_FILES[role]));
  for (const target of targets) {
    if (exists(target)) {
      throw new Error(
        `${target} already exists; setup never overwrites or adopts a file`,
      );
    }
  }
  for (const role of BASE_ROLES) {
    writeExclusive(join(root, ROLE_FILES[role]), serialize(files[role]), 0o600);
  }
  return project;
}

/** Full explicit setup: all destinations absent first, then role files, then the native host identity. */
export function setupHost(
  root: string,
  options: HostOptions,
  identityOptions?: IdentityOptions,
): string {
  if (!identityAbsent(root)) {
    throw new Error(
      'host identity already exists; setup never adopts, rotates or overwrites it',
    );
  }
  const project = setup(root, options);
  setupIdentity(root, project, identityOptions);
  return project;
}

/**
 * Explicit action on a configuration whose five roles agree: creates the identity that an upgraded
 * checkout lacks, or renews an expired one. No role file is rewritten.
 */
export function initializeHostIdentity(
  root: string,
  identityOptions?: IdentityOptions,
): string {
  for (const role of BASE_ROLES) {
    readRole(root, role);
  }
  const project = projectName(root);
  if (identityAbsent(root)) {
    setupIdentity(root, project, identityOptions);
  } else {
    renewIdentity(root, project, identityOptions);
  }
  return project;
}

/** Bounded authenticated readiness of the API using only the validated Web role and the leaf. */
export async function ready(
  root: string,
  options: Partial<ProbeOptions> = {},
): Promise<void> {
  const web = readRole(root, 'web');
  const identity = validateIdentity(root, projectName(root));
  await waitForApi({
    ...options,
    certPem: identity.certPem,
    port: Number(new URL(web.API_INTERNAL_URL).port),
  });
}
