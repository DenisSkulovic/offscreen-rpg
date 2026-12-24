// The optional Phoenix service: setup, validation and the ingest key.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { lstatSync } from 'node:fs';
import { SECRET, port, secret } from './values.mjs';
import { otherOptionalPorts } from './optional-ports.mjs';
import { ROLE_FILES } from './role-files.mjs';
import { configuredWorkerHealthPort } from './play-files.mjs';
import {
  exists,
  readPrivateNamed,
  serialize,
  writeExclusive,
} from './private-files.mjs';

/** Native Phoenix signing secret and initial admin password; read by Compose only, never an emitted role. */
const PHOENIX_SECRETS_FILE = '.env.phoenix';

const PHOENIX_SECRETS_KEYS = [
  'PHOENIX_SECRET',
  'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
];

/** Operator-written Phoenix ingest API key; read only by agent tracing projection, never an emitted role. */
const PHOENIX_INGEST_FILE = '.env.phoenix.ingest';

const PHOENIX_INGEST_KEYS = ['PHOENIX_API_KEY'];

/** Phoenix requires at least 32 characters with a lowercase letter and a digit. */
const PHOENIX_SIGNING_SECRET = /^(?=.*[a-z])(?=.*[0-9])[a-z0-9]{32,}$/;

/** Phoenix auth signing secret: lowercase hex, at least 32 characters. */
function phoenixSigningSecret() {
  return randomBytes(32).toString('hex');
}

/** Optional native Phoenix: project-bound port file plus Compose-only auth secrets. */
export function setupPhoenix(root, compose, requested) {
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

/** Phoenix ports role shape: one canonical loopback port bound to this checkout. */
export function validatePhoenixRole(values, compose) {
  const name = ROLE_FILES.phoenixPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const phoenixPort = port(values.PHOENIX_PORT, 'PHOENIX_PORT');
  if ([compose.web, compose.api, compose.pg].includes(phoenixPort))
    throw new Error(`${name}: PHOENIX_PORT collides with a base port`);
}

/** Admission for Phoenix lifecycle: private secrets and no port collisions with other optional files. */
export function admitPhoenix(root, ports) {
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
}

export function readPhoenixIngestKey(root) {
  const name = PHOENIX_INGEST_FILE;
  const values = readPrivateNamed(root, name, [PHOENIX_INGEST_KEYS]);
  if ((lstatSync(join(root, name)).mode & 0o777) !== 0o600)
    throw new Error(`${name} must have mode 0600`);
  if (!/^[!-~]{1,512}$/.test(values.PHOENIX_API_KEY))
    throw new Error(`${name}: PHOENIX_API_KEY is malformed`);
  return values.PHOENIX_API_KEY;
}
