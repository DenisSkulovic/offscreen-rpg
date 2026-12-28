// The optional Phoenix service: setup, validation and the ingest key.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { lstatSync } from 'node:fs';
import { SECRET, port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { RoleValues } from './role-files.ts';
import { configuredWorkerHealthPort } from './play-files.ts';
import { readPrivateNamed, serialize } from './key-value-files.ts';
import { chmodAdvice, exists, writeExclusive } from './private-files.ts';
import { assertOwnProject, isBasePort } from './checkout.ts';
import type { Compose } from './checkout.ts';

/** Native Phoenix signing secret and initial admin password; read by Compose only, never an emitted role. */
const PHOENIX_SECRETS_FILE = '.env.phoenix';

const PHOENIX_SECRETS_KEYS = [
  'PHOENIX_SECRET',
  'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
] as const;

/** Operator-written Phoenix ingest API key; read only by agent tracing projection, never an emitted role. */
const PHOENIX_INGEST_FILE = '.env.phoenix.ingest';

const PHOENIX_INGEST_KEYS = ['PHOENIX_API_KEY'] as const;

/** Phoenix requires at least 32 characters with a lowercase letter and a digit. */
const PHOENIX_SIGNING_SECRET = /^(?=.*[a-z])(?=.*[0-9])[a-z0-9]{32,}$/;

/** Phoenix auth signing secret: lowercase hex, at least 32 characters. */
function phoenixSigningSecret(): string {
  return randomBytes(32).toString('hex');
}

/** Optional native Phoenix: project-bound port file plus Compose-only auth secrets. */
export function setupPhoenix(
  root: string,
  compose: Compose,
  requested: string | undefined,
): string {
  const phoenixPort = port(requested, 'phoenix port');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (isBasePort(compose, phoenixPort)) {
    throw new Error('phoenix port must differ from the base ports');
  }
  if (
    otherOptionalPorts(root, project, ROLE_FILES.phoenixPorts).includes(
      phoenixPort,
    )
  ) {
    throw new Error('phoenix port must differ from other optional ports');
  }
  if (configuredWorkerHealthPort(root) === phoenixPort) {
    throw new Error('phoenix port must differ from the worker health port');
  }
  const portsFile = join(root, ROLE_FILES.phoenixPorts);
  const secretsFile = join(root, PHOENIX_SECRETS_FILE);
  if (exists(portsFile) || exists(secretsFile)) {
    throw new Error(
      'phoenix state already exists; setup never overwrites or adopts it',
    );
  }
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

/** Phoenix ports role shape: one canonical loopback port bound to this checkout. */
export function validatePhoenixRole(
  values: RoleValues<'phoenixPorts'>,
  compose: Compose,
): void {
  const name = ROLE_FILES.phoenixPorts;
  assertOwnProject(name, values, compose);
  if (isBasePort(compose, port(values.PHOENIX_PORT, `${name}: PHOENIX_PORT`))) {
    throw new Error(`${name}: PHOENIX_PORT collides with a base port`);
  }
}

/** Admission for Phoenix lifecycle: private secrets and no port collisions with other optional files. */
export function admitPhoenix(
  root: string,
  ports: RoleValues<'phoenixPorts'>,
): void {
  const secrets = readPrivateNamed(
    root,
    PHOENIX_SECRETS_FILE,
    PHOENIX_SECRETS_KEYS,
  );
  if (!PHOENIX_SIGNING_SECRET.test(secrets.PHOENIX_SECRET)) {
    throw new Error(`${PHOENIX_SECRETS_FILE}: PHOENIX_SECRET is malformed`);
  }
  if (!SECRET.test(secrets.PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD)) {
    throw new Error(
      `${PHOENIX_SECRETS_FILE}: PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD is malformed`,
    );
  }
  if (
    secrets.PHOENIX_SECRET === secrets.PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD
  ) {
    throw new Error(`${PHOENIX_SECRETS_FILE}: credentials must be independent`);
  }
  const phoenixPort = Number(ports.PHOENIX_PORT);
  if (configuredWorkerHealthPort(root) === phoenixPort) {
    throw new Error('phoenix port collides with the worker health port');
  }
  const taken = otherOptionalPorts(
    root,
    ports.COMPOSE_PROJECT_NAME,
    ROLE_FILES.phoenixPorts,
  );
  if (taken.includes(phoenixPort)) {
    throw new Error('phoenix port collides with another optional port');
  }
}

export function readPhoenixIngestKey(root: string): string {
  const name = PHOENIX_INGEST_FILE;
  const values = readPrivateNamed(root, name, PHOENIX_INGEST_KEYS);
  if ((lstatSync(join(root, name)).mode & 0o777) !== 0o600) {
    throw new Error(
      `${name} must have mode 0600; ${chmodAdvice(join(root, name), '600')}`,
    );
  }
  if (!/^[!-~]{1,512}$/.test(values.PHOENIX_API_KEY)) {
    throw new Error(`${name}: PHOENIX_API_KEY is malformed`);
  }
  return values.PHOENIX_API_KEY;
}
